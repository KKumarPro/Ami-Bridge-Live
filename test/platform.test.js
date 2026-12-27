"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { start, sql, waitFor, queries, db } = require("./setup");
const { createBreaker } = require("../src/utils/circuitBreaker");
const { readDatabase, writeDatabase } = require("../scripts/backup-lib");
const latency = require("../src/services/latency.service");
const migrations = require("../src/migrations");

let call, login, server, admin, mentor, student;
before(async () => {
  ({ call, login, server } = await start());
  admin = (await login("admin@x.io")).cookie;
  mentor = (await login("mentor@x.io")).cookie;
  student = (await login("s1@x.io")).cookie;
});
after(() => server.close());

const listing = { company_name: "Acme", role: "Intern", location: "Pune", type: "paid", duration: "2 months", description: "d", apply_contact: "hr@x.io" };

test("users: paging, search and role filter", async () => {
  const get = async (q) => (await call("GET", `/api/admin/users?${q}`, { as: admin })).data;
  const page = await get("page=2&pageSize=2");
  assert.deepEqual([page.total, page.page, page.items.length], [5, 2, 2]);
  assert.equal(page.items[0].password, undefined);
  assert.deepEqual((await get("search=MENTOR2")).items.map((u) => u.name), ["Mia"]);
  assert.equal((await get("role=student")).total, 2);
  assert.equal((await get("search=%25")).total, 0); // % is a plain character
  assert.equal((await get("pageSize=100000")).pageSize, 100);
});

test("admin summary, people and assignments", async () => {
  await sql("INSERT INTO student_attempts (student_id, company_id, total_score, max_score) VALUES (4, 1, 1, 2)");
  const summary = (await call("GET", "/api/admin/summary", { as: admin })).data;
  assert.deepEqual([summary.students, summary.mentors, summary.admins, summary.unassigned_students], [2, 2, 1, 1]);
  assert.equal(summary.attempts_by_day.length, 7);
  assert.equal(summary.attempts_by_day[6].count, summary.attempts);
  assert.equal((await call("GET", "/api/admin/people", { as: admin })).data.mentors.length, 2);

  const assign = (mentor_id, student_id) => call("POST", "/api/admin/assignments", { as: admin, body: { mentor_id, student_id } });
  assert.equal((await assign(3, 5)).status, 201);
  assert.equal((await assign(3, 5)).status, 400);
  assert.equal((await assign(4, 5)).status, 400); // 4 is a student
  const list = (await call("GET", "/api/admin/assignments", { as: admin })).data;
  assert.deepEqual([list.total, list.items[0].mentor_name], [2, "Mia"]);
});

test("internships: paging, search, and students see active ones only", async () => {
  await call("POST", "/api/internships", { as: mentor, body: listing });
  await call("POST", "/api/internships", { as: mentor, body: { ...listing, role: "Designer", type: "unpaid" } });
  await sql("UPDATE internships SET is_active = FALSE WHERE role = 'Designer'");
  const get = async (as, q = "") => (await call("GET", `/api/internships?${q}`, { as })).data;
  assert.deepEqual((({ total, paid, unpaid }) => [total, paid, unpaid])(await get(mentor)), [2, 1, 1]);
  assert.equal((await get(student)).total, 1);
  assert.equal((await get(mentor, "search=design")).total, 1);
  assert.equal((await get(mentor, "type=paid&pageSize=1")).items[0].role, "Intern");
});

test("mentor overview uses the same number of queries for any number of students", async () => {
  const count = async () => {
    const from = queries.length;
    const r = await call("GET", "/api/mentor/2/overview", { as: mentor });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { queries: queries.length - from, students: r.data.students.length };
  };
  const one = await count();
  await sql("INSERT INTO mentor_assignments (mentor_id, student_id) VALUES (2, 5)");
  const two = await count();
  assert.equal(two.students, one.students + 1);
  assert.equal(two.queries, one.queries);
});

test("bulk register: batched, linked to mentors, bad rows reported", async () => {
  const csv = "name,email,password,mentor_email\nJo,jo@x.io,Mango-River7!sky,mentor@x.io\nJo,jo@x.io,Mango-River7!sky,\nSam,s1@x.io,Mango-River7!sky,\n<b>,b@x.io,Mango-River7!sky,\nWeak,weak@x.io,password123,\nZed,,p,\nKit,Kit@X.io,Mango-River7!sky,nobody@x.io\nKit,kit@x.io,Mango-River7!sky,\n";
  const form = new FormData();
  form.append("csvFile", new Blob([csv], { type: "text/csv" }), "a.csv");
  const from = queries.length;
  const r = await call("POST", "/api/admin/bulk-register", { as: mentor, form });
  assert.deepEqual([r.status, r.data.created, r.data.skipped, r.data.failed], [201, 2, 3, 3]);
  assert.ok(queries.length - from < 8);
  const link = await sql("SELECT mentor_id FROM mentor_assignments m JOIN users u ON u.id = m.student_id WHERE u.email = 'jo@x.io'");
  assert.deepEqual(link, [{ mentor_id: 2 }]);
});

