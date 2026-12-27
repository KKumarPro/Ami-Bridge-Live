"use strict";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { start, sql, waitFor, mailServers } = require("./setup");
const { emailProblem } = require("../src/services/emailCheck.service");
const { passwordProblem } = require("../src/services/password.service");

let call, login, server, admin;
before(async () => {
  ({ call, login, server } = await start());
  admin = (await login("admin@x.io")).cookie;
});
after(() => server.close());
beforeEach(() => sql("DELETE FROM rate_limits"));

const PASSWORD = "Mango-River7!sky";
const signUp = (email, password = PASSWORD, name = "Nia Rao") =>
  call("POST", "/api/auth/register", { body: { name, email, password, role: "student" } });
const verify = (email, signup, otp) => call("POST", "/api/auth/verify-email", { body: { email, signup, otp } });
const newCode = async (email, signup) => (await call("POST", "/api/auth/resend-verification", { body: { email, signup } })).data.otp;
const accounts = async (email) => (await sql("SELECT COUNT(*)::int AS n FROM users WHERE email = $1", [email]))[0].n;

// ── Email ────────────────────────────────────────────────────────────────────
test("fake, temporary and mistyped addresses are refused", async () => {
  for (const [email, message] of [
    ["a@mailinator.com", /Temporary/], ["a@box.mailinator.com", /Temporary/], ["a@hidden-temp.io", /Temporary/],
    ["a@nomail.io", /does not receive email/], ["a@null.io", /does not receive email/],
    ["nia.rao@gmial.com", /Did you mean nia\.rao@gmail\.com/], ["nia.rao@gmail.con", /Did you mean/],
    ["abc@gmail.com", /not a Gmail address/], ["a..b@x.io", /full email/], ["a@localhost", /full email/],
    ["a b@x.io", /full email/], ["<b>@x.io", /full email/], [undefined, /full email/], [{}, /full email/],
  ]) assert.match((await emailProblem(email)) || "accepted", message, String(email));
  for (const email of ["nia.rao@gmail.com", "nia.rao+ami@gmail.com", "nia@amity.edu", "nia@s.amity.edu", "nia@yahoo.co.in"])
    assert.equal(await emailProblem(email), null, email);

  const refused = await signUp("a@mailinator.com");
  assert.deepEqual([refused.status, refused.data.field], [400, "email"]);
  assert.equal((await sql("SELECT 1 FROM signups")).length, 0);
});

test("a problem with DNS does not lock anyone out", async () => {
  mailServers["slow.io"] = Object.assign(new Error("server failure"), { code: "ESERVFAIL" });
  assert.equal(await emailProblem("a@slow.io"), null);
  mailServers["slow.io"] = []; // asked again next time: a failure is not remembered
  assert.match(await emailProblem("a@slow.io"), /does not receive email/);
});

test("there is no account until the code from the email is entered", async () => {
  const email = "nia@x.io";
  const { data, status } = await signUp(email);
  assert.equal(status, 201);
  assert.equal(await accounts(email), 0);
  const early = await login(email, PASSWORD); // signs in before confirming: sent back to the code, also in a new tab
  assert.deepEqual([early.status, early.data.code, early.data.signup], [403, "EMAIL_NOT_VERIFIED", data.signup]);
  assert.equal((await login(email, "wrong password")).status, 400);

  const code = await newCode(email, data.signup);
  assert.equal((await verify(email, data.signup, "000000")).status, 400);
  assert.equal(await accounts(email), 0);
  assert.equal((await verify(email, data.signup, code)).data.verified, true);
  assert.equal(await accounts(email), 1);
  assert.equal((await login(email, PASSWORD)).data.role, "student");
  assert.equal((await verify(email, data.signup, code)).status, 404); // once only
  assert.equal((await signUp(email)).data.field, "email");
});

