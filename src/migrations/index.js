"use strict";

// Every change to the database is a numbered file here, and schema_history records when each
// one was applied. To change the schema, add the next file and list it below. Never edit one
// that is already live.
//   - Safe to run twice: use IF NOT EXISTS, OR REPLACE, ON CONFLICT.
//   - Only add things. The previous deployment keeps using this database after a rollback.
//   - A new table with personal data needs a GRANT to app_user and a policy (see 004).
const MIGRATIONS = [
  { version: 4, name: "baseline", sql: require("./004-baseline") },
  { version: 5, name: "sessions and file storage", sql: require("./005-sessions-and-files") },
  { version: 6, name: "unconfirmed sign-ups", sql: require("./006-signups") },
];

const VERSION = MIGRATIONS.at(-1).version;

const RECORDS = `
  CREATE TABLE IF NOT EXISTS schema_version (id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1), version INT NOT NULL);
  CREATE TABLE IF NOT EXISTS schema_history (
    version INT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;

/** The SQL for every migration after the given version. Send it as one query: then all of it applies, or none. */
const sqlAfter = (version) => `
  -- Two instances starting together take turns
  SELECT pg_advisory_xact_lock(72651001);
  ${RECORDS}
  ${MIGRATIONS.filter((m) => m.version > version).map((m) => `${m.sql}
  INSERT INTO schema_history (version, name) VALUES (${m.version}, '${m.name}') ON CONFLICT (version) DO NOTHING;
  INSERT INTO schema_version (id, version) VALUES (1, ${m.version})
    ON CONFLICT (id) DO UPDATE SET version = GREATEST(schema_version.version, EXCLUDED.version);`).join("\n")}`;

module.exports = { VERSION, sqlAfter, SQL: sqlAfter(0) };
