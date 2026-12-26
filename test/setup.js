"use strict";

// Runs the real app against an in-memory Postgres and fake AI providers. Nothing
// here touches the live database, sends email or calls the internet.

process.env.NODE_ENV ||= "test";
process.env.DATABASE_URL = "postgres://test:test@localhost/test";
process.env.JWT_SECRET = "test-only-secret-at-least-24-characters";
process.env.CRON_SECRET = "test-cron-secret-123456";
process.env.GROQ_API_KEY = "test";
process.env.GEMINI_API_KEY = "test";
// Set to blank so the developer's own .env cannot fill them in
for (const key of ["SMTP_URL", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "APP_URL", "ALERT_EMAIL",
  "UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "OTEL_EXPORTER_OTLP_ENDPOINT"]) process.env[key] = "";

const Module = require("module");
const { PGlite } = require("@electric-sql/pglite");
const bcrypt = require("bcryptjs");

// The tables as they were before migrations.js, copied from the live schema
const BASE_SCHEMA = `
  CREATE TABLE users (id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL, role VARCHAR(50) NOT NULL CHECK (role IN ('student','mentor','admin')),
    created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE companies (company_id SERIAL PRIMARY KEY, company_name VARCHAR(255) NOT NULL UNIQUE, description TEXT,
    icon_class VARCHAR(100), bg_color VARCHAR(50), text_color VARCHAR(50), created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE interview_questions (question_id SERIAL PRIMARY KEY, company_id INT REFERENCES companies ON DELETE CASCADE,
    question_text TEXT NOT NULL, option_a VARCHAR(255) NOT NULL, option_b VARCHAR(255) NOT NULL,
    option_c VARCHAR(255) NOT NULL, option_d VARCHAR(255) NOT NULL,
    correct_answer VARCHAR(1) NOT NULL CHECK (correct_answer IN ('0','1','2','3')), created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE student_attempts (attempt_id SERIAL PRIMARY KEY, student_id INT REFERENCES users ON DELETE CASCADE,
    company_id INT REFERENCES companies ON DELETE CASCADE, total_score INT NOT NULL, max_score INT NOT NULL,
    attempt_date TIMESTAMP DEFAULT NOW());
  CREATE TABLE mentor_feedback (feedback_id SERIAL PRIMARY KEY, mentor_id INT REFERENCES users ON DELETE CASCADE,
    student_id INT REFERENCES users ON DELETE CASCADE, feedback_type VARCHAR(100) NOT NULL, feedback_text TEXT NOT NULL,
    feedback_date TIMESTAMP DEFAULT NOW());
  CREATE TABLE mentor_assignments (assignment_id SERIAL PRIMARY KEY, mentor_id INT REFERENCES users ON DELETE CASCADE,
    student_id INT REFERENCES users ON DELETE CASCADE, assigned_date TIMESTAMP DEFAULT NOW(), UNIQUE (mentor_id, student_id));
  CREATE TABLE resumes (resume_id SERIAL PRIMARY KEY, student_id INT REFERENCES users ON DELETE CASCADE,
    resume_name VARCHAR(255) NOT NULL, file_path TEXT NOT NULL, status VARCHAR(50), upload_date TIMESTAMP DEFAULT NOW());`;

const db = new PGlite();
const ready = db.exec(BASE_SCHEMA);
const queries = [];

class Pool {
  on() {}
  async query(sql, params) {
    await ready;
    queries.push(sql);
    if (params) return db.query(sql, params);
    const results = await db.exec(sql);
    return results[results.length - 1] || { rows: [] };
  }
}

// Tests replace ai.groq / ai.gemini to choose what the provider does
const ANALYSIS = { document_type: "resume", score: 82, ats_score: 71, summary: "Good", strengths: ["Clear"], improvements: [] };
const outage = () => Object.assign(new Error("provider down"), { status: 503 });
const ai = {
  calls: [],
  groq: async () => JSON.stringify(ANALYSIS),
  gemini: async () => { throw outage(); },
};
class Groq {
  chat = { completions: { create: async (options) => {
    ai.calls.push(options.model);
    return { choices: [{ message: { content: await ai.groq(options) } }] };
  } } };
}
class GoogleGenerativeAI {
  getGenerativeModel({ model }) {
    return { generateContent: async () => {
      ai.calls.push(model);
      const text = await ai.gemini();
      return { response: { text: () => text } };
    } };
  }
}

const load = Module._load;
Module._load = function (name, ...rest) {
  if (name === "pg") return { Pool };
  if (name === "groq-sdk") return Groq;
  if (name === "@google/generative-ai") return { GoogleGenerativeAI };
  if (name === "pdf-parse") return async (buffer) => ({ text: buffer.toString() });
  return load.call(this, name, ...rest);
};

const app = require("../src/app");
const { pool, initDB } = require("../src/config/db");
const PASSWORD = "password123";

const sql = async (text, params = []) => (await pool.query(text, params)).rows;

/** Starts the app with: 1 admin, 2 and 3 mentors, 4 and 5 students. Mentor 2 has student 4. */
const start = async () => {
  await initDB();
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const [name, email, role] of [
    ["Ada", "admin@x.io", "admin"], ["Mo", "mentor@x.io", "mentor"], ["Mia", "mentor2@x.io", "mentor"],
    ["Sam", "s1@x.io", "student"], ["Sue", "s2@x.io", "student"],
  ]) await sql("INSERT INTO users (name, email, password, role, email_verified) VALUES ($1, $2, $3, $4, TRUE)", [name, email, hash, role]);
  await sql("INSERT INTO mentor_assignments (mentor_id, student_id) VALUES (2, 4)");
  await sql("INSERT INTO companies (company_name) VALUES ('Acme')");

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  /** call("POST", "/api/x", { as: cookie, body, form, headers }) */
  const call = async (method, path, { as, body, form, headers } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        "X-Requested-With": "ami-bridge",
        ...(as && { cookie: as }),
        ...(body && { "Content-Type": "application/json" }),
        ...headers,
      },
      body: form || (body && JSON.stringify(body)),
    });
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch (_) { /* a file */ }
    return { status: response.status, data, headers: response.headers };
  };

  const login = async (email, password = PASSWORD) => {
    const response = await call("POST", "/api/auth/login", { body: { email, password } });
    return { ...response, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
  };

  return { call, login, server };
};

const pdf = (content = "%PDF-1.4 " + "Built and shipped web applications. ".repeat(5), name = "cv.pdf", type = "application/pdf") => {
  const form = new FormData();
  form.append("resume", new Blob([content], { type }), name);
  return form;
};

const waitFor = async (check, ms = 5000) => {
  const stopAt = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > stopAt) throw new Error("Timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

module.exports = { start, sql, pdf, waitFor, ai, outage, ANALYSIS, queries, db };