test("a stranger can't block an address or put their password into someone's sign-up", async () => {
  const email = "victim@x.io";
  const stranger = (await signUp(email, "Paper#Cloud92kite")).data;
  const owner = (await signUp(email)).data; // not blocked by the first one
  const strangersCode = await newCode(email, stranger.signup); // arrives at the owner's inbox
  assert.equal((await verify(email, owner.signup, strangersCode)).status, 400);
  assert.equal((await verify(email, undefined, strangersCode)).status, 404);
  assert.equal((await verify(email, owner.signup, await newCode(email, owner.signup))).status, 200);
  assert.equal((await login(email, "Paper#Cloud92kite")).status, 400);
  assert.equal((await login(email, PASSWORD)).status, 200);
  assert.equal((await sql("SELECT 1 FROM signups WHERE email = $1", [email])).length, 0);
});

test("unfinished sign-ups are deleted after two days, and one address can't be flooded with mail", async () => {
  await signUp("late@x.io");
  await sql("UPDATE signups SET created_at = NOW() - INTERVAL '3 days'");
  await call("GET", "/api/cron/daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal((await sql("SELECT 1 FROM signups")).length, 0);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await signUp("flood@x.io")).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

// ── Password ─────────────────────────────────────────────────────────────────
test("weak passwords are refused and good ones accepted", () => {
  const who = { name: "Karan Kumar", email: "karan.k@gmail.com" };
  for (const weak of ["12345678", "1234567890", "password123", "Password@123", "P@ssw0rd2026!", "Qwerty@12345", "Aa@1234567",
    "Karan@98761", "K@r@n#Blue72", "Summer@2026x", "Hello@World1", "Aaaaaaa@1aa", "Short7!a", "alllowercase7!", "NoNumbers!here", "NoSymbols77here", "", undefined, 1234567890])
    assert.ok(passwordProblem(weak, who), `${weak} was accepted`);
  for (const good of [PASSWORD, "blue-Mango7river", "Xk9#mQ2v!L", "Chai&Samosa4me", "नमस्ते Duniya7!"])
    assert.equal(passwordProblem(good, who), null, good);
});

test("the same rules hold for sign-up, reset, new users and CSV files; old passwords still sign in", async () => {
  const signup = await signUp("weak@x.io", "12345678");
  assert.deepEqual([signup.status, signup.data.field], [400, "password"]);
  const byAdmin = (email, password) => call("POST", "/api/admin/users", { as: admin, body: { name: "Mo", email, password, role: "mentor" } });
  assert.equal((await byAdmin("m9@x.io", "Password@123")).data.field, "password");
  assert.equal((await byAdmin("m9@mailinator.com", PASSWORD)).data.field, "email");
  assert.equal((await byAdmin("m9@x.io", PASSWORD)).status, 201);

  const asked = await call("POST", "/api/auth/forgot-password", { body: { email: "s2@x.io" } });
  const token = new URL(asked.data.resetLink).searchParams.get("reset_token");
  const reset = (password) => call("POST", "/api/auth/reset-password", { body: { token, password } });
  assert.equal((await reset("12345678")).data.field, "password");
  assert.equal((await reset(PASSWORD)).status, 200); // the link still works after a refused try

  const form = new FormData();
  form.append("csvFile", new Blob([`name,email,password\nA,a1@x.io,${PASSWORD}\nB,b1@x.io,12345678\nC,c1@mailinator.com,${PASSWORD}\n`], { type: "text/csv" }), "a.csv");
  const { data } = await call("POST", "/api/admin/bulk-register", { as: admin, form });
  assert.deepEqual([data.created, data.failed], [1, 2]);
  assert.match(data.details.failed.map((f) => f.reason).join("|"), /still needs.*Temporary/);

  assert.equal((await login("s1@x.io", "password123")).status, 200);
});

test("a campus behind one address can sign in, while wrong passwords from it are still limited", async () => {
  const count = async () => (await sql("SELECT count FROM rate_limits WHERE key LIKE 'login-ip:%'"))[0]?.count ?? 0;
  for (let i = 0; i < 5; i++) assert.equal((await login("s1@x.io")).status, 200);
  await waitFor(async () => (await count()) === 0);
  for (let i = 0; i < 3; i++) await login(`nobody${i}@x.io`);
  assert.equal(await count(), 3);
  await sql("UPDATE rate_limits SET count = 300 WHERE key LIKE 'login-ip:%'");
  assert.equal((await login("s1@x.io")).status, 429);
});
