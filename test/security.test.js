"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { start, sql, pdf, db } = require("./setup");
const migrations = require("../src/migrations");

let call, login, server, admin, mentor, otherMentor, student, otherStudent;
before(async () => {
  ({ call, login, server } = await start());
  [admin, mentor, otherMentor, student, otherStudent] = (
    await Promise.all(["admin@x.io", "mentor@x.io", "mentor2@x.io", "s1@x.io", "s2@x.io"].map((e) => login(e)))
  ).map((r) => r.cookie);
});
after(() => server.close());

const ROUTES = `GET /api/companies|POST /api/companies|GET /api/questions/1|POST /api/questions|PUT /api/questions/1|DELETE /api/questions/1|GET /api/users/4|PUT /api/users/4
GET /api/quizzes|POST /api/quizzes/1/start|PUT /api/quiz-sessions/1|POST /api/quiz-sessions/1/submit|GET /api/attempts/1/review|GET /api/student/4/attempts|GET /api/student/4/feedback|POST /api/feedback|GET /api/mentor/2/overview
GET /api/admin/users|POST /api/admin/users|GET /api/admin/summary|GET /api/admin/people|GET /api/admin/latency
GET /api/admin/assignments|POST /api/admin/assignments|DELETE /api/admin/assignments/1
GET /api/internships|POST /api/internships|PUT /api/internships/1|DELETE /api/internships/1
GET /api/student/4/streak|POST /api/student/4/streak|GET /api/student/4/badges|GET /api/student/4/badge-current
POST /api/student/4/resumes|GET /api/student/4/resumes|GET /api/resume/1/view|DELETE /api/resume/1|POST /api/resume/1/analyze
GET /api/resume/1/ai-feedback|POST /api/resume/1/mentor-ai-suggest|GET /api/mentor/2/resumes-ocr|GET /api/admin/resumes-ocr
POST /api/admin/bulk-register`.split(/[|\n]/).map((r) => r.split(" "));
const send = (method, path, as) => call(method, path, { as, body: method === "GET" ? undefined : {} });

test("login sets a protected cookie, returns no secrets and upgrades old hashes", async () => {
  const r = await login("admin@x.io");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /HttpOnly/i);
  assert.match(r.headers.get("set-cookie"), /SameSite=Strict/i);
  assert.doesNotMatch(JSON.stringify(r.data), /\$2|argon|token/);
  assert.match((await sql("SELECT password FROM users WHERE id = 1"))[0].password, /^\$argon2id\$/);
  assert.equal((await login("admin@x.io", "wrong")).status, 400);
});

test("every data route needs a login", async () => {
  for (const [method, path] of ROUTES) assert.equal((await send(method, path)).status, 401, `${method} ${path}`);
});

test("students cannot use staff routes", async () => {
  const staff = ROUTES.filter(([m, p]) => /admin|\/mentor|questions/.test(p) || (m !== "GET" && /companies|questions|internships|feedback$/.test(p)));
  for (const [method, path] of staff) assert.equal((await send(method, path, student)).status, 403, `${method} ${path}`);
});

