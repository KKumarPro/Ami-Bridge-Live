"use strict";

const { parse } = require("csv-parse/sync");
const { systemPool: pool } = require("../config/db");
const { hashPassword } = require("../utils/password");
const { emailProblem } = require("./emailCheck.service");
const { passwordProblem } = require("./password.service");
const { createLimiter } = require("../utils/limiter");
const { hasMarkup } = require("../utils/validator");

const MAX_ROWS = 500; // each password hash takes real CPU time

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const readRows = (buffer) => {
  let rows;
  try {
    rows = parse(buffer.toString("utf-8"), { bom: true, columns: true, skip_empty_lines: true, trim: true });
  } catch (err) {
    throw badRequest(`The CSV file could not be read: ${err.message}`);
  }
  if (!rows.length) throw badRequest("CSV file is empty");
  if (rows.length > MAX_ROWS) throw badRequest(`Please upload at most ${MAX_ROWS} students at a time.`);
  const missing = ["name", "email", "password"].filter((column) => !(column in rows[0]));
  if (missing.length) {
    throw badRequest(
      `CSV missing required columns: ${missing.join(", ")}. Required: name, email, password. Optional: mentor_email`,
    );
  }
  const clean = (email) => String(email || "").trim().toLowerCase();
  return rows.map((row) => ({ ...row, email: clean(row.email), mentor_email: clean(row.mentor_email) }));
};

const bulkRegister = async (buffer) => {
  const rows = readRows(buffer);
  const failed = [];
  const skipped = [];
  const valid = new Map(); // by email, so a repeated row is created once

  const oneOfTen = createLimiter({ running: 10, waiting: MAX_ROWS }); // domains to look up at a time
  const emailProblems = await Promise.all(rows.map((row) => row.email && oneOfTen(() => emailProblem(row.email))));

  for (const [i, row] of rows.entries()) {
    const { name, email, password } = row;
    if (!name || !email || !password) failed.push({ email: email || "?", reason: "Missing required fields" });
    else if (hasMarkup(name) || name.length > 200) failed.push({ email: email.slice(0, 254), reason: "Invalid name" });
    else if (emailProblems[i]) failed.push({ email: hasMarkup(email) ? "?" : email.slice(0, 254), reason: emailProblems[i] });
    else if (passwordProblem(password, row)) failed.push({ email, reason: passwordProblem(password, row) });
    else if (valid.has(email)) skipped.push({ email, reason: "Repeated in this file" });
    else valid.set(email, row);
  }

  const existing = await pool.query("SELECT email FROM users WHERE email = ANY($1::text[])", [[...valid.keys()]]);
  for (const { email } of existing.rows) {
    valid.delete(email);
    skipped.push({ email, reason: "Already exists" });
  }

  const students = [...valid.values()];
  const hashes = [];
  for (const student of students) hashes.push(await hashPassword(student.password));

  // One statement, so no student is created without their mentor link
  const created = students.length
    ? await pool.query(
        `WITH input AS (
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS t(name, email, password, mentor_email)
         ), new_users AS (
           INSERT INTO users (name, email, password, role)
           SELECT name, email, password, 'student' FROM input
           ON CONFLICT (email) DO NOTHING
           RETURNING id, name, email
         ), links AS (
           INSERT INTO mentor_assignments (mentor_id, student_id)
           SELECT m.id, n.id FROM new_users n
           JOIN input i ON i.email = n.email
           JOIN users m ON m.email = i.mentor_email AND m.role = 'mentor'
         )
         SELECT name, email FROM new_users`,
        [students.map((s) => s.name), students.map((s) => s.email), hashes, students.map((s) => s.mentor_email || null)],
      )
    : { rows: [] };

  return {
    message: "Bulk registration complete.",
    total: rows.length,
    created: created.rows.length,
    skipped: skipped.length,
    failed: failed.length,
    details: { success: created.rows, failed, skipped },
  };
};

module.exports = { bulkRegister };
