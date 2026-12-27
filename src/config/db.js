"use strict";

const { Pool } = require("pg");
const { attachDatabasePool } = require("@vercel/functions");
const env = require("./env");
const migrations = require("../migrations");
const { retry } = require("../utils/retry");
const logger = require("../utils/logger");

// TLS is set below. sslmode in the URL would override it.
function withoutSslMode(address) {
  try {
    const url = new URL(address);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch (_) {
    return address;
  }
}

const createPool = (address) => {
  const pool = new Pool({
    connectionString: withoutSslMode(address),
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
  return pool;
};

const primary = createPool(env.DATABASE_URL);

// Only failures to get a connection: then nothing was sent, so trying again can't do work twice
const isConnectionProblem = (err) =>
  ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "53300", "57P03"].includes(err.code) ||
  /timeout exceeded when trying to connect|connection timeout/i.test(err.message);
const connect = (from) => retry(() => from.connect(), { baseMs: 100, when: isConnectionProblem });

// Postgres itself answered, so the connection is still good
const isPostgresError = (err) => Boolean(err.severity);

/** Full access. For work that no user is behind, or that users have no rights to. */
const systemPool = {
  connect: () => connect(primary),
  async query(text, params) {
    const client = await connect(primary);
    let broken;
    try {
      return await client.query(text, params);
    } catch (err) {
      if (!isPostgresError(err)) broken = err;
      throw err;
    } finally {
      client.release(broken);
    }
  },
  get waitingCount() { return primary.waitingCount; },
  end: () => primary.end(),
};

let rowSecurityReady = false;

/** Runs one query as the signed-in user, so the database itself hides other people's rows. */
const queryAs = async ({ id, role }, text, params, from = primary) => {
  const client = await connect(from);
  let broken; // a connection in an unknown state is closed, not reused
  try {
    await client.query(
      `BEGIN; SET LOCAL ROLE app_user; SET LOCAL app.user_id = '${Number(id)}'; SET LOCAL app.user_role = '${role === "admin" ? "admin" : "user"}'`,
    );
    const result = await client.query(text, params);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    if (isPostgresError(err)) await client.query("ROLLBACK").catch((e) => (broken = e));
    else broken = err; // a timeout or a lost connection
    throw err;
  } finally {
    client.release(broken);
  }
};

/** The normal way to query. Requests from a signed-in user get the rules in migrations.js. */
const pool = {
  query(text, params) {
    const user = logger.requestContext.getStore()?.user;
    return user && rowSecurityReady ? queryAs(user, text, params) : systemPool.query(text, params);
  },

  /**
   * For heavy reads that may be a second behind, such as reports. Uses the read replica when
   * DATABASE_REPLICA_URL is set, and the main database when it isn't or when the replica fails.
   */
  async read(text, params) {
    const user = logger.requestContext.getStore()?.user;
    if (!replica || !user || !rowSecurityReady) return pool.query(text, params);
    try {
      return await queryAs(user, text, params, replica);
    } catch (err) {
      logger.warn("[DB] Read replica failed, using the main database:", err.message);
      return pool.query(text, params);
    }
  },
};
const replica = env.DATABASE_REPLICA_URL ? createPool(env.DATABASE_REPLICA_URL) : null;

const getSchemaVersion = async () => {
  const table = await systemPool.query("SELECT to_regclass('public.schema_version') IS NOT NULL AS found");
  if (!table.rows[0].found) return 0;
  return (await systemPool.query("SELECT version FROM schema_version")).rows[0]?.version ?? 0;
};

const isSchemaCurrent = async () => (await getSchemaVersion()) >= migrations.VERSION;

let started = null;

/** Connects and updates the schema once per instance. A failed connection is retried by the next caller. */
const initDB = () => {
  started ||= (async () => {
    const version = await getSchemaVersion();
    if (version >= migrations.VERSION) return (rowSecurityReady = true);
    try {
      await systemPool.query(migrations.sqlAfter(version)); // sent as one statement, so it applies fully or not at all
      rowSecurityReady = true;
      logger.info("[DB] Schema updated", { from: version, to: migrations.VERSION });
    } catch (err) {
      // Keep serving with the checks in the app alone. /api/health reports the problem
      logger.error("[DB] Schema update failed:", err.message);
    }
  })().catch((err) => {
    started = null;
    throw err;
  });
  return started;
};

module.exports = { pool, systemPool, initDB, isSchemaCurrent };
