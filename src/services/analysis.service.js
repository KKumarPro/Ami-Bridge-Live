"use strict";

const { pool, systemPool } = require("../config/db");
const { analyzeResume } = require("./ai.service");
const badgeService = require("./badge.service");
const errorLog = require("./errorLog.service");
const storage = require("./storage.service");
const { isEnabled } = require("./feature.service");
const { extractTextFromPDF } = require("../utils/parser");
const { runInBackground } = require("../utils/background");
const logger = require("../utils/logger");

/**
 * Resume analysis queue, kept in the resumes table so every instance shares it.
 * A worker claims one row at a time. If its instance dies, the claim runs out
 * and another worker takes the row, up to MAX_ATTEMPTS times.
 */
const MAX_ATTEMPTS = 3;
const LOCK_MINUTES = 5; // longer than the time budget in ai.service.js
const DRAIN_BUDGET_MS = 60_000;

const HAS_FILE = "(file_data IS NOT NULL OR file_key IS NOT NULL)";
const CLAIMABLE = `${HAS_FILE} AND analysis_attempts < ${MAX_ATTEMPTS} AND (
  analysis_status = 'queued' OR (analysis_status = 'running' AND analysis_locked_until < NOW()))`;

/** Claims a given resume, or the oldest waiting one when resumeId is null. */
const claim = async (resumeId = null) => {
  const result = await pool.query(
    `UPDATE resumes r
     SET analysis_status = 'running', analysis_attempts = analysis_attempts + 1,
         analysis_locked_until = clock_timestamp() + INTERVAL '${LOCK_MINUTES} minutes'
     FROM users u
     WHERE u.id = r.student_id AND r.resume_id = (
       SELECT resume_id FROM resumes
       WHERE ${CLAIMABLE} AND ($1::int IS NULL OR resume_id = $1::int)
       ORDER BY upload_date LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING r.resume_id, r.student_id, r.file_data, r.file_key, r.target_role, u.name AS student_name,
               r.analysis_attempts AS attempts, r.analysis_locked_until::text AS lock`,
    [resumeId],
  );
  return result.rows[0] || null;
};

// The lock value identifies this claim, so a worker that lost its claim cannot
// overwrite a newer result.
const finish = (job, status, { error = null, analysis = null } = {}) =>
  pool.query(
    `UPDATE resumes
     SET analysis_status = $3, analysis_error = $4, analysis_locked_until = NULL,
         gemini_feedback = COALESCE($5, gemini_feedback),
         gemini_score    = CASE WHEN $5::text IS NULL THEN gemini_score ELSE $6::int END,
         ats_score       = CASE WHEN $5::text IS NULL THEN ats_score ELSE $7::int END
     WHERE resume_id = $1 AND analysis_status = 'running' AND analysis_locked_until = $2::timestamptz
     RETURNING resume_id`,
    [
      job.resume_id, job.lock, status, error,
      analysis ? JSON.stringify(analysis) : null,
      analysis ? Math.round(analysis.score) : null,
      typeof analysis?.ats_score === "number" ? Math.round(analysis.ats_score) : null,
    ],
  );

/**
 * A failed analysis is tried again by the daily job. After the last try it stays in the table
 * as failed: the admin's System page lists it, and the error log tells the owner.
 */
const fail = async (job, message, err) => {
  await finish(job, "failed", { error: message });
  if (job.attempts < MAX_ATTEMPTS) return;
  await errorLog.record({
    place: "Resume analysis",
    message: `Gave up after ${MAX_ATTEMPTS} tries: ${err?.message || message}`,
    stack: err?.stack,
  });
};

const analyseJob = async (job) => {
  const targetRole = job.target_role || "Web Developer";
  try {
    const pdf = job.file_key ? await storage.read(job.file_key) : Buffer.from(job.file_data, "base64");
    const text = await extractTextFromPDF(pdf);
    const analysis = await analyzeResume(text, job.student_name, pdf.toString("base64"), targetRole);
    if (analysis._generic) {
      await fail(job, analysis.summary);
      return;
    }
    const saved = await finish(job, "done", { analysis: { ...analysis, target_role: targetRole } });
    if (saved.rows.length) await badgeService.awardResumeScoreBadges(job.student_id, analysis.score);
  } catch (err) {
    const notResume = err.code === "NOT_A_RESUME";
    if (notResume) return void (await finish(job, "not_resume", { error: err.message }));
    logger.error("[Analysis] Failed:", err.message, { resumeId: job.resume_id });
    await fail(job, "The analysis failed. Please try again.", err);
  }
};

let draining = false;

/** Works through the queue. Later calls and the daily job continue what is left. */
const drain = async () => {
  if (draining) return;
  draining = true;
  const stopAt = Date.now() + DRAIN_BUDGET_MS;
  try {
    let job;
    while (Date.now() < stopAt && (await isEnabled("resume_analysis")) && (job = await claim())) await analyseJob(job);
  } finally {
    draining = false;
  }
};

const drainInBackground = () => runInBackground("resume analysis", drain);

/** Queues one resume on a user's request and starts on it straight away. */
const request = async (resumeId, targetRole) => {
  const result = await pool.query(
    `UPDATE resumes
     SET analysis_status = 'queued', analysis_attempts = 0, analysis_error = NULL,
         analysis_locked_until = NULL, target_role = COALESCE($2, target_role)
     WHERE resume_id = $1 AND ${HAS_FILE}
     RETURNING resume_id`,
    [resumeId, targetRole],
  );
  if (!result.rows.length) return false;
  runInBackground("resume analysis", async () => {
    const job = await claim(resumeId);
    if (job) await analyseJob(job);
  });
  return true;
};

/** Queues every resume that was never analysed, for one mentor's students or for everyone. */
const queueMissing = async (mentorId = null) => {
  await pool.query(
    `UPDATE resumes SET analysis_status = 'queued'
     WHERE analysis_status IS NULL AND ${HAS_FILE}
       AND ($1::int IS NULL OR student_id IN (SELECT student_id FROM mentor_assignments WHERE mentor_id = $1::int))`,
    [mentorId],
  );
};

/** Daily catch-up: also gives failed resumes another try, within MAX_ATTEMPTS. */
const catchUp = async () => {
  await pool.query(
    `UPDATE resumes SET analysis_status = 'queued'
     WHERE analysis_status = 'failed' AND ${HAS_FILE} AND analysis_attempts < ${MAX_ATTEMPTS}`,
  );
  await queueMissing();
  await drain();
};

/** Analyses that were given up, for the admin's System page. */
const listFailed = async () =>
  (await systemPool.query(
    `SELECT r.resume_id, r.resume_name, u.name AS student_name, r.analysis_error AS error, r.upload_date
     FROM resumes r JOIN users u ON u.id = r.student_id
     WHERE r.analysis_status = 'failed' AND r.analysis_attempts >= ${MAX_ATTEMPTS}
     ORDER BY r.upload_date DESC LIMIT 50`,
  )).rows;

/** What to tell the user. A claim that ran out for the last time counts as failed. */
const publicStatus = (row) => {
  const expired = row.analysis_status === "running" && new Date(row.analysis_locked_until) < new Date();
  if (expired && row.analysis_attempts >= MAX_ATTEMPTS) return "failed";
  return row.analysis_status || "none";
};

module.exports = { listFailed, request, queueMissing, drainInBackground, catchUp, publicStatus, claim, finish };
