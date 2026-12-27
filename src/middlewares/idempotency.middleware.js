"use strict";

const { systemPool: pool } = require("../config/db");
const logger = require("../utils/logger");

/**
 * Makes repeating a request safe. The browser sends the same Idempotency-Key for
 * a double click or a retry; the first request does the work and later ones get
 * its saved answer. Use after requireAuth.
 */
const idempotent = async (req, res, next) => {
  const header = req.get("Idempotency-Key");
  if (!header || !/^[\w-]{8,100}$/.test(header)) return next();
  const key = `${req.user.id}:${req.method}:${req.baseUrl}${req.path}:${header}`.slice(0, 300);

  let claimed;
  try {
    // A claim with no answer after a minute belongs to a crashed request
    claimed = await pool.query(
      `INSERT INTO idempotency_keys (key) VALUES ($1)
       ON CONFLICT (key) DO UPDATE SET created_at = NOW()
         WHERE idempotency_keys.status IS NULL
           AND idempotency_keys.created_at < NOW() - INTERVAL '1 minute'
       RETURNING key`,
      [key],
    );
  } catch (err) {
    logger.warn("[Idempotency] Skipped:", err.message);
    return next();
  }

  if (!claimed.rows.length) {
    const saved = await pool.query("SELECT status, response FROM idempotency_keys WHERE key = $1", [key]);
    const row = saved.rows[0];
    if (row?.status) return res.status(row.status).set("Idempotent-Replay", "true").json(row.response);
    return res.status(409).json({ error: "This request is already being processed." });
  }

  // Save before sending: the instance may be paused as soon as the response is out
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    const save = res.statusCode < 400
      ? pool.query("UPDATE idempotency_keys SET status = $2, response = $3 WHERE key = $1", [key, res.statusCode, JSON.stringify(body)])
      : pool.query("DELETE FROM idempotency_keys WHERE key = $1", [key]); // let failures be retried
    save
      .catch((err) => logger.warn("[Idempotency] Save failed:", err.message))
      .finally(() => sendJson(body));
    return res;
  };
  next();
};

module.exports = { idempotent };
