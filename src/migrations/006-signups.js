"use strict";

module.exports = `
  -- Sign-ups whose email is not confirmed yet. The account in users is made only when the code
  -- from the email is entered, so a made-up address never becomes an account. Out of reach for app_user.
  CREATE TABLE IF NOT EXISTS signups (
    signup_id  UUID PRIMARY KEY,
    email      VARCHAR(255) NOT NULL,
    name       VARCHAR(255) NOT NULL,
    password   VARCHAR(255) NOT NULL,
    code       VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_signups_email ON signups (email, created_at DESC);
`;
