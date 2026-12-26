"use strict";

const { Pool } = require("pg");
const { attachDatabasePool } = require("@vercel/functions");
const env = require("./env");
const migrations = require("./migrations");
const logger = require("../utils/logger");

// TLS is set below. sslmode in the URL would override it.
function getConnectionString() {
  try {
    const url = new URL(env.DATABASE_URL);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch (_) {
    return env.DATABASE_URL;
  }
}

const pool = new Pool({
  connectionString: getConnectionString(),
  ssl: { rejectUnauthorized: true },
  connectionTimeoutMillis: 10_000,
  query_timeout: 15_000,
  idleTimeoutMillis: 10_000,
  // Per instance. Vercel adds instances under load, and Neon's pooler shares the real connections.
  max: process.env.VERCEL ? 5 : 10,
});

pool.on("error", (err) => logger.warn("[DB] Idle connection dropped:", err.message));

// Closes idle connections before Vercel pauses the instance
if (process.env.VERCEL) attachDatabasePool(pool);

const isSchemaCurrent = async () => {
  const table = await pool.query("SELECT to_regclass('public.schema_version') IS NOT NULL AS found");
  if (!table.rows[0].found) return false;
  const current = await pool.query("SELECT version FROM schema_version");
  return (current.rows[0]?.version ?? 0) >= migrations.VERSION;
};

let started = null;

/** Connects and updates the schema once per instance. A failed connection is retried by the next caller. */
const initDB = () => {
  started ||= (async () => {
    if (await isSchemaCurrent()) return;
    try {
      await pool.query(migrations.SQL); // sent as one statement, so it applies fully or not at all
      logger.info("[DB] Schema updated", { version: migrations.VERSION });
    } catch (err) {
      // Keep serving: most pages still work, and /api/health reports the problem
      logger.error("[DB] Schema update failed:", err.message);
    }
  })().catch((err) => {
    started = null;
    throw err;
  });
  return started;
};

module.exports = { pool, initDB, isSchemaCurrent };
