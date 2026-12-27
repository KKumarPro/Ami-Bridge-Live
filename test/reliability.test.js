"use strict";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { start, sql, pdf, waitFor, ai, outage, blobs, db } = require("./setup");
const env = require("../src/config/env");
const migrations = require("../src/migrations");
const analysis = require("../src/services/analysis.service");
const { retry } = require("../src/utils/retry");
const { createLimiter } = require("../src/utils/limiter");
const { systemPool } = require("../src/config/db");
const session = require("../src/services/session.service");

let call, login, server, admin, student;
before(async () => {
  ({ call, login, server } = await start());
  admin = (await login("admin@x.io")).cookie;
  student = (await login("s1@x.io")).cookie;
});
after(() => server.close());
beforeEach(() => sql("DELETE FROM rate_limits"));

// ── Sessions ─────────────────────────────────────────────────────────────────
const me = (cookie) => call("GET", "/api/users/4", { as: cookie });
const newCookie = (response) => (response.headers.get("set-cookie") || "").split(";")[0];
const age = (minutes) => sql(`UPDATE sessions SET rotated_at = NOW() - INTERVAL '${minutes} minutes' WHERE user_id = 4`);

test("the session cookie is replaced as it ages, and an old one stops working", async () => {
  const first = (await login("s1@x.io")).cookie;
  assert.equal(newCookie(await me(first)), ""); // not on every request
  await age(20);
  const [a, b] = await Promise.all([me(first), me(first)]); // two at once: both work, one brings the new cookie
  assert.deepEqual([a.status, b.status], [200, 200]);
  const second = newCookie(a) || newCookie(b);
  assert.ok(second && second !== first);
  assert.equal((await me(second)).status, 200);
  await age(2);
  // A thief using the old cookie ends the session for both
  assert.equal((await me(first)).status, 401);
  assert.equal((await me(second)).status, 401);
});

test("a new cookie that got lost on the way does not sign the user out", async () => {
  const first = (await login("s1@x.io")).cookie;
  await age(20);
  await me(first); // the answer never arrives
  await age(5);
  const again = await me(first);
  assert.equal(again.status, 200);
  assert.equal((await me(newCookie(again))).status, 200);
});

test("signing out ends the session on the server, and a new password ends all of them", async () => {
  const [a, b] = [(await login("s1@x.io")).cookie, (await login("s1@x.io")).cookie];
  await call("POST", "/api/auth/logout", { as: a });
  assert.deepEqual([(await me(a)).status, (await me(b)).status], [401, 200]);
  await session.endAll(4);
  assert.equal((await me(b)).status, 401);
  const stored = await sql("SELECT token_hash FROM sessions");
  assert.ok(!JSON.stringify(stored).includes(b.split(".")[1]));
  student = (await login("s1@x.io")).cookie;
});

