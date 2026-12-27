"use strict";

module.exports = `
  -- One row per signed-in browser. The secret in its cookie is replaced every few minutes, and
  -- only its hash is kept here (see session.service.js). Out of reach for app_user.
  CREATE TABLE IF NOT EXISTS sessions (
    session_id    UUID PRIMARY KEY,
    user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash    CHAR(64) NOT NULL,
    previous_hash CHAR(64),
    confirmed     BOOLEAN NOT NULL DEFAULT TRUE,
    rotated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at    TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

  -- Where the PDF is in the file store. Without it, the PDF is in file_data.
  ALTER TABLE resumes ADD COLUMN IF NOT EXISTS file_key TEXT;
  CREATE INDEX IF NOT EXISTS idx_resumes_failed ON resumes (upload_date DESC) WHERE analysis_status = 'failed';
`;
