"use strict";

const { pool } = require("../config/db");

const InterviewModel = {
  /** companyId null means the shared questions. */
  getQuestions: (companyId) =>
    pool.query(
      `SELECT question_id, company_id, topic, difficulty, question_text, code,
              option_a, option_b, option_c, option_d, correct_answer, explanation
       FROM interview_questions
       WHERE is_active AND company_id IS NOT DISTINCT FROM $1
       ORDER BY topic NULLS LAST, question_id`,
      [companyId],
    ),

  createQuestion: (q) =>
    pool.query(
      `INSERT INTO interview_questions
         (company_id, topic, difficulty, question_text, code, option_a, option_b, option_c, option_d, correct_answer, explanation)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [q.company_id, q.topic, q.difficulty, q.question_text, q.code, ...q.options, q.correct_answer, q.explanation],
    ),

  updateQuestion: (questionId, q) =>
    pool.query(
      `UPDATE interview_questions
       SET company_id = $2, topic = $3, difficulty = $4, question_text = $5, code = $6,
           option_a = $7, option_b = $8, option_c = $9, option_d = $10, correct_answer = $11, explanation = $12
       WHERE question_id = $1 AND is_active
       RETURNING *`,
      [questionId, q.company_id, q.topic, q.difficulty, q.question_text, q.code, ...q.options, q.correct_answer, q.explanation],
    ),

  retireQuestion: (questionId) =>
    pool.query(
      "UPDATE interview_questions SET is_active = FALSE WHERE question_id = $1 AND is_active RETURNING question_id",
      [questionId],
    ),

  getAttemptsByStudent: (studentId) =>
    pool.query(
      `SELECT sa.*, c.company_name, c.icon_class, c.bg_color, c.text_color
       FROM student_attempts sa
       JOIN companies c ON sa.company_id = c.company_id
       WHERE sa.student_id = $1
       ORDER BY sa.attempt_date DESC`,
      [studentId],
    ),

  countAttempts: (studentId) =>
    pool.query("SELECT COUNT(*)::int AS count FROM student_attempts WHERE student_id = $1", [studentId]),

  getFeedbackForStudent: (studentId) =>
    pool.query(
      `SELECT f.*, u.name AS mentor_name
       FROM mentor_feedback f
       JOIN users u ON f.mentor_id = u.id
       WHERE f.student_id = $1
       ORDER BY f.feedback_date DESC`,
      [studentId],
    ),

  saveFeedback: (mentor_id, student_id, feedback_type, feedback_text) =>
    pool.query(
      `INSERT INTO mentor_feedback (mentor_id, student_id, feedback_type, feedback_text)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [mentor_id, student_id, feedback_type, feedback_text],
    ),

  // ── Assignments ──────────────────────────────────────────────────────────────

  getAssignmentsPage: ({ pageSize, offset }) =>
    pool.query(
      `SELECT ma.assignment_id, ma.assigned_date,
              ma.mentor_id,  um.name AS mentor_name,
              ma.student_id, us.name AS student_name,
              COUNT(*) OVER()::int AS total
       FROM mentor_assignments ma
       JOIN users um ON ma.mentor_id  = um.id
       JOIN users us ON ma.student_id = us.id
       ORDER BY ma.assignment_id DESC LIMIT $1 OFFSET $2`,
      [pageSize, offset],
    ),

  assignStudentToMentor: (mentorId, studentId) =>
    pool.query(
      `INSERT INTO mentor_assignments (mentor_id, student_id)
       SELECT m.id, s.id FROM users m, users s
       WHERE m.id = $1 AND m.role = 'mentor' AND s.id = $2 AND s.role = 'student'
       RETURNING assignment_id`,
      [mentorId, studentId],
    ),

  checkAssignmentExists: (mentorId, studentId) =>
    pool.query(
      "SELECT 1 FROM mentor_assignments WHERE mentor_id = $1 AND student_id = $2",
      [mentorId, studentId],
    ),

  // NEW — remove one assignment row by PK
  deleteAssignment: (assignmentId) =>
    pool.query(
      "DELETE FROM mentor_assignments WHERE assignment_id = $1 RETURNING assignment_id",
      [assignmentId],
    ),
};

module.exports = InterviewModel;