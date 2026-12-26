"use strict";

const { pool } = require("../config/db");

const InterviewModel = {
  getQuestionsByCompany: (companyId) =>
    pool.query("SELECT * FROM interview_questions WHERE company_id = $1 ORDER BY question_id", [
      companyId,
    ]),

  createQuestion: (company_id, question_text, option_a, option_b, option_c, option_d, correct_answer) =>
    pool.query(
      `INSERT INTO interview_questions
         (company_id, question_text, option_a, option_b, option_c, option_d, correct_answer)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [company_id, question_text, option_a, option_b, option_c, option_d, correct_answer],
    ),

  saveAttempt: (student_id, company_id, total_score, max_score) =>
    pool.query(
      `INSERT INTO student_attempts (student_id, company_id, total_score, max_score)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [student_id, company_id, total_score, max_score],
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