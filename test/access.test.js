"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { PGlite } = require("@electric-sql/pglite");
const { start, sql, pdf, waitFor, userQueries, db } = require("./setup");
const { pool, systemPool } = require("../src/config/db");
const { requestContext, asSystem } = require("../src/utils/logger");
const { readDatabase, writeDatabase } = require("../scripts/backup-lib");
const migrations = require("../src/migrations");
const features = require("../src/services/feature.service");
const errorLog = require("../src/services/errorLog.service");
const { codeAt, currentStep, toBase32 } = require("../src/utils/totp");

let call, login, server, admin, mentor, student;
before(async () => {
  ({ call, login, server } = await start());
  admin = (await login("admin@x.io")).cookie;
  mentor = (await login("mentor@x.io")).cookie;
  student = (await login("s1@x.io")).cookie;
});
after(() => server.close());

// ── Row level security ───────────────────────────────────────────────────────
const as = (id, role, text, params) =>
  requestContext.run({ user: { id, role } }, async () => (await pool.query(text, params)).rows);

test("the database itself hides other people's rows", async () => {
  for (const id of [4, 5]) {
    await sql("INSERT INTO resumes (student_id, resume_name, file_path) VALUES ($1, 'cv', 'x')", [id]);
    await sql("INSERT INTO student_attempts (student_id, company_id, total_score, max_score) VALUES ($1, 1, 1, 2)", [id]);
    await sql("INSERT INTO mentor_feedback (mentor_id, student_id, feedback_type, feedback_text) VALUES (3, $1, 'General', 'x')", [id]);
  }
  const owners = async (id, role, table) =>
    (await as(id, role, `SELECT DISTINCT student_id AS s FROM ${table} ORDER BY 1`)).map((r) => r.s);
  for (const table of ["resumes", "student_attempts"]) {
    assert.deepEqual(await owners(4, "student", table), [4]);
    assert.deepEqual(await owners(2, "mentor", table), [4]); // only their own student
    assert.deepEqual(await owners(3, "mentor", table), []);
    assert.deepEqual(await owners(1, "admin", table), [4, 5]);
  }
  assert.deepEqual(await owners(4, "student", "mentor_feedback"), [4]);
  // Themselves, their mentor (2) and who wrote them feedback (3)
  assert.deepEqual((await as(4, "student", "SELECT id FROM users ORDER BY id")).map((r) => r.id), [2, 3, 4]);
});

test("a signed-in user cannot write other people's rows or raise their own role", async () => {
  await assert.rejects(as(4, "student", "INSERT INTO resumes (student_id, resume_name, file_path) VALUES (5, 'cv', 'x')"), /row-level security/);
  assert.equal((await as(4, "student", "DELETE FROM resumes WHERE student_id = 5 RETURNING 1")).length, 0);
  assert.equal((await as(4, "student", "UPDATE users SET name = 'X' WHERE id = 5 RETURNING id")).length, 0);
  await assert.rejects(as(4, "student", "UPDATE users SET role = 'admin' WHERE id = 4"), /permission denied/);
  await assert.rejects(as(4, "student", "INSERT INTO mentor_assignments (mentor_id, student_id) VALUES (3, 4)"), /row-level security/);
  for (const table of ["two_factor", "error_log", "feature_flags", "schema_version"])
    await assert.rejects(as(4, "student", `SELECT * FROM ${table}`), /permission denied/);
  // The user's rights end with the query
  assert.equal((await sql("SELECT current_user AS u"))[0].u, "postgres");
  assert.equal((await sql("SELECT COUNT(*)::int AS n FROM resumes"))[0].n, 2);
});

