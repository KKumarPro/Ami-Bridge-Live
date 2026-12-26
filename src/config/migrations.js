"use strict";

// Runs only when the number stored in schema_version is lower than this one.
// To change the schema: add to SQL below, keep it safe to run twice, raise VERSION.
// Only add things. The previous deployment keeps using this database after a rollback.
const VERSION = 1;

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

  CREATE INDEX IF NOT EXISTS idx_resumes_student       ON resumes (student_id, upload_date DESC);
  CREATE INDEX IF NOT EXISTS idx_resumes_queue         ON resumes (analysis_status) WHERE analysis_status IN ('queued', 'running');
  CREATE INDEX IF NOT EXISTS idx_attempts_student      ON student_attempts (student_id, attempt_date DESC);
  CREATE INDEX IF NOT EXISTS idx_attempts_date         ON student_attempts (attempt_date);
  CREATE INDEX IF NOT EXISTS idx_feedback_student      ON mentor_feedback (student_id, feedback_date DESC);
  CREATE INDEX IF NOT EXISTS idx_assignments_student   ON mentor_assignments (student_id);
  CREATE INDEX IF NOT EXISTS idx_questions_company     ON interview_questions (company_id);
  CREATE INDEX IF NOT EXISTS idx_internships_created   ON internships (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_users_reset_token     ON users (reset_token) WHERE reset_token IS NOT NULL;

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
