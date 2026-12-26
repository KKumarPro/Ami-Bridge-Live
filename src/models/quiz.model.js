"use strict";

const { pool } = require("../config/db");

// Time allowed for the last answers to arrive after the clock reaches zero
const GRACE = "INTERVAL '30 seconds'";
const NOT_SUBMITTED = "NOT EXISTS (SELECT 1 FROM student_attempts a WHERE a.quiz_session_id = s.session_id)";

const QuizModel = {
  /** Questions per company and topic. company_id null is the shared set. */
  countTopics: () =>
    pool.query(
      `SELECT company_id, COALESCE(topic, 'General') AS topic, COUNT(*)::int AS count
       FROM interview_questions WHERE is_active
       GROUP BY 1, 2 ORDER BY MIN(question_id)`,
    ),

  getStudentStats: (studentId) =>
    pool.query(
      `SELECT company_id, COUNT(*)::int AS attempts,
              MAX(ROUND(100.0 * total_score / NULLIF(max_score, 0)))::int AS best_percent
       FROM student_attempts WHERE student_id = $1 GROUP BY company_id`,
      [studentId],
    ),

  getOpenSessions: (studentId) =>
    pool.query(
      `SELECT s.session_id, s.company_id, s.question_ids, s.answers,
              EXTRACT(EPOCH FROM s.expires_at - NOW())::int AS seconds_left
       FROM quiz_sessions s
       WHERE s.student_id = $1 AND s.expires_at > NOW() AND ${NOT_SUBMITTED}
       ORDER BY s.session_id`,
      [studentId],
    ),

  /** Sessions that ran out of time with answers saved but were never submitted. */
  getExpiredSessions: (studentId) =>
    pool.query(
      `SELECT s.session_id FROM quiz_sessions s
       WHERE s.student_id = $1 AND s.expires_at + ${GRACE} < NOW() AND s.answers <> '{}' AND ${NOT_SUBMITTED}`,
      [studentId],
    ),

  /**
   * Picks the questions the student has seen least, evenly across topics.
   * Shared questions are used only when the company runs out.
   */
  createSession: (studentId, companyId, limit, secondsEach) =>
    pool.query(
      `WITH pool AS (
         SELECT q.question_id, q.company_id, COALESCE(q.topic, 'General') AS topic,
                COALESCE(seen.times, 0) AS times,
                ROW_NUMBER() OVER (PARTITION BY q.company_id, q.topic
                                   ORDER BY COALESCE(seen.times, 0), RANDOM()) AS turn
         FROM interview_questions q
         LEFT JOIN (SELECT d.question_id, COUNT(*) AS times
                    FROM attempt_details d JOIN student_attempts a ON a.attempt_id = d.attempt_id
                    WHERE a.student_id = $1 GROUP BY 1) seen ON seen.question_id = q.question_id
         WHERE q.is_active AND (q.company_id = $2 OR q.company_id IS NULL)
       ), picked AS (
         SELECT * FROM pool ORDER BY (company_id IS NULL), times, turn, RANDOM() LIMIT $3
       )
       INSERT INTO quiz_sessions (student_id, company_id, question_ids, expires_at)
       SELECT $1, c.company_id, ids.list, NOW() + CARDINALITY(ids.list) * $4 * INTERVAL '1 second'
       FROM companies c,
            (SELECT ARRAY_AGG(question_id ORDER BY (company_id IS NULL), topic, question_id) AS list FROM picked) ids
       WHERE c.company_id = $2 AND ids.list IS NOT NULL
       RETURNING session_id, company_id, question_ids, answers, EXTRACT(EPOCH FROM expires_at - NOW())::int AS seconds_left`,
      [studentId, companyId, limit, secondsEach],
    ),

  /** Without the right answers. Safe to send to students. */
  getQuestionsForStudent: (ids) =>
    pool.query(
      `SELECT question_id, COALESCE(topic, 'General') AS topic, difficulty, question_text, code,
              ARRAY[option_a, option_b, option_c, option_d] AS options
       FROM interview_questions WHERE question_id = ANY($1::int[])
       ORDER BY ARRAY_POSITION($1::int[], question_id)`,
      [ids],
    ),

  saveAnswers: (studentId, sessionId, answers) =>
    pool.query(
      `UPDATE quiz_sessions s SET answers = $3
       WHERE s.session_id = $1 AND s.student_id = $2 AND NOW() <= s.expires_at + ${GRACE} AND ${NOT_SUBMITTED}
       RETURNING s.session_id`,
      [sessionId, studentId, answers],
    ),

  getSession: (studentId, sessionId) =>
    pool.query(
      `SELECT s.*, NOW() <= s.expires_at + ${GRACE} AS in_time,
              (SELECT a.attempt_id FROM student_attempts a WHERE a.quiz_session_id = s.session_id) AS attempt_id
       FROM quiz_sessions s WHERE s.session_id = $1 AND s.student_id = $2`,
      [sessionId, studentId],
    ),

  /** Scores the answers and saves the result in one step. Returns no row if the session already has a result. */
  saveResult: (sessionId, answers) =>
    pool.query(
      `WITH graded AS (
         SELECT t.position, q.question_id, q.correct_answer, $2::jsonb ->> q.question_id::text AS selected,
                COALESCE($2::jsonb ->> q.question_id::text = q.correct_answer, FALSE) AS is_correct
         FROM quiz_sessions s, UNNEST(s.question_ids) WITH ORDINALITY AS t (id, position)
         JOIN interview_questions q ON q.question_id = t.id
         WHERE s.session_id = $1
       ), attempt AS (
         INSERT INTO student_attempts (student_id, company_id, total_score, max_score, quiz_session_id, duration_seconds)
         SELECT s.student_id, s.company_id,
                (SELECT COUNT(*) FROM graded WHERE is_correct), (SELECT COUNT(*) FROM graded),
                s.session_id, EXTRACT(EPOCH FROM LEAST(NOW(), s.expires_at) - s.started_at)::int
         FROM quiz_sessions s WHERE s.session_id = $1
         ON CONFLICT (quiz_session_id) DO NOTHING
         RETURNING attempt_id
       ), details AS (
         INSERT INTO attempt_details (attempt_id, question_id, selected_answer, correct_answer, is_correct)
         SELECT a.attempt_id, g.question_id, g.selected, g.correct_answer, g.is_correct
         FROM attempt a, graded g ORDER BY g.position
       )
       SELECT attempt_id FROM attempt`,
      [sessionId, answers],
    ),

  getAttempt: (attemptId) =>
    pool.query(
      `SELECT a.attempt_id, a.student_id, a.company_id, c.company_name, a.total_score, a.max_score,
              a.duration_seconds, a.attempt_date
       FROM student_attempts a JOIN companies c ON c.company_id = a.company_id
       WHERE a.attempt_id = $1 AND a.quiz_session_id IS NOT NULL`,
      [attemptId],
    ),

  getAttemptQuestions: (attemptId) =>
    pool.query(
      `SELECT COALESCE(q.topic, 'General') AS topic, q.difficulty, q.question_text, q.code, q.explanation,
              ARRAY[q.option_a, q.option_b, q.option_c, q.option_d] AS options,
              d.selected_answer::int AS selected, d.correct_answer::int AS correct, d.is_correct
       FROM attempt_details d JOIN interview_questions q ON q.question_id = d.question_id
       WHERE d.attempt_id = $1 ORDER BY d.detail_id`,
      [attemptId],
    ),
};

module.exports = QuizModel;
