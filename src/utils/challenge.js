"use strict";

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../config/env");

// Proof that the password was right, while the second sign-in step is still to come.
const AUDIENCE = "two-factor";

/** Ties a challenge to the password it was made for. */
const passwordFingerprint = (passwordHash) =>
  crypto.createHmac("sha256", env.JWT_SECRET).update(String(passwordHash)).digest("hex").slice(0, 32);

const createChallenge = (userId, passwordHash) =>
  jwt.sign({ pwf: passwordFingerprint(passwordHash) }, env.JWT_SECRET, {
    algorithm: "HS256", subject: String(userId), audience: AUDIENCE, expiresIn: 10 * 60,
  });

/** Returns { userId, pwf }, or null when it is wrong or older than 10 minutes. */
const readChallenge = (challenge) => {
  try {
    const payload = jwt.verify(String(challenge), env.JWT_SECRET, { algorithms: ["HS256"], audience: AUDIENCE });
    return { userId: Number(payload.sub), pwf: payload.pwf };
  } catch (_) {
    return null;
  }
};

module.exports = { createChallenge, readChallenge, passwordFingerprint };
