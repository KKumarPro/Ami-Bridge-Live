"use strict";

const crypto = require("crypto");
const env = require("../config/env");
const { systemPool } = require("../config/db");
const logger = require("../utils/logger");

/**
 * A session cookie is "<session id>.<secret>". The secret is replaced every 15 minutes, so a
 * stolen cookie soon stops working. When an old secret is used after the browser has already
 * used the new one, two parties hold the cookie: the session is ended for both.
 */
const ROTATE_AFTER = "INTERVAL '15 minutes'";
const GRACE = "INTERVAL '1 minute'"; // for requests that were already on their way
const IDLE = "INTERVAL '7 days'";
const LONGEST = "INTERVAL '30 days'";

const isProduction = env.NODE_ENV === "production";
// The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain.
const COOKIE_NAME = isProduction ? "__Host-ami_session" : "ami_session";
const cookieOptions = { httpOnly: true, secure: isProduction, sameSite: "strict", path: "/" };

const hash = (secret) => crypto.createHash("sha256").update(secret).digest("hex");
const same = (a, b) => Boolean(a && b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const sendCookie = (res, id, secret) =>
  res.cookie(COOKIE_NAME, `${id}.${secret}`, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
const clearCookie = (res) => res.clearCookie(COOKIE_NAME, cookieOptions);

const readCookie = (req) => {
  const pair = String(req.headers.cookie || "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(COOKIE_NAME + "="));
  const match = /^([0-9a-f-]{36})\.([\w-]{43})$/.exec(pair?.slice(COOKIE_NAME.length + 1) || "");
  return match && { id: match[1], secret: match[2] };
};

const start = async (res, userId) => {
  const id = crypto.randomUUID();
  const secret = crypto.randomBytes(32).toString("base64url");
  await systemPool.query(
    `INSERT INTO sessions (session_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, NOW() + ${IDLE})`,
    [id, userId, hash(secret)],
  );
  sendCookie(res, id, secret);
};

const rotate = async (res, session, usedHash) => {
  const secret = crypto.randomBytes(32).toString("base64url");
  const saved = await systemPool.query(
    `UPDATE sessions SET token_hash = $2, previous_hash = $3, confirmed = FALSE, rotated_at = NOW(), expires_at = NOW() + ${IDLE}
     WHERE session_id = $1 AND token_hash = $4 RETURNING session_id`,
    [session.session_id, hash(secret), usedHash, session.token_hash],
  );
  // Otherwise another request of this browser was first, and that one brings the new cookie
  if (saved.rows.length) sendCookie(res, session.session_id, secret);
};

/** The signed-in user { id, name, role }, or null. */
const getUser = async (req, res) => {
  const cookie = readCookie(req);
  if (!cookie) return null;
  const session = (await systemPool.query(
    `SELECT s.session_id, s.token_hash, s.previous_hash, s.confirmed, u.id, u.name, u.role,
            s.rotated_at < NOW() - ${ROTATE_AFTER} AS old, s.rotated_at > NOW() - ${GRACE} AS fresh
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.session_id = $1 AND s.expires_at > NOW() AND s.created_at > NOW() - ${LONGEST}`,
    [cookie.id],
  )).rows[0];
  if (!session) {
    clearCookie(res);
    return null;
  }

  const used = hash(cookie.secret);
  if (same(used, session.token_hash)) {
    if (session.old) await rotate(res, session, used);
    else if (!session.confirmed) {
      await systemPool.query("UPDATE sessions SET confirmed = TRUE WHERE session_id = $1 AND token_hash = $2", [cookie.id, used]);
    }
  } else if (same(used, session.previous_hash) && (session.fresh || !session.confirmed)) {
    // The answer with the new cookie never reached the browser: send another
    if (!session.fresh) await rotate(res, session, used);
  } else {
    logger.warn("[Session] An old cookie was used again. Session ended.", { userId: Number(session.id) });
    await end(req, res);
    return null;
  }
  return { id: Number(session.id), name: session.name, role: session.role };
};

const end = async (req, res) => {
  const cookie = readCookie(req);
  clearCookie(res);
  if (cookie) await systemPool.query("DELETE FROM sessions WHERE session_id = $1", [cookie.id]);
};

/** Signs a user out everywhere, or everywhere except in this browser. */
const endAll = (userId, exceptReq) =>
  systemPool.query("DELETE FROM sessions WHERE user_id = $1 AND session_id IS DISTINCT FROM $2::uuid",
    [userId, (exceptReq && readCookie(exceptReq)?.id) || null]);

const cleanUp = () =>
  systemPool.query(`DELETE FROM sessions WHERE expires_at < NOW() OR created_at < NOW() - ${LONGEST}`);

module.exports = { start, getUser, end, endAll, cleanUp };
