"use strict";

// Runs only when the number stored in schema_version is lower than this one.
// To change the schema: add to SQL below, keep it safe to run twice, raise VERSION.
// Only add things. The previous deployment keeps using this database after a rollback.
const VERSION = 3;

const questions = JSON.stringify(require("../data/questions")).replace(/'/g, "''");

const SQL = `
  -- Two instances starting together take turns
  SELECT pg_advisory_xact_lock(72651001);

  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS resume_name  VARCHAR(255);
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS file_data    TEXT;
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS file_type    VARCHAR(100);
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS gemini_feedback TEXT;
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS gemini_score    INTEGER;
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS target_role     VARCHAR(120);
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS ats_score       INTEGER;

  ALTER TABLE users ADD COLUMN IF NOT EXISTS course  VARCHAR(200);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS college VARCHAR(200);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS phone   VARCHAR(30);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS city    VARCHAR(150);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_otp VARCHAR(255);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_otp_expires TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token         VARCHAR(255);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMPTZ;
  UPDATE users SET email_verified = TRUE WHERE email_verified IS NULL;
  ALTER TABLE users ALTER COLUMN email_verified SET DEFAULT FALSE;
  ALTER TABLE users ALTER COLUMN email_verified SET NOT NULL;

  CREATE TABLE IF NOT EXISTS user_streaks (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    current_streak INT DEFAULT 0,
    longest_streak INT DEFAULT 0,
    last_login_date TIMESTAMPTZ DEFAULT NOW(),
    streak_reset_date TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS badge_types (
    badge_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    icon VARCHAR(50),
    color VARCHAR(20),
    criteria VARCHAR(255),
    earned_count INT DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS user_badges (
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    badge_id INT REFERENCES badge_types(badge_id) ON DELETE CASCADE,
    earned_date TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, badge_id)
  );
  CREATE TABLE IF NOT EXISTS internships (
    internship_id  SERIAL PRIMARY KEY,
    company_name   TEXT        NOT NULL,
    role           TEXT        NOT NULL,
    location       TEXT        NOT NULL,
    type           TEXT        NOT NULL DEFAULT 'unpaid',
    stipend        TEXT,
    duration       TEXT        NOT NULL,
    description    TEXT        NOT NULL,
    requirements   TEXT,
    apply_contact  TEXT        NOT NULL,
    is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS rate_limits (
    key VARCHAR(400) PRIMARY KEY,
    count INT NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
  );
  CREATE TABLE IF NOT EXISTS idempotency_keys (
    key VARCHAR(300) PRIMARY KEY,
    status INT,
    response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS latency_buckets (
    hour TIMESTAMPTZ NOT NULL,
    route VARCHAR(200) NOT NULL,
    bucket_ms INT NOT NULL,
    count INT NOT NULL,
    PRIMARY KEY (hour, route, bucket_ms)
  );

  -- Resume analysis queue: NULL (never asked), queued, running, done, failed, not_resume
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS analysis_status       VARCHAR(20);
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS analysis_error        TEXT;
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS analysis_attempts     INT NOT NULL DEFAULT 0;
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS analysis_locked_until TIMESTAMPTZ;
  UPDATE resumes SET analysis_status = 'done'
    WHERE gemini_feedback IS NOT NULL AND analysis_status IS NULL;

  -- Quizzes. A question with no company is used where a company has too few of its own.
  -- Removed questions are only switched off, so past results keep their review.
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS topic       VARCHAR(100);
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS difficulty  VARCHAR(10);
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS code        TEXT;
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS explanation TEXT;
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS is_active   BOOLEAN NOT NULL DEFAULT TRUE;
  ALTER TABLE interview_questions ADD COLUMN IF NOT EXISTS seed_key    VARCHAR(120);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_seed ON interview_questions (seed_key);

  CREATE TABLE IF NOT EXISTS quiz_sessions (
    session_id   SERIAL PRIMARY KEY,
    student_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company_id   INT NOT NULL REFERENCES companies(company_id) ON DELETE CASCADE,
    question_ids INT[] NOT NULL,
    answers      JSONB NOT NULL DEFAULT '{}',
    started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_quiz_sessions_student ON quiz_sessions (student_id, expires_at);

  -- Set only for quizzes scored by the server; one result per session
  ALTER TABLE student_attempts ADD COLUMN IF NOT EXISTS quiz_session_id  INT;
  ALTER TABLE student_attempts ADD COLUMN IF NOT EXISTS duration_seconds INT;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_quiz_session ON student_attempts (quiz_session_id);
  CREATE TABLE IF NOT EXISTS attempt_details (
    detail_id       SERIAL PRIMARY KEY,
    attempt_id      INT REFERENCES student_attempts(attempt_id) ON DELETE CASCADE,
    question_id     INT REFERENCES interview_questions(question_id),
    selected_answer VARCHAR(1),
    correct_answer  VARCHAR(1),
    is_correct      BOOLEAN NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attempt_details_attempt ON attempt_details (attempt_id);

  -- The first sample questions, replaced by the full bank
  UPDATE interview_questions SET is_active = FALSE
    WHERE seed_key IS NULL AND topic IS NULL AND question_text IN (
      'What is the time complexity of binary search?', 'Which language is mainly used for Android?',
      'Which protocol is used for secure websites?', 'Which AWS service is used for storage?',
      'Which data structure uses FIFO?', 'What is the full form of OOP?')
    AND NOT EXISTS (SELECT 1 FROM interview_questions WHERE seed_key IS NOT NULL);

  INSERT INTO interview_questions
    (company_id, seed_key, topic, difficulty, question_text, code, option_a, option_b, option_c, option_d, correct_answer, explanation)
  SELECT c.company_id, q.seed_key, q.topic, q.difficulty, q.text, q.code, q.a, q.b, q.c, q.d, q.answer, q.explanation
    FROM jsonb_to_recordset('${questions}'::jsonb) AS q (seed_key TEXT, company TEXT, topic TEXT, difficulty TEXT,
      text TEXT, code TEXT, a TEXT, b TEXT, c TEXT, d TEXT, answer TEXT, explanation TEXT)
    LEFT JOIN companies c ON c.company_name = q.company
    WHERE q.company IS NULL OR c.company_id IS NOT NULL
  ON CONFLICT (seed_key) DO NOTHING;

  UPDATE companies SET icon_class = 'fab fa-' || LOWER(company_name)
    WHERE icon_class = 'fas fa-building' AND company_name IN ('Google', 'Microsoft', 'Amazon');

  CREATE INDEX IF NOT EXISTS idx_resumes_student       ON resumes (student_id, upload_date DESC);
  CREATE INDEX IF NOT EXISTS idx_resumes_queue         ON resumes (analysis_status) WHERE analysis_status IN ('queued', 'running');
  CREATE INDEX IF NOT EXISTS idx_attempts_student      ON student_attempts (student_id, attempt_date DESC);
  CREATE INDEX IF NOT EXISTS idx_attempts_date         ON student_attempts (attempt_date);
  CREATE INDEX IF NOT EXISTS idx_feedback_student      ON mentor_feedback (student_id, feedback_date DESC);
  CREATE INDEX IF NOT EXISTS idx_assignments_student   ON mentor_assignments (student_id);
  CREATE INDEX IF NOT EXISTS idx_questions_company     ON interview_questions (company_id);
  CREATE INDEX IF NOT EXISTS idx_internships_created   ON internships (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_users_reset_token     ON users (reset_token) WHERE reset_token IS NOT NULL;

  CREATE INDEX IF NOT EXISTS idx_feedback_mentor       ON mentor_feedback (mentor_id);
  CREATE INDEX IF NOT EXISTS idx_attempts_company      ON student_attempts (company_id);
  CREATE INDEX IF NOT EXISTS idx_attempt_details_question ON attempt_details (question_id);

  -- The app looks emails up in lower case. A clash is left alone for an admin to sort out.
  UPDATE users u SET email = LOWER(TRIM(u.email))
    WHERE u.email <> LOWER(TRIM(u.email))
      AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id <> u.id AND LOWER(TRIM(o.email)) = LOWER(TRIM(u.email)));

  -- NOT VALID: checks new rows and leaves old ones alone
  ALTER TABLE student_attempts   DROP CONSTRAINT IF EXISTS attempts_valid;
  ALTER TABLE student_attempts   ADD  CONSTRAINT attempts_valid CHECK
    (student_id IS NOT NULL AND company_id IS NOT NULL AND max_score > 0 AND total_score BETWEEN 0 AND max_score) NOT VALID;
  ALTER TABLE mentor_assignments DROP CONSTRAINT IF EXISTS assignments_valid;
  ALTER TABLE mentor_assignments ADD  CONSTRAINT assignments_valid CHECK (student_id IS NOT NULL AND mentor_id IS NOT NULL) NOT VALID;
  ALTER TABLE mentor_feedback    DROP CONSTRAINT IF EXISTS feedback_valid;
  ALTER TABLE mentor_feedback    ADD  CONSTRAINT feedback_valid CHECK (student_id IS NOT NULL AND mentor_id IS NOT NULL) NOT VALID;
  ALTER TABLE resumes            DROP CONSTRAINT IF EXISTS resumes_valid;
  ALTER TABLE resumes            ADD  CONSTRAINT resumes_valid CHECK (student_id IS NOT NULL) NOT VALID;

  INSERT INTO badge_types (name, description, icon, color, criteria)
  VALUES
    ('Profile Starter', 'Viewed your first profile', 'user', 'blue', 'first_view'),
    ('Profile Complete', '50% profile complete', 'check-circle', 'green', 'profile_50'),
    ('Resume Uploaded', 'Uploaded first resume', 'file', 'purple', 'resume_1'),
    ('Resume Score 50+', 'Achieved resume score >= 50', 'star', 'amber', 'resume_50'),
    ('Resume Score 75+', 'Achieved resume score >= 75', 'star-fill', 'yellow', 'resume_75'),
    ('Resume Score 90+', 'Achieved resume score >= 90', 'award', 'gold', 'resume_90'),
    ('Quiz Starter', 'Completed first quiz', 'play-circle', 'blue', 'quiz_1'),
    ('5 Quizzes Done', 'Completed 5 quizzes', 'list-check', 'cyan', 'quiz_5'),
    ('10 Quizzes Done', 'Completed 10 quizzes', 'trophy', 'lime', 'quiz_10'),
    ('7-Day Streak', 'Maintained 7-day streak', 'flame', 'red', 'streak_7'),
    ('30-Day Streak', 'Maintained 30-day streak', 'lightning-fill', 'orange', 'streak_30'),
    ('Interview Ready', 'Assigned to mentor', 'handshake', 'indigo', 'mentor_assigned')
  ON CONFLICT (name) DO NOTHING;

  CREATE TABLE IF NOT EXISTS schema_version (id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1), version INT NOT NULL);
  INSERT INTO schema_version (id, version) VALUES (1, ${VERSION})
    ON CONFLICT (id) DO UPDATE SET version = GREATEST(schema_version.version, EXCLUDED.version);
`;

module.exports = { VERSION, SQL };