test("cross-site requests are blocked", async () => {
  const forged = await call("POST", "/api/companies", { as: admin, body: { company_name: "x" }, headers: { "X-Requested-With": "" } });
  assert.equal(forged.status, 403);
  const preflight = await call("OPTIONS", "/api/companies", { headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
});

test("resumes: only the owner, their mentor and admins", async () => {
  assert.equal((await call("POST", "/api/student/4/resumes", { as: student, form: pdf("<script>1</script>", "x.pdf") })).status, 400);
  assert.equal((await call("POST", "/api/student/4/resumes", { as: otherStudent, form: pdf() })).status, 403);
  const uploaded = await call("POST", "/api/student/4/resumes", { as: student, form: pdf(undefined, 'cv "1".pdf', "text/html") });
  assert.equal(uploaded.status, 201);
  const view = (as) => call("GET", `/api/resume/${uploaded.data.resume_id}/view`, { as });
  for (const as of [student, mentor, admin]) {
    const r = await view(as);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "application/pdf");
  }
  for (const as of [otherStudent, otherMentor]) assert.equal((await view(as)).status, 404);
  assert.equal((await call("DELETE", `/api/resume/${uploaded.data.resume_id}`, { as: otherStudent })).status, 404);
});

test("users act only as themselves", async () => {
  assert.equal((await call("GET", "/api/users/4", { as: student })).status, 200);
  assert.equal((await call("GET", "/api/users/5", { as: student })).status, 403);
  assert.equal((await call("PUT", "/api/users/4", { as: student, body: { name: "<img src=x>" } })).status, 400);
  const feedback = (student_id) => call("POST", "/api/feedback", { as: mentor, body: { mentor_id: 3, student_id, feedback_text: "ok" } });
  assert.equal((await feedback(4)).data.mentor_id, 2);
  assert.equal((await feedback(5)).status, 403);
  assert.equal((await call("GET", "/api/mentor/2/overview", { as: otherMentor })).status, 403);
});

test("bad ids and database errors reveal nothing", async () => {
  assert.equal((await call("GET", "/api/student/4'%20OR%201=1/attempts", { as: admin })).status, 400);
  assert.equal((await call("POST", "/api/admin/assignments", { as: admin, body: { mentor_id: "abc", student_id: 4 } })).status, 400);
  await sql("ALTER TABLE mentor_assignments RENAME TO gone");
  const broken = await call("GET", "/api/admin/assignments", { as: admin });
  await sql("ALTER TABLE gone RENAME TO mentor_assignments");
  assert.equal(broken.status, 500);
  assert.equal(broken.data.error, "Something went wrong on our side. Please try again.");
});

test("capital letters and spaces in an email do not matter", async () => {
  assert.equal((await login(" S1@X.io ")).status, 200);
  const again = await call("POST", "/api/auth/register", { body: { name: "N", email: "S1@x.IO", password: "Mango-River7!sky", role: "student" } });
  assert.deepEqual([again.status, again.data.error], [400, "This email already has an account. Sign in instead."]);
  await sql("UPDATE users SET email = 'S2@X.io' WHERE email = 's2@x.io'"); // an account from before
  await db.exec(migrations.SQL);
  assert.equal((await login("s2@x.io")).status, 200);
});

test("sign-up: students publicly, mentors and admins only by an admin", async () => {
  const register = (role, email, as) => call("POST", as ? "/api/admin/users" : "/api/auth/register", { as, body: { name: "N", email, password: "Mango-River7!sky", role } });
  assert.equal((await register("admin", "a@x.io")).status, 403);
  assert.equal((await register("mentor", "m@x.io")).status, 403);
  assert.equal((await register("mentor", "m@x.io", mentor)).status, 403);
  assert.equal((await register("mentor", "m@x.io", admin)).status, 201);
  // The new mentor confirms the email at the first sign-in
  assert.equal((await login("m@x.io", "Mango-River7!sky")).data.code, "EMAIL_NOT_VERIFIED");
  const code = (await call("POST", "/api/auth/resend-verification", { body: { email: "m@x.io" } })).data.otp;
  assert.equal((await call("POST", "/api/auth/verify-email", { body: { email: "m@x.io", otp: code } })).data.verified, true);
  assert.equal((await login("m@x.io", "Mango-River7!sky")).status, 200);
});

test("password reset: link ignores the caller's site, works once, ends old sessions", async () => {
  const asked = await call("POST", "/api/auth/forgot-password", { body: { email: "s2@x.io" }, headers: { origin: "https://evil.example" } });
  assert.doesNotMatch(asked.data.resetLink, /evil/);
  const token = new URL(asked.data.resetLink).searchParams.get("reset_token");
  const reset = () => call("POST", "/api/auth/reset-password", { body: { token, password: "Paper#Cloud92kite" } });
  assert.equal((await reset()).status, 200);
  assert.equal((await reset()).status, 400);
  assert.equal((await call("GET", "/api/companies", { as: otherStudent })).status, 401);
  assert.equal((await login("s2@x.io", "Paper#Cloud92kite")).status, 200);
});

test("role changes apply at once and forged cookies fail", async () => {
  await sql("UPDATE users SET role = 'student' WHERE id = 3");
  assert.equal((await call("GET", "/api/mentor/3/overview", { as: otherMentor })).status, 403);
  const [name, jwt] = admin.split("=");
  const [head, , signature] = jwt.split(".");
  const forged = `${name}=${head}.${Buffer.from('{"sub":"1"}').toString("base64url")}.${signature}`;
  assert.equal((await call("GET", "/api/companies", { as: forged })).status, 401);
  assert.match((await call("POST", "/api/auth/logout")).headers.get("set-cookie"), /Expires=Thu, 01 Jan 1970/);
});

test("login attempts are limited, also without the database counter", async () => {
  const twelve = async (email) => {
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await login(email, "bad")).status);
    return codes;
  };
  assert.ok((await twelve("limited@x.io")).includes(429));
  await sql("DROP TABLE rate_limits");
  const codes = await twelve("other@x.io");
  assert.equal(codes[0], 400);
  assert.equal(codes[11], 429);
});