test("a reset link works once, also when it is used twice at the same moment", async () => {
  const token = "t".repeat(64);
  const hash = require("node:crypto").createHash("sha256").update(token).digest("hex");
  await sql("UPDATE users SET reset_token = $1, reset_token_expires = NOW() + INTERVAL '1 hour' WHERE id = 5", [hash]);
  const use = (password) => call("POST", "/api/auth/reset-password", { body: { token, password } });
  assert.equal((await use("short")).data.field, "password");
  const both = await Promise.all([use("Mango-River7!sky"), use("Paper#Cloud92kite")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
});

// ── Input ────────────────────────────────────────────────────────────────────
test("wrong data is refused, with the field that is wrong", async () => {
  const listing = { company_name: "A", role: "R", location: "L", type: "paid", duration: "1", description: "d", apply_contact: "c" };
  const add = (change) => call("POST", "/api/internships", { as: admin, body: { ...listing, ...change } });
  for (const [change, field] of [[{ type: "free" }, "type"], [{ role: "x".repeat(201) }, "role"], [{ location: { a: 1 } }, "location"], [{ description: "  " }, "description"]]) {
    const r = await add(change);
    assert.deepEqual([r.status, r.data.field], [400, field]);
  }
  assert.equal((await add({ created_at: "1999-01-01", internship_id: 1 })).status, 201); // unknown fields are dropped
  assert.equal((await call("PUT", "/api/internships/abc", { as: admin, body: listing })).status, 400);
  assert.equal((await call("POST", "/api/companies", { as: admin, body: { company_name: "Z", bg_color: 'x" onload="' } })).data.field, "bg_color");
  assert.equal((await call("PUT", "/api/users/4", { as: student, body: { name: "Sam", phone: "call me" } })).data.field, "phone");
  assert.equal((await call("POST", "/api/feedback", { as: admin, body: "x".repeat(300_000) })).status, 413);
});

test("a PDF with scripts or attached files is refused", async () => {
  const send = (content) => call("POST", "/api/student/4/resumes", { as: student, form: pdf(content) });
  for (const part of ["/JavaScript (app.alert(1))", "/S /Launch", "/Type /EmbeddedFile"]) {
    assert.match((await send(`%PDF-1.4 ${part}`)).data.error, /plain PDF/);
  }
  assert.equal((await send("MZ this is a program")).status, 400);
});

// ── File store ───────────────────────────────────────────────────────────────
test("with a file store, resumes are kept there, private, and removed with the resume", async () => {
  env.BLOB_READ_WRITE_TOKEN = "test";
  try {
    const { data } = await call("POST", "/api/student/4/resumes", { as: student, form: pdf() });
    const [row] = await sql("SELECT file_key, file_data FROM resumes WHERE resume_id = $1", [data.resume_id]);
    assert.equal(row.file_data, null);
    assert.equal(blobs.get(row.file_key).options.access, "private");
    assert.equal(data.file_key, undefined);
    assert.match((await call("GET", `/api/resume/${data.resume_id}/view`, { as: student })).data, /^%PDF-/);
    await call("POST", `/api/resume/${data.resume_id}/analyze`, { as: student, body: {} });
    await waitFor(async () => (await sql("SELECT analysis_status AS s FROM resumes WHERE resume_id = $1", [data.resume_id]))[0].s === "done");
    await call("DELETE", `/api/resume/${data.resume_id}`, { as: student });
    await waitFor(() => !blobs.has(row.file_key));
  } finally {
    env.BLOB_READ_WRITE_TOKEN = "";
  }
});

// ── Failed work ──────────────────────────────────────────────────────────────
test("an analysis that keeps failing is listed for the admin and can be started again", async () => {
  const working = { groq: ai.groq, gemini: ai.gemini };
  const id = (await call("POST", "/api/student/4/resumes", { as: student, form: pdf() })).data.resume_id;
  await sql("UPDATE resumes SET analysis_status = 'queued', analysis_attempts = 2 WHERE resume_id = $1", [id]);
  Object.assign(ai, { groq: async () => { throw outage(); }, gemini: async () => { throw outage(); } });
  await analysis.catchUp();
  const jobs = (await call("GET", "/api/admin/failed-jobs", { as: admin })).data;
  assert.deepEqual(jobs.map((j) => [j.resume_id, j.student_name]), [[id, "Sam"]]);
  assert.ok((await call("GET", "/api/admin/errors", { as: admin })).data.some((e) => /Gave up after 3 tries/.test(e.message)));
  assert.equal((await call("GET", "/api/admin/failed-jobs", { as: student })).status, 403);
  Object.assign(ai, working);
  assert.equal((await call("POST", `/api/admin/failed-jobs/${id}/retry`, { as: admin })).status, 202);
  await waitFor(async () => !(await call("GET", "/api/admin/failed-jobs", { as: admin })).data.length);
});

// ── Pressure ─────────────────────────────────────────────────────────────────
test("retry waits longer each time and gives up on lasting errors", async () => {
  const times = [];
  const fail = (err) => async () => { times.push(Date.now()); throw err; };
  await assert.rejects(retry(fail(new Error("busy")), { tries: 3, baseMs: 40, when: () => true }), /busy/);
  assert.equal(times.length, 3);
  assert.ok(times[1] - times[0] >= 19 && times[2] - times[1] >= 39);
  times.length = 0;
  await assert.rejects(retry(fail(new Error("wrong")), { when: () => false }), /wrong/);
  assert.equal(times.length, 1);
});

test("a limiter runs a few at a time and turns the rest away", async () => {
  const limited = createLimiter({ running: 2, waiting: 1 });
  let now = 0, most = 0;
  const work = () => limited(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 20)); now--; });
  const results = await Promise.allSettled([work(), work(), work(), work()]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled", "fulfilled", "rejected"]);
  assert.equal(results[3].reason.status, 503);
  assert.equal(most, 2);
  await work(); // free again
});

