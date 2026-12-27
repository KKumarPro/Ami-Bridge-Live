"use strict";

const { pool } = require("../config/db");

const ResumeModel = {
  countByStudent: (studentId) =>
    pool.query("SELECT COUNT(*)::int AS count FROM resumes WHERE student_id = $1", [studentId]),

  create: (studentId, resumeName, fileKey, fileData, fileType, targetRole) =>
    pool.query(
      `INSERT INTO resumes (student_id, resume_name, file_path, file_key, file_data, file_type, target_role)
       VALUES ($1, $2, COALESCE($3, 'database'), $3, $4, $5, $6)
       RETURNING resume_id, student_id, resume_name, upload_date, file_type, target_role`,
      [studentId, resumeName, fileKey, fileData, fileType, targetRole]
    ),

  findByStudent: (studentId) =>
    pool.query(
      `SELECT resume_id, student_id, resume_name, upload_date, file_type, target_role, gemini_score, gemini_feedback
       FROM resumes WHERE student_id = $1 ORDER BY upload_date DESC`,
      [studentId]
    ),

  findForSuggestion: (resumeId) =>
    pool.query(
      "SELECT u.name, r.gemini_feedback FROM resumes r JOIN users u ON r.student_id = u.id WHERE r.resume_id = $1",
      [resumeId]
    ),

  findOwner: (resumeId) =>
    pool.query("SELECT student_id FROM resumes WHERE resume_id = $1", [resumeId]),

  findFileById: (resumeId) =>
    pool.query(
      "SELECT resume_name, file_data, file_key, file_type FROM resumes WHERE resume_id = $1",
      [resumeId]
    ),

  delete: (resumeId) =>
    pool.query("DELETE FROM resumes WHERE resume_id = $1 RETURNING file_key", [resumeId]),

  getAIFeedback: (resumeId) =>
    pool.query(
      `SELECT gemini_feedback, gemini_score, target_role, analysis_status, analysis_error,
              analysis_attempts, analysis_locked_until
       FROM resumes WHERE resume_id = $1`,
      [resumeId]
    ),

  /** One page of analysed resumes, for one mentor's students or (mentorId null) for everyone. */
  getAnalysisPage: ({ mentorId, pageSize, offset }) =>
    pool.query(
      `SELECT r.resume_id, r.student_id, r.resume_name, r.upload_date, r.target_role,
              r.gemini_feedback, r.gemini_score, r.analysis_status,
              u.name AS student_name, u.email AS student_email,
              COUNT(*) OVER()::int AS total,
              COUNT(*) FILTER (WHERE r.analysis_status IN ('queued', 'running') AND r.analysis_attempts < 3) OVER()::int AS pending
       FROM resumes r JOIN users u ON r.student_id = u.id
       WHERE $1::int IS NULL OR r.student_id IN (SELECT student_id FROM mentor_assignments WHERE mentor_id = $1::int)
       ORDER BY r.upload_date DESC, r.resume_id DESC LIMIT $2 OFFSET $3`,
      [mentorId, pageSize, offset]
    ),
};

module.exports = ResumeModel;
