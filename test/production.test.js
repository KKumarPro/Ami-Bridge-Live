"use strict";

process.env.NODE_ENV = "production";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { start } = require("./setup");

let call, login, server;
before(async () => ({ call, login, server } = await start()));
after(() => server.close());

test("codes and reset links never appear in responses", async () => {
  await call("POST", "/api/auth/register", { body: { name: "N", email: "n@x.io", password: "password123", role: "student" } });
  assert.equal((await call("POST", "/api/auth/resend-verification", { body: { email: "n@x.io" } })).data.otp, undefined);
  for (const email of ["s1@x.io", "nobody@x.io"]) {
    assert.deepEqual((await call("POST", "/api/auth/forgot-password", { body: { email } })).data, { sent: true });
  }
});

test("the cookie is limited to HTTPS and this host", async () => {
  const cookie = (await login("s1@x.io")).headers.get("set-cookie");
  assert.match(cookie, /^__Host-/);
  assert.match(cookie, /Secure/);
});

test("logs are JSON with a request id and no email addresses", async () => {
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(line);
  let response;
  try {
    require("../src/utils/logger").info("Mail to someone@example.com");
    response = await call("GET", "/api/companies");
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    console.log = original;
  }
  assert.match(JSON.parse(lines[0]).message, /\[email\]/);
  const entry = lines.map((l) => JSON.parse(l)).find((l) => l.message === "request");
  assert.equal(entry.requestId, response.headers.get("x-request-id"));
  assert.equal(entry.status, 401);
});

test("returning visitors get a page again after each deployment", async () => {
  const visit = (etag) => call("GET", "/", { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
  try {
    process.env.VERCEL_GIT_COMMIT_SHA = "a".repeat(40);
    const etag = (await call("GET", "/")).headers.get("etag");
    assert.equal((await visit(etag)).status, 304);
    process.env.VERCEL_GIT_COMMIT_SHA = "b".repeat(40);
    assert.equal((await visit(etag)).status, 200);
  } finally {
    delete process.env.VERCEL_GIT_COMMIT_SHA;
  }
});

test("the server refuses to start without a strong JWT_SECRET", () => {
  const run = spawnSync(process.execPath, ["-e", "require('./src/config/env')"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, JWT_SECRET: "short" },
    encoding: "utf8",
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /JWT_SECRET/);
});
