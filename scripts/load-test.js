"use strict";

// npm run load-test
// Measures how many requests one instance of the site can serve, on a throwaway Postgres on
// this computer. It never touches the live site or the database in .env.
// First run once: npm install --no-save embedded-postgres autocannon

const os = require("os");
const path = require("path");
const fs = require("fs");
const net = require("net");

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const USERS = 200;
const SECONDS = 8;

(async () => {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const autocannon = require("autocannon");
  const pg = require("pg");
  // The throwaway database has no TLS. The site itself always insists on it.
  const { Pool } = pg;
  pg.Pool = class extends Pool { constructor(options) { super({ ...options, ssl: false }); } };
  const { SCHEMA } = require("../test/base-schema");

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ami-load-"));
  const port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir: path.join(folder, "db"), user: "test", password: "test", port, persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {}, onError: () => {},
  });
  await postgres.initialise();
  await postgres.start();
  let server;
  try {
    Object.assign(process.env, {
      NODE_ENV: "test", DATABASE_URL: `postgres://test:test@127.0.0.1:${port}/postgres`,
      JWT_SECRET: "load-test-secret-at-least-24-chars", ALERT_EMAIL: "", SMTP_URL: "", SMTP_HOST: "",
      GROQ_API_KEY: "x", GEMINI_API_KEY: "x", BLOB_READ_WRITE_TOKEN: "", DATABASE_REPLICA_URL: "",
      VERCEL: "", // 10 database connections; an instance on Vercel has 5
    });
    console.log = console.info = console.warn = () => {}; // one line per request would be measured too
    const print = (text) => process.stdout.write(text + "\n");

    const { initDB, isSchemaCurrent, systemPool } = require("../src/config/db");
    await systemPool.query(SCHEMA);
    await initDB();
    if (!(await isSchemaCurrent())) throw new Error("the migrations did not run");
    const session = require("../src/services/session.service");
    await systemPool.query(
      `INSERT INTO users (name, email, password, role, email_verified)
       SELECT 'User ' || g, 'u' || g || '@x.io', 'x', 'student', TRUE FROM generate_series(1, ${USERS}) g`);
    await systemPool.query("INSERT INTO companies (company_name) VALUES ('Google'), ('Amazon'), ('Microsoft')");
    await systemPool.query(
      `INSERT INTO student_attempts (student_id, company_id, total_score, max_score)
       SELECT 1 + g % ${USERS}, 1 + g % 3, g % 11, 10 FROM generate_series(1, 20000) g`);
    await systemPool.query(
      `INSERT INTO internships (company_name, role, location, type, duration, description, apply_contact)
       SELECT 'Company ' || g, 'Intern', 'Ranchi', 'paid', '2 months', 'Work', 'hr@x.io' FROM generate_series(1, 300) g`);
    await systemPool.query("ANALYZE");

    const cookies = [];
    for (let id = 1; id <= USERS; id++) await session.start({ cookie: (name, value) => cookies.push(`${name}=${value}`) }, id);

    server = require("../src/app").listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    // What a student's dashboard asks for when it opens
    const dashboard = cookies.flatMap((cookie, i) =>
      ["/api/quizzes", `/api/student/${i + 1}/attempts`, `/api/student/${i + 1}/resumes`, `/api/student/${i + 1}/feedback`,
        `/api/student/${i + 1}/streak`, `/api/student/${i + 1}/badges`, "/api/internships?page=1", `/api/users/${i + 1}`]
        .map((address) => ({ method: "GET", path: address, headers: { cookie } })));

    const run = (options) => new Promise((resolve, reject) =>
      autocannon({ url: base, duration: SECONDS, workers: 2, ...options }, (err, result) => (err ? reject(err) : resolve(result))));
    print("requests at once | answered/s | typical | slowest 1% | turned away (503) | other errors");
    for (const connections of [10, 50, 150, 400]) {
      const r = await run({ connections, requests: dashboard });
      const busy = r.statusCodeStats?.[503]?.count || 0;
      print([connections, Math.round((r.requests.total - busy) / r.duration), `${r.latency.p50} ms`, `${r.latency.p99} ms`, busy, r.non2xx - busy + r.errors].join(" | "));
    }
    const page = await run({ connections: 50, requests: [{ method: "GET", path: "/student_dashboard.html" }] });
    print(`Pages (on Vercel the CDN serves these): ${Math.round(page.requests.average)} requests/s`);
    await systemPool.end();
  } finally {
    server?.closeAllConnections();
    server?.close();
    await postgres.stop();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
})().then(() => 0, (err) => {
  process.stderr.write(`Load test failed: ${err.message}\n`);
  return 1;
}).then((code) => {
  console.error = () => {}; // embedded-postgres warns about exiting, but it is stopped by now
  process.exit(code);
});
