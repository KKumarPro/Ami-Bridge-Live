"use strict";

const { pool } = require("../config/db");

/** Everything the mentor dashboard opens with, in three queries however many students there are. */
const getOverview = async (mentorId) => {
  const mine = "SELECT student_id FROM mentor_assignments WHERE mentor_id = $1";
  const [students, resumes, feedback] = await Promise.all([
    pool.query(
      `SELECT u.id AS student_id, u.name, u.email FROM mentor_assignments ma
       JOIN users u ON u.id = ma.student_id WHERE ma.mentor_id = $1 ORDER BY ma.assignment_id DESC`,
      [mentorId],
    ),
    pool.query(
      `SELECT resume_id, student_id, resume_name, upload_date, target_role, gemini_score, status
       FROM resumes WHERE student_id IN (${mine}) ORDER BY upload_date DESC`,
      [mentorId],
    ),
    pool.query(
      `SELECT feedback_id, student_id, feedback_type, feedback_text, feedback_date
       FROM mentor_feedback WHERE mentor_id = $1 AND student_id IN (${mine}) ORDER BY feedback_date DESC`,
      [mentorId],
    ),
  ]);
  return { students: students.rows, resumes: resumes.rows, feedback: feedback.rows };
};

module.exports = { getOverview };
