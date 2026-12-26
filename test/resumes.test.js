"use strict";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { start, sql, pdf, waitFor, ai, outage, ANALYSIS } = require("./setup");
const analysis = require("../src/services/analysis.service");

let call, login, server, admin, mentor, student;
const defaults = { groq: ai.groq, gemini: ai.gemini };
before(async () => {
  ({ call, login, server } = await start());
  admin = (await login("admin@x.io")).cookie;
  mentor = (await login("mentor@x.io")).cookie;
  student = (await login("s1@x.io")).cookie;
});
after(() => server.close());
beforeEach(async () => {
  Object.assign(ai, defaults);
  ai.calls.length = 0;
  await sql("DELETE FROM rate_limits");
  await sql("DELETE FROM resumes");
});

const upload = async () => (await call("POST", "/api/student/4/resumes", { as: student, form: pdf() })).data.resume_id;
const status = async (id) => (await call("GET", `/api/resume/${id}/ai-feedback`, { as: student })).data;
const finished = (id) => waitFor(async () => {
  const s = await status(id);
  return !["queued", "running"].includes(s.status) && s;
});
const analyse = (id, target_role = "Data Analyst") => call("POST", `/api/resume/${id}/analyze`, { as: student, body: { target_role } });

test("analysis runs in the background and saves the result", async () => {
  const id = await upload();
  assert.equal((await status(id)).status, "none");
  let release;
  ai.groq = () => new Promise((resolve) => (release = () => resolve(JSON.stringify(ANALYSIS))));
  const asked = await analyse(id);
  assert.equal(asked.status, 202); // answered while the provider is still working
  await waitFor(() => release);
  assert.equal((await status(id)).status, "running");
  release();
  const result = await finished(id);
  assert.equal(result.status, "done");
  assert.equal(result.score, 82);
  assert.equal(result.target_role, "Data Analyst");
  assert.equal((await sql("SELECT ats_score FROM resumes"))[0].ats_score, 71);
  const badges = (await call("GET", "/api/student/4/badges", { as: student })).data.map((b) => b.name);
  assert.deepEqual(badges.sort(), ["Resume Score 50+", "Resume Score 75+", "Resume Uploaded"]);
});

test("a retired model is skipped", async () => {
  const id = await upload();
  ai.groq = async ({ model }) => {
    if (model.endsWith("120b")) throw Object.assign(new Error("no such model"), { status: 404 });
    return JSON.stringify(ANALYSIS);
  };
  await analyse(id);
  assert.equal((await finished(id)).status, "done");
  assert.equal(ai.calls.length, 2);
});

test("documents that are not resumes are reported and not retried", async () => {
  const id = await upload();
  ai.groq = async () => '{"not_a_resume":true,"reason":"This is an invoice"}';
  await analyse(id);
  const result = await finished(id);
  assert.equal(result.status, "not_resume");
  assert.equal(result.message, "This is an invoice");
  ai.calls.length = 0;
  await analysis.catchUp();
  assert.equal(ai.calls.length, 0);
});

test("two workers never take the same resume, and an abandoned one is taken over", async () => {
  const id = await upload();
  await sql("UPDATE resumes SET analysis_status = 'queued'");
  const claims = await Promise.all([analysis.claim(), analysis.claim()]);
  const [job] = claims.filter(Boolean);
  assert.equal(claims.filter(Boolean).length, 1);

  await sql("UPDATE resumes SET analysis_locked_until = NOW() - INTERVAL '1 second'");
  const second = await analysis.claim(id);
  assert.ok(second);
  // The first worker comes back late: its result must not replace the new claim
  assert.equal((await analysis.finish(job, "failed")).rows.length, 0);
  assert.equal((await analysis.finish(second, "done", { analysis: ANALYSIS })).rows.length, 1);
});

test("a resume that keeps failing stops after three tries", async () => {
  await upload();
  for (let i = 0; i < 3; i++) {
    await sql("UPDATE resumes SET analysis_status = 'queued'");
    await analysis.finish(await analysis.claim(), "failed", { error: "x" });
  }
  await analysis.catchUp();
  assert.equal(ai.calls.length, 0);
});

test("mentor and admin overviews queue missing analyses and page the results", async () => {
  await upload();
  await upload();
  const first = await call("GET", "/api/mentor/2/resumes-ocr?pageSize=1", { as: mentor });
  assert.deepEqual([first.data.total, first.data.pending, first.data.items.length], [2, 2, 1]);
  const page = await waitFor(async () => {
    const r = await call("GET", "/api/admin/resumes-ocr", { as: admin });
    return r.data.pending === 0 && r.data;
  });
  assert.deepEqual(page.items.map((i) => i.gemini_score), [82, 82]);
  assert.equal(page.items[0].student_name, "Sam");
  assert.equal(page.items[0].file_data, undefined);
});

test("mentor suggestions come from the provider", async () => {
  const id = await upload();
  let prompt;
  const suggest = async () => {
    ai.groq = async ({ messages }) => { prompt = messages[0].content; return "Your projects section is strong."; };
    return call("POST", `/api/resume/${id}/mentor-ai-suggest`, { as: mentor, body: {} });
  };
  assert.equal((await suggest()).data.suggestion, "Your projects section is strong.");
  assert.match(prompt, /have not seen the resume/);
  ai.groq = defaults.groq;
  await analyse(id);
  await finished(id);
  await suggest();
  assert.match(prompt, /"strengths":\["Clear"\]/);
});

// Last: it leaves the circuit breakers open
test("when providers are down, users get a clear failure and calls stop", async () => {
  ai.groq = async () => { throw outage(); };
  const id = await upload();
  for (let i = 0; i < 2; i++) {
    await analyse(id);
    const result = await finished(id);
    assert.equal(result.status, "failed");
    assert.ok(result.message);
  }
  ai.calls.length = 0;
  await analyse(id);
  assert.equal((await finished(id)).status, "failed");
  assert.equal(ai.calls.length, 0);
});
