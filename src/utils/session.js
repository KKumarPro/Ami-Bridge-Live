"use strict";

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../config/env");

const isProduction = env.NODE_ENV === "production";

// The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain.
const COOKIE_NAME = isProduction ? "__Host-ami_session" : "ami_session";
const MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "strict",
  path: "/",
};

/**
 * Ties a session to the current password hash, so changing or resetting the
 * password signs out every existing session without a sessions table.
 */
const passwordFingerprint = (passwordHash) =>
  crypto.createHmac("sha256", env.JWT_SECRET).update(String(passwordHash)).digest("hex").slice(0, 32);

const startSession = (res, userId, passwordHash) => {
  const token = jwt.sign({ pwf: passwordFingerprint(passwordHash) }, env.JWT_SECRET, {
    algorithm: "HS256",
    subject: String(userId),
    expiresIn: MAX_AGE_SECONDS,
  });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: MAX_AGE_SECONDS * 1000 });
};

const endSession = (res) => res.clearCookie(COOKIE_NAME, cookieOptions);

/** Returns { userId, pwf } for a valid session cookie, otherwise null. */
const readSession = (req) => {
  const pair = String(req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(COOKIE_NAME + "="));
  if (!pair) return null;
  try {
    const payload = jwt.verify(pair.slice(COOKIE_NAME.length + 1), env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    return { userId: Number(payload.sub), pwf: payload.pwf };
  } catch (_) {
    return null;
  }
};

module.exports = { startSession, endSession, readSession, passwordFingerprint };
