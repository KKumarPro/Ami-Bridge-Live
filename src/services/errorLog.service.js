"use strict";

const crypto = require("crypto");
const { systemPool } = require("../config/db");
const env = require("../config/env");
const { sendMail } = require("./email.service");
const logger = require("../utils/logger");

const MAIL_EVERY_MS = 15 * 60_000;

/** Removes emails and anything after "?" in an address, which can hold a password reset token. */
const clean = (text, max) =>
  logger.redact(String(text ?? "").replace(/\?[^\s:)"']*/g, "")).replace(/\0/g, "").slice(0, max);

const mail = async (subject, lines) => {
  if (!env.ALERT_EMAIL) return;
  await sendMail({ to: env.ALERT_EMAIL, subject: `Ami-Bridge: ${subject}`, text: lines.join("\n\n") });
};

const describe = (e) => `${e.place}: ${e.message.slice(0, 200)} (${e.count} time${e.count === 1 ? "" : "s"})`;

let lastFallbackMail = 0;

/**
 * Mails the errors nobody has been told about, at most one mail per 15 minutes.
 * Anyone can report a browser error, so those wait for the daily mail.
 */
const alertNew = async ({ includeBrowser = false } = {}) => {
  if (!env.ALERT_EMAIL) return;
  const found = await systemPool.query(
    `UPDATE error_log SET alerted_at = NOW()
     WHERE alerted_at IS NULL AND resolved_at IS NULL AND ($1 OR source = 'server')
       AND ($1 OR NOT EXISTS (SELECT 1 FROM error_log WHERE source = 'server' AND alerted_at > NOW() - INTERVAL '15 minutes'))
     RETURNING place, message, count`,
    [includeBrowser],
  );
  if (!found.rows.length) return;
  await mail(`${found.rows.length} new error(s)`, [...found.rows.slice(0, 20).map(describe), "Details: Admin dashboard > System"]);
};

/** Saves an error. The same error again only raises its counter. Never throws. */
const record = async ({ source = "server", place, message, stack, requestId }) => {
  const row = { place: clean(place, 200), message: clean(message, 500) || "Unknown error", stack: clean(stack, 4000) };
  // Ids and line numbers differ between two cases of the same error
  const same = [source, row.place, row.message.replace(/\d+/g, "#")].join("|");
  try {
    await systemPool.query(
      `INSERT INTO error_log (fingerprint, source, place, message, stack, request_id, release)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (fingerprint) DO UPDATE SET count = error_log.count + 1, last_seen = NOW(), stack = EXCLUDED.stack,
         request_id = EXCLUDED.request_id, release = EXCLUDED.release, resolved_at = NULL,
         alerted_at = CASE WHEN error_log.resolved_at IS NULL THEN error_log.alerted_at END`,
      [crypto.createHash("sha256").update(same).digest("hex"), source, row.place, row.message, row.stack,
        requestId || null, process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || null],
    );
    if (source === "server") await alertNew();
  } catch (err) {
    logger.warn("[ErrorLog] Not saved:", err.message);
    // The database itself may be down: that is when the owner most needs to know
    if (source !== "server" || Date.now() - lastFallbackMail < MAIL_EVERY_MS) return;
    lastFallbackMail = Date.now();
    await mail("the site has a problem", [describe({ ...row, count: 1 }), `The error could not be saved: ${clean(err.message, 200)}`])
      .catch((e) => logger.warn("[ErrorLog] Alert not sent:", e.message));
  }
};

const list = async () =>
  (await systemPool.query(
    `SELECT error_id, source, place, message, stack, request_id, release, count, first_seen, last_seen
     FROM error_log WHERE resolved_at IS NULL ORDER BY last_seen DESC LIMIT 50`,
  )).rows;

/** A resolved error comes back by itself if it happens again. */
const resolve = async (errorId) =>
  (await systemPool.query("UPDATE error_log SET resolved_at = NOW() WHERE error_id = $1 RETURNING error_id", [errorId])).rows.length > 0;

const cleanUp = () =>
  systemPool.query(
    `DELETE FROM error_log WHERE last_seen < NOW() - INTERVAL '90 days'
       OR error_id IN (SELECT error_id FROM error_log ORDER BY last_seen DESC OFFSET 1000)`,
  );

module.exports = { record, list, resolve, alertNew, cleanUp };