test("a repeated submission with the same key is saved once", async () => {
  const valid = { mentor_id: 2, student_id: 4, feedback_text: "Well done" };
  const post = (key, body = valid, as = mentor) => call("POST", "/api/feedback", { as, body, headers: { "Idempotency-Key": key } });
  const count = async () => (await sql("SELECT COUNT(*)::int AS n FROM mentor_feedback"))[0].n;
  const start = await count();
  const both = await Promise.all([post("double-click-1"), post("double-click-1")]);
  assert.ok(both.every((r) => [201, 409].includes(r.status)));
  const replay = await post("double-click-1");
  assert.equal(replay.status, 201);
  assert.equal(replay.headers.get("idempotent-replay"), "true");
  assert.equal(await count(), start + 1);
  assert.equal((await post("double-click-2")).status, 201);
  assert.equal(await count(), start + 2);
  // A failed request can be sent again with the same key
  assert.equal((await post("fails-first", { student_id: 4 })).status, 400);
  assert.equal((await post("fails-first")).status, 201);
});

test("circuit breaker opens, then tests the service once it has cooled down", async () => {
  const breaker = createBreaker("X", { failures: 2, cooldownMs: 30 });
  const fail = () => breaker.run(async () => { throw new Error("down"); }).catch((e) => e.code || e.message);
  assert.deepEqual([await fail(), await fail(), await fail()], ["down", "down", "CIRCUIT_OPEN"]);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual([await fail(), await fail()], ["down", "CIRCUIT_OPEN"]);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(await breaker.run(async () => "up"), "up");
  assert.equal(breaker.isOpen(), false);
});

test("p95 latency per endpoint", async () => {
  for (let i = 0; i < 90; i++) latency.record("GET /slow", 40);
  for (let i = 0; i < 10; i++) latency.record("GET /slow", 4000);
  const row = (await call("GET", "/api/admin/latency", { as: admin })).data.find((r) => r.route === "GET /slow");
  assert.deepEqual([row.requests, row.p95_ms, row.slow], [100, 5000, true]);
});

test("the daily job needs its secret and cleans up", async () => {
  await sql("INSERT INTO idempotency_keys (key, created_at) VALUES ('old', NOW() - INTERVAL '2 days')");
  const run = (secret) => call("GET", "/api/cron/daily", { headers: { authorization: `Bearer ${secret}` } });
  assert.equal((await run("wrong")).status, 401);
  assert.deepEqual((await run(process.env.CRON_SECRET)).data, { ok: true, failed: [] });
  assert.equal((await sql("SELECT 1 FROM idempotency_keys WHERE key = 'old'")).length, 0);
});

test("the database refuses impossible scores and records without an owner", async () => {
  for (const [student, total, max] of [[4, 11, 10], [4, -1, 10], [4, 0, 0], [null, 5, 10]]) {
    await assert.rejects(sql("INSERT INTO student_attempts (student_id, company_id, total_score, max_score) VALUES ($1, 1, $2, $3)", [student, total, max]), /attempts_valid/);
  }
  await assert.rejects(sql("INSERT INTO mentor_assignments (mentor_id) VALUES (2)"), /assignments_valid/);
});

test("health check follows the database schema", async () => {
  assert.equal((await call("GET", "/api/health")).status, 200);
  await sql("UPDATE schema_version SET version = 0");
  assert.equal((await call("GET", "/api/health")).status, 503);
  await db.exec(migrations.SQL); // running it again is safe
  assert.equal((await call("GET", "/api/health")).status, 200);
});

test("a backup restores into an empty database with nothing lost", async () => {
  await sql("INSERT INTO companies (company_name, description) VALUES ('Quote''s \"Co\"', E'two\\nlines ✓')");
  const backup = JSON.parse(JSON.stringify(await readDatabase((t, p) => db.query(t, p))));
  const target = new PGlite();
  const run = (t, p) => target.query(t, p);
  await writeDatabase(run, backup);

  // Postgres may print the same rule in different words, so rules are compared by name and then tried
  const shape = (b) => b.tables.map((t) => ({ ...t, constraints: t.constraints.map((c) => c.name), indexes: t.indexes.map((i) => i.split(" ON ")[0]) }));
  assert.deepEqual(shape(await readDatabase(run)), shape(backup));
  await assert.rejects(run("UPDATE users SET role = 'owner' WHERE id = 1"), /check constraint/);
  await assert.rejects(run("INSERT INTO resumes (student_id, resume_name, file_path) VALUES (999, 'a', 'b')"), /foreign key/);
  const next = await run("INSERT INTO companies (company_name) VALUES ('New') RETURNING company_id");
  assert.equal(next.rows[0].company_id, (await sql("SELECT MAX(company_id) AS m FROM companies"))[0].m + 1);
  await assert.rejects(writeDatabase(run, backup), /already has tables/);
  await target.close();
});
