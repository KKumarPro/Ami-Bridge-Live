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
  const { signup } = (await call("POST", "/api/auth/register", { body: { name: "N", email: "n@x.io", password: "Mango-River7!sky", role: "student" } })).data;
  const resent = await call("POST", "/api/auth/resend-verification", { body: { email: "n@x.io", signup } });
  assert.deepEqual([resent.status, resent.data.otp], [200, undefined]);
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

test("browsers keep scripts for a year and still get every change at once", async () => {
  const page = await call("GET", "/");
  assert.match(page.headers.get("cache-control"), /max-age=0/);
  const again = await call("GET", "/", { headers: { "If-None-Match": page.headers.get("etag"), "Cache-Control": "max-age=0" } });
  assert.equal(again.status, 304);
  const address = page.data.match(/src="(api-client\.js\?v=[0-9a-f]{12})"/)[1]; // the version comes from the files' content
  const script = await call("GET", `/${address}`);
  assert.match(script.headers.get("cache-control"), /max-age=31536000, immutable/);
  assert.doesNotMatch((await call("GET", "/api-client.js?v=old")).headers.get("cache-control"), /immutable/);
});

test("only our own scripts can run, and no page has code inside its HTML", async () => {
  const fs = require("node:fs");
  const dir = path.join(__dirname, "../public");
  for (const file of fs.readdirSync(dir).filter((f) => /\.(html|js)$/.test(f))) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(text, /[\s"']on[a-z]+=["'][^"']*\(/, `${file} has an inline handler: use data-onclick`);
    if (file.endsWith(".html")) assert.doesNotMatch(text, /<script(?![^>]*\ssrc=)/, `${file} has an inline script`);
  }
  // Every data-onclick="name(…)" has a function behind it
  const all = fs.readdirSync(dir).filter((f) => /\.(html|js)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n").replace(/^\s*(\/\/|\*).*$/gm, "");
  const actions = new Set([...all.matchAll(/data-on[a-z]+="([^"]*)/g)].flatMap((m) =>
    [...m[1].replace(/\$\{[^}]*\}/g, "0").matchAll(/([\w.]+)\(/g)].map((x) => x[1].split(".")[0])));
  for (const name of actions) {
    assert.ok(name === "event" || new RegExp(`(function ${name}\\b|window\\.${name} =)`).test(all), `data-on… calls ${name}(), which does not exist`);
  }
  for (const address of ["/", "/admin_dashboard.html", "/student.js"]) {
    const { headers } = await call("GET", address);
    const policy = headers.get("content-security-policy");
    assert.match(policy, /script-src 'self' https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js/);
    assert.doesNotMatch(policy.match(/script-src[^;]*/)[0], /unsafe/);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("x-powered-by"), null);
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

test("the stylesheet has every class the pages use (npm run build:css)", async () => {
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const built = execFileSync(process.execPath,
    [path.join(root, "node_modules/tailwindcss/lib/cli.js"), "-i", "scripts/tailwind.css", "--minify"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const saved = require("node:fs").readFileSync(path.join(root, "public/tailwind.css"), "utf8");
  assert.ok(saved.trim() === built.trim(), "public/tailwind.css is out of date. Run: npm run build:css");
});