test("a full server says so at once, and says when to come back", async () => {
  Object.defineProperty(systemPool, "waitingCount", { value: 1000, configurable: true });
  const busy = await call("GET", "/api/site");
  assert.deepEqual([busy.status, busy.headers.get("retry-after")], [503, "3"]);
  assert.match(busy.data.error, /very busy/);
  assert.equal((await call("GET", "/api/health")).status, 200); // still watched
  Object.defineProperty(systemPool, "waitingCount", { value: 0, configurable: true });
  assert.equal((await call("GET", "/api/site")).status, 200);
});

// ── Migrations ───────────────────────────────────────────────────────────────
test("migrations are numbered, recorded once, and only the missing ones run", async () => {
  const history = await sql("SELECT version, name FROM schema_history ORDER BY version");
  assert.deepEqual(history.map((h) => h.version), [4, 5, 6]);
  assert.equal(migrations.VERSION, 6);
  assert.ok(!migrations.sqlAfter(4).includes("CREATE TABLE IF NOT EXISTS two_factor"));
  await db.exec(migrations.SQL); // all of them again: nothing changes
  assert.equal((await sql("SELECT COUNT(*)::int AS n FROM schema_history"))[0].n, 3);
});

// ── Shutdown ─────────────────────────────────────────────────────────────────
test("a stopping server finishes the request in progress and then exits cleanly", async () => {
  const path = require("node:path");
  const root = path.join(__dirname, "..");
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const child = require("node:child_process").spawn(process.execPath, ["-r", "./test/shutdown-child.js", "server.js"],
    { cwd: root, env: { ...process.env, PORT: String(port) } });
  try {
    let output = "";
    child.stdout.on("data", (text) => (output += text));
    await waitFor(() => output.includes("Server running"), 20_000);
    const exit = new Promise((resolve) => child.once("exit", resolve));
    const answer = await fetch(`http://127.0.0.1:${port}/api/site`);
    assert.equal((await answer.json()).staging, false);
    assert.equal(await exit, 0);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/api/site`));
  } finally {
    child.kill();
  }
});

test("checking passwords does not hold up other visitors, and both versions agree", async () => {
  const { hashPassword, verifyPassword, needsRehash } = require("../src/utils/password");
  const wasm = require("hash-wasm");
  const hash = await hashPassword("Tiger!Runs7Far");
  assert.equal(needsRehash(hash), false);
  assert.equal(await wasm.argon2Verify({ password: "Tiger!Runs7Far", hash }), true); // the fallback reads it
  const older = await wasm.argon2id({ password: "Tiger!Runs7Far", salt: Buffer.alloc(16, 1), memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32, outputType: "encoded" });
  assert.deepEqual([await verifyPassword("Tiger!Runs7Far", older), await verifyPassword("wrong", older)], [true, false]);

  let longest = 0;
  let last = performance.now();
  const timer = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 5);
  await Promise.all(Array.from({ length: 40 }, () => verifyPassword("Tiger!Runs7Far", hash)));
  clearInterval(timer);
  assert.ok(longest < 300, `everything stood still for ${Math.round(longest)} ms`); // it was over 1000
});
