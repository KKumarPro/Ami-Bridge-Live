"use strict";

const { systemPool } = require("../config/db");

/** Sign-ups whose email is not confirmed yet. */
const SignupModel = {
  create: ({ id, email, name, password, code, expiresAt }) =>
    systemPool.query(
      "INSERT INTO signups (signup_id, email, name, password, code, expires_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, email, name, password, code, expiresAt],
    ),

  /** Needs the id as well: only the browser that signed up has it. */
  find: (id, email) =>
    systemPool.query("SELECT * FROM signups WHERE signup_id = $1 AND email = $2", [id, email]),

  findLatest: (email) =>
    systemPool.query("SELECT signup_id, password FROM signups WHERE email = $1 ORDER BY created_at DESC LIMIT 3", [email]),

  setCode: (id, code, expiresAt) =>
    systemPool.query("UPDATE signups SET code = $2, expires_at = $3 WHERE signup_id = $1", [id, code, expiresAt]),

  /** Turns the sign-up into an account. No row when the email got an account in the meantime. */
  complete: (id) =>
    systemPool.query(
      `WITH done AS (
         INSERT INTO users (name, email, password, role, email_verified, verified_at)
         SELECT name, email, password, 'student', TRUE, NOW() FROM signups WHERE signup_id = $1
         ON CONFLICT (email) DO NOTHING
         RETURNING id, name, email
       ), cleared AS (
         DELETE FROM signups WHERE email = (SELECT email FROM signups WHERE signup_id = $1)
       )
       SELECT * FROM done`,
      [id],
    ),

  cleanUp: () => systemPool.query("DELETE FROM signups WHERE created_at < NOW() - INTERVAL '2 days'"),
};

module.exports = SignupModel;
