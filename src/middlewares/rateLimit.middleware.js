"use strict";

const { systemPool: pool } = require("../config/db");
const logger = require("../utils/logger");

// Used only when the database counter is unavailable.
const memoryHits = new Map();

const countInMemory = (key, windowMs) => {
  const now = Date.now();
  if (memoryHits.size > 10_000) memoryHits.clear();
  const entry = memoryHits.get(key);
  if (!entry || entry.resetAt <= now) {
    memoryHits.set(key, { count: 1, resetAt: now + windowMs });
    return { count: 1, retryAfter: Math.ceil(windowMs / 1000) };
  }
  entry.count += 1;
  return { count: entry.count, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
};

// Counters live in Postgres because each serverless instance has its own memory.
const countInDatabase = async (key, windowMs) => {
  const result = await pool.query(
    `INSERT INTO rate_limits (key, count, reset_at)
     VALUES ($1, 1, NOW() + $2::int * INTERVAL '1 millisecond')
     ON CONFLICT (key) DO UPDATE SET
       count    = CASE WHEN rate_limits.reset_at <= NOW() THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= NOW() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
     RETURNING count, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW())))::int AS retry_after`,
    [key, windowMs],
  );
  if (Math.random() < 0.01) {
    pool.query("DELETE FROM rate_limits WHERE reset_at <= NOW()").catch(() => {});
  }
  return { count: result.rows[0].count, retryAfter: result.rows[0].retry_after };
};

const byIp = (req) => req.ip;
const byUser = (req) => `user:${req.user.id}`;
const byEmail = (req) => String(req.body?.email || "").trim().toLowerCase().slice(0, 255);
const byIpAndEmail = (req) => `${req.ip}|${byEmail(req)}`;

/**
 * @param {object} options
 * @param {string} options.name       - separates this counter from other limits
 * @param {number} options.max        - requests allowed per window
 * @param {number} options.windowMs   - window length in milliseconds
 * @param {(req) => string} options.keyBy - who is being counted
 * @param {boolean} options.failuresOnly - forget requests that turn out fine, such as a right password
 */
const rateLimit = ({ name, max, windowMs, keyBy = byIp, failuresOnly = false }) => async (req, res, next) => {
  const key = `${name}:${keyBy(req)}`;
  let hit;
  try {
    hit = await countInDatabase(key, windowMs);
  } catch (err) {
    logger.warn("[RateLimit] Falling back to memory:", err.message);
    hit = countInMemory(key, windowMs);
  }

  if (hit.count > max) {
    res.set("Retry-After", String(Math.max(1, hit.retryAfter)));
    return res.status(429).json({ error: "Too many requests. Please wait and try again." });
  }
  if (failuresOnly) {
    res.once("finish", () => {
      if (res.statusCode >= 400) return;
      pool.query("UPDATE rate_limits SET count = count - 1 WHERE key = $1 AND count > 0", [key])
        .catch((err) => logger.warn("[RateLimit] Not corrected:", err.message));
    });
  }
  next();
};

module.exports = { rateLimit, byIp, byUser, byEmail, byIpAndEmail };
