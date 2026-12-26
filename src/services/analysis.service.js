"use strict";

const { pool } = require("../config/db");
const { analyzeResume } = require("./ai.service");
const badgeService = require("./badge.service");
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

const CLAIMABLE = `file_data IS NOT NULL AND analysis_attempts < ${MAX_ATTEMPTS} AND (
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
     RETURNING r.resume_id, r.student_id, r.file_data, r.target_role, u.name AS student_name,
               r.analysis_locked_until::text AS lock`,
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

const analyseJob = async (job) => {
  const targetRole = job.target_role || "Web Developer";
  try {
    const text = await extractTextFromPDF(Buffer.from(job.file_data, "base64"));
    const analysis = await analyzeResume(text, job.student_name, job.file_data, targetRole);
    if (analysis._generic) {
      await finish(job, "failed", { error: analysis.summary });
      return;
    }
    const saved = await finish(job, "done", { analysis: { ...analysis, target_role: targetRole } });
    if (saved.rows.length) await badgeService.awardResumeScoreBadges(job.student_id, analysis.score);
  } catch (err) {
    const notResume = err.code === "NOT_A_RESUME";
    if (!notResume) logger.error("[Analysis] Failed:", err.message, { resumeId: job.resume_id });
    await finish(job, notResume ? "not_resume" : "failed", {
      error: notResume ? err.message : "The analysis failed. Please try again.",
    });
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
    while (Date.now() < stopAt && (job = await claim())) await analyseJob(job);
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
     WHERE resume_id = $1 AND file_data IS NOT NULL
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
     WHERE analysis_status IS NULL AND file_data IS NOT NULL
       AND ($1::int IS NULL OR student_id IN (SELECT student_id FROM mentor_assignments WHERE mentor_id = $1::int))`,
    [mentorId],
  );
};

/** Daily catch-up: also gives failed resumes another try, within MAX_ATTEMPTS. */
const catchUp = async () => {
  await pool.query(
    `UPDATE resumes SET analysis_status = 'queued'
     WHERE analysis_status = 'failed' AND file_data IS NOT NULL AND analysis_attempts < ${MAX_ATTEMPTS}`,
  );
  await queueMissing();
  await drain();
};

/** What to tell the user. A claim that ran out for the last time counts as failed. */
const publicStatus = (row) => {
  const expired = row.analysis_status === "running" && new Date(row.analysis_locked_until) < new Date();
  if (expired && row.analysis_attempts >= MAX_ATTEMPTS) return "failed";
  return row.analysis_status || "none";
};

module.exports = { request, queueMissing, drainInBackground, catchUp, publicStatus, claim, finish };