test("requests run with the user's rights, also after a file upload; background work does not", async () => {
  const from = userQueries.length;
  const uploaded = await call("POST", "/api/student/4/resumes", { as: student, form: pdf() });
  assert.equal(uploaded.status, 201);
  assert.ok(userQueries.slice(from).some((q) => q.includes("INSERT INTO resumes")));
  await requestContext.run({ user: { id: 4, role: "student" } }, () =>
    asSystem(async () => assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM users")).rows[0].n, 5)));
});

test("a restored backup gets its access rules back", async () => {
  const target = new PGlite();
  const run = (t, p) => target.query(t, p);
  await writeDatabase(run, JSON.parse(JSON.stringify(await readDatabase((t, p) => db.query(t, p)))));
  assert.equal((await run("SELECT * FROM schema_version")).rows.length, 0); // so the site runs the migration
  await target.exec(migrations.SQL);
  await target.exec("SET ROLE app_user; SET app.user_id = '4'; SET app.user_role = 'user'");
  assert.deepEqual((await run("SELECT DISTINCT student_id AS s FROM resumes")).rows, [{ s: 4 }]);
  await target.close();
});

// ── Two-step sign-in ─────────────────────────────────────────────────────────
test("codes match the RFC 6238 examples", () => {
  const secret = Buffer.from("12345678901234567890");
  for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [2000000000, "279037"]])
    assert.equal(codeAt(secret, Math.floor(seconds / 30)), code);
  assert.equal(toBase32(secret), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

const fromBase32 = (text) => {
  const bits = [...text].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

test("two-step sign-in: set up, sign in, recovery code, turn off", async () => {
  const cookie = (await login("s2@x.io")).cookie;
  const post = (path, body, who = cookie) => call("POST", path, { as: who, body });
  assert.deepEqual((await call("GET", "/api/two-factor", { as: cookie })).data, { enabled: false });
  assert.equal((await post("/api/two-factor/setup", { password: "wrong" })).data.field, "password");

  const setup = (await post("/api/two-factor/setup", { password: "password123" })).data;
  assert.match(setup.qr, /^data:image\/png;base64,/);
  const secret = fromBase32(setup.secret);
  assert.ok(!(await sql("SELECT secret FROM two_factor"))[0].secret.includes(setup.secret));
  // Not on until a code proves the app has the secret
  assert.ok((await login("s2@x.io")).cookie);
  assert.equal((await post("/api/two-factor/enable", { code: "abc" })).data.field, "code");
  const { recovery_codes: codes } = (await post("/api/two-factor/enable", { code: codeAt(secret, currentStep() - 1) })).data;
  assert.equal(codes.length, 10);

  // The password alone gives a challenge, and the challenge is not a session
  const first = await login("s2@x.io");
  assert.deepEqual([first.data.twoFactor, first.cookie, first.data.id], [true, "", undefined]);
  const { challenge } = first.data;
  assert.equal((await call("GET", "/api/two-factor", { as: `ami_session=${challenge}` })).status, 401);
  assert.equal((await post("/api/auth/login/code", { challenge: cookie.split("=")[1], code: codeAt(secret, currentStep()) }, "")).data.code, "START_AGAIN");

  const code = codeAt(secret, currentStep());
  const signedIn = await post("/api/auth/login/code", { challenge, code }, "");
  assert.equal(signedIn.data.email, "s2@x.io");
  assert.match(signedIn.headers.get("set-cookie"), /ami_session=/);
  assert.equal((await post("/api/auth/login/code", { challenge, code }, "")).data.field, "code"); // once only
  assert.equal((await post("/api/auth/login/code", { challenge, code: codes[0].toLowerCase() }, "")).status, 200);
  assert.equal((await post("/api/auth/login/code", { challenge, code: codes[0] }, "")).status, 400);
  assert.equal((await call("GET", "/api/two-factor", { as: cookie })).data.recovery_codes_left, 9);

  // Turning it off, or setting it up anew, needs more than an open session
  assert.equal((await post("/api/two-factor/setup", { password: "password123" })).status, 400);
  assert.equal((await post("/api/two-factor/disable", { password: "password123", code: "ABCDE-ABCDE" })).data.field, "code");
  assert.equal((await post("/api/two-factor/disable", { password: "password123", code: codes[1] })).status, 200);
  assert.ok((await login("s2@x.io")).cookie);
});

test("code guesses are limited, and an admin can help someone who lost everything", async () => {
  const cookie = (await login("mentor2@x.io")).cookie;
  const { secret } = (await call("POST", "/api/two-factor/setup", { as: cookie, body: { password: "password123" } })).data;
  await call("POST", "/api/two-factor/enable", { as: cookie, body: { code: codeAt(fromBase32(secret), currentStep()) } });
  const { challenge } = (await login("mentor2@x.io")).data;
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await call("POST", "/api/auth/login/code", { body: { challenge, code: "AAAAA-AAAAA" } })).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);

  const users = (await call("GET", "/api/admin/users", { as: admin })).data.items;
  assert.deepEqual(users.filter((u) => u.two_factor).map((u) => u.email), ["mentor2@x.io"]);
  assert.equal((await call("DELETE", "/api/admin/users/3/two-factor", { as: mentor })).status, 403);
  assert.equal((await call("DELETE", "/api/admin/users/3/two-factor", { as: admin })).status, 200);
  assert.ok((await login("mentor2@x.io")).cookie);
});

// ── Feature switches ─────────────────────────────────────────────────────────
test("a switched-off feature stops on the server at once, and comes back", async () => {
  const set = (key, enabled, who = admin) => call("PUT", `/api/admin/features/${key}`, { as: who, body: { enabled } });
  assert.equal((await set("quizzes", false, mentor)).status, 403);
  assert.equal((await set("nothing", false)).status, 404);
  assert.equal((await set("constructor", false)).status, 404);

  for (const key of ["quizzes", "signup", "internships", "resume_analysis"]) assert.equal((await set(key, false)).status, 200);
  const blocked = [
    await call("POST", "/api/quizzes/1/start", { as: student }),
    await call("POST", "/api/auth/register", { body: { name: "N", email: "n@x.io", password: "Mango-River7!sky", role: "student" } }),
    await call("GET", "/api/internships", { as: student }),
  ];
  assert.deepEqual(blocked.map((r) => [r.status, r.data.code]), Array(3).fill([503, "FEATURE_OFF"]));
  assert.equal((await call("GET", "/api/internships", { as: mentor })).status, 200); // still managed by mentors
  const site = (await call("GET", "/api/site")).data;
  assert.deepEqual([site.staging, site.features.quizzes, site.features.resume_upload], [false, false, true]);

  for (const { key } of await features.list()) await set(key, true);
  assert.equal((await call("GET", "/api/internships", { as: student })).status, 200);
});

// ── Error tracking ───────────────────────────────────────────────────────────
test("server errors are saved once with a counter, without personal data", async () => {
  await sql("ALTER TABLE internships RENAME TO internships_gone");
  for (let i = 0; i < 2; i++) {
    const failed = await call("GET", "/api/internships?search=a", { as: student });
    assert.equal(failed.status, 500);
    assert.doesNotMatch(failed.data.error, /internships/); // no database details for the visitor
  }
  await sql("ALTER TABLE internships_gone RENAME TO internships");
  const found = await waitFor(async () => (await errorLog.list()).find((e) => e.place === "GET /api/internships" && e.count === 2));
  assert.match(found.message, /does not exist/);

  await errorLog.record({ place: "x", message: "mail to sam@x.io failed", stack: "at https://s.io/?reset_token=abc:1:2" });
  const saved = (await errorLog.list()).find((e) => e.place === "x");
  assert.deepEqual([saved.message, saved.stack], ["mail to [email] failed", "at https://s.io/:1:2"]);
});

test("browser errors are accepted from anyone, listed for admins only, and can be closed", async () => {
  const report = () => call("POST", "/api/errors", { body: { message: "x is not defined", page: "/index.html?reset_token=abc", stack: "s" } });
  assert.equal((await report()).status, 204);
  assert.equal((await call("GET", "/api/admin/errors", { as: student })).status, 403);
  const find = async () => (await call("GET", "/api/admin/errors", { as: admin })).data.find((e) => e.source === "browser");
  const error = await find();
  assert.equal(error.place, "/index.html");
  assert.equal((await call("DELETE", `/api/admin/errors/${error.error_id}`, { as: admin })).status, 200);
  assert.equal(await find(), undefined);
  await report(); // happens again: back on the list
  assert.equal((await find()).count, 2);
});

test("an error never makes the error log fail", async () => {
  const query = systemPool.query;
  systemPool.query = async () => { throw new Error("database down"); };
  await errorLog.record({ place: "x", message: "y" }).finally(() => (systemPool.query = query));
});

// ── Staging ──────────────────────────────────────────────────────────────────
test("a preview deployment never uses the live database", () => {
  const run = (extra) => spawnSync(process.execPath,
    ["-e", "const e = require('./src/config/env'); console.log('DB=' + e.DATABASE_URL + ' ' + e.IS_STAGING)"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgres://live", STAGING_DATABASE_URL: "", ...extra } });
  assert.match(run({ VERCEL_ENV: "production" }).stdout, /DB=postgres:\/\/live false/);
  assert.match(run({ VERCEL_ENV: "preview", STAGING_DATABASE_URL: "postgres://staging" }).stdout, /DB=postgres:\/\/staging true/);
  assert.match(run({ VERCEL_ENV: "preview" }).stderr, /Missing required env var: STAGING_DATABASE_URL/);
});
