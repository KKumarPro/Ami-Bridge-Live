"use strict";

const crypto = require("crypto");
const QRCode = require("qrcode");
const env = require("../config/env");
// The secrets are out of reach for signed-in users' queries, so this uses full access
const { systemPool } = require("../config/db");
const UserModel = require("../models/user.model");
const { verifyPassword } = require("../utils/password");
const { toBase32, findStep } = require("../utils/totp");
const logger = require("../utils/logger");

const fail = (message, field, status = 400) => Object.assign(new Error(message), { status, field });

// ── Storage ──────────────────────────────────────────────────────────────────
const key = Buffer.from(crypto.hkdfSync("sha256", env.JWT_SECRET, "", "ami-bridge two-factor", 32));

const encrypt = (bytes) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
};

const decrypt = (text) => {
  const all = Buffer.from(text, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, all.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]);
};

const hashRecovery = (code) => crypto.createHash("sha256").update(code).digest("hex");

const find = async (userId) =>
  (await systemPool.query("SELECT secret, enabled_at FROM two_factor WHERE user_id = $1", [userId])).rows[0];

const isEnabled = async (userId) => Boolean((await find(userId))?.enabled_at);

// ── Codes ────────────────────────────────────────────────────────────────────
/** Accepts a code from the app or a recovery code. Each one works once. */
const useCode = async (userId, input) => {
  const code = String(input ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{6}$/.test(code)) {
    let step = null;
    try {
      step = findStep(decrypt((await find(userId)).secret), code);
    } catch (err) {
      // JWT_SECRET was changed. Recovery codes still work.
      logger.error("[2FA] Secret can't be read:", err.message, { userId });
    }
    if (step === null) return false;
    const used = await systemPool.query(
      "UPDATE two_factor SET last_step = $2 WHERE user_id = $1 AND last_step < $2 RETURNING user_id", [userId, step]);
    return used.rows.length > 0;
  }
  if (!/^[A-Z2-7]{10}$/.test(code)) return false;
  const used = await systemPool.query(
    `UPDATE two_factor SET recovery_codes = array_remove(recovery_codes, $2)
     WHERE user_id = $1 AND $2 = ANY(recovery_codes) RETURNING user_id`, [userId, hashRecovery(code)]);
  return used.rows.length > 0;
};

const checkPassword = async (userId, password) => {
  const user = (await UserModel.findPassword(userId)).rows[0];
  if (!(await verifyPassword(String(password ?? ""), user.password))) throw fail("That password is not right.", "password");
};

// ── Settings ─────────────────────────────────────────────────────────────────
const getStatus = async (userId) => {
  const row = (await systemPool.query(
    "SELECT enabled_at, CARDINALITY(recovery_codes) AS recovery_codes_left FROM two_factor WHERE user_id = $1", [userId])).rows[0];
  return row?.enabled_at ? { enabled: true, recovery_codes_left: row.recovery_codes_left } : { enabled: false };
};

/** Makes a new secret. It does nothing until a first code proves the app has it. */
const setUp = async (userId, password) => {
  await checkPassword(userId, password);
  const { email } = (await UserModel.findById(userId)).rows[0];
  const secret = crypto.randomBytes(20);
  const saved = await systemPool.query(
    `INSERT INTO two_factor (user_id, secret) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET secret = $2, last_step = 0 WHERE two_factor.enabled_at IS NULL
     RETURNING user_id`, [userId, encrypt(secret)]);
  if (!saved.rows.length) throw fail("Two-step sign-in is already on.");
  const text = toBase32(secret);
  const uri = `otpauth://totp/${encodeURIComponent(`Ami-Bridge:${email}`)}?secret=${text}&issuer=Ami-Bridge`;
  return { secret: text, qr: await QRCode.toDataURL(uri, { margin: 2, width: 220 }) };
};

/** Turns it on and returns the recovery codes, which are shown only this once. */
const enable = async (userId, code) => {
  if (await isEnabled(userId)) throw fail("Two-step sign-in is already on.");
  if (!(await find(userId)) || !/^[\d\s]+$/.test(String(code)) || !(await useCode(userId, code)))
    throw fail("That code is not right. Use the newest one in your app.", "code");
  const codes = Array.from({ length: 10 }, () => toBase32(crypto.randomBytes(7)).slice(0, 10));
  await systemPool.query("UPDATE two_factor SET enabled_at = NOW(), recovery_codes = $2 WHERE user_id = $1",
    [userId, codes.map(hashRecovery)]);
  return { recovery_codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`) };
};

const remove = async (userId) =>
  (await systemPool.query("DELETE FROM two_factor WHERE user_id = $1 AND enabled_at IS NOT NULL RETURNING user_id", [userId])).rows.length > 0;

const disable = async (userId, password, code) => {
  await checkPassword(userId, password);
  if (!(await useCode(userId, code))) throw fail("That code is not right, or it was already used.", "code");
  await remove(userId);
};

module.exports = { isEnabled, useCode, getStatus, setUp, enable, disable, remove };
