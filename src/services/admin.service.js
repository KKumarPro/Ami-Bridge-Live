"use strict";

const { pool } = require("../config/db");

/** Numbers for the admin overview, counted by the database instead of from full lists. */
const getSummary = async () => {
  const [counts, days] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE role = 'student')::int AS students,
         (SELECT COUNT(*) FROM users WHERE role = 'mentor')::int  AS mentors,
         (SELECT COUNT(*) FROM users WHERE role = 'admin')::int   AS admins,
         (SELECT COUNT(*) FROM companies)::int                    AS companies,
         (SELECT COUNT(*) FROM student_attempts)::int             AS attempts,
         (SELECT COUNT(*) FROM users u WHERE role = 'student' AND NOT EXISTS
           (SELECT 1 FROM mentor_assignments m WHERE m.student_id = u.id))::int AS unassigned_students`,
    ),
    pool.query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, COUNT(a.attempt_id)::int AS count
       FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, INTERVAL '1 day') AS day
       LEFT JOIN student_attempts a ON a.attempt_date >= day AND a.attempt_date < day + INTERVAL '1 day'
       GROUP BY day ORDER BY day`,
    ),
  ]);
  return { ...counts.rows[0], attempts_by_day: days.rows };
};

/** Ids and names for the mentor assignment dropdowns. */
const getPeople = async () => {
  const result = await pool.query(
    "SELECT id, name, role FROM users WHERE role IN ('student', 'mentor') ORDER BY name, id",
  );
  const pick = (role) => result.rows.filter((u) => u.role === role).map(({ id, name }) => ({ id, name }));
  return { mentors: pick("mentor"), students: pick("student") };
};

module.exports = { getSummary, getPeople };
