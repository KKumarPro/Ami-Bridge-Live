"use strict";

const crypto = require("crypto");
const env = require("../config/env");
const logger = require("../utils/logger");
const { hashPassword, verifyPassword, needsRehash } = require("../utils/password");
const UserModel = require("../models/user.model");
const streakService = require("./streak.service");
const emailService = require("./email.service");
const session = require("./session.service");
const twoFactor = require("./twoFactor.service");
const { createChallenge, readChallenge, passwordFingerprint } = require("../utils/challenge");
const { runInBackground } = require("../utils/background");

// Codes and reset links may only be shown in the browser on a developer's
// machine. In production they must reach the account owner by email.
const canExposeSecrets = (emailResult) =>
  Boolean(emailResult.devMode) && env.NODE_ENV !== "production";

// Stored hashed so that read access to the database is not enough to use them.
const hashResetToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

const register = async (name, email, password, role) => {
  const existing = await UserModel.findByEmail(email);
  if (existing.rows.length > 0) {
    const err = new Error("This email already has an account. Sign in instead.");
    err.status = 400;
    err.field = "email";
    throw err;
  }

  const hashed = await hashPassword(password);
  const result = await UserModel.create(name, email, hashed, role);
  const user = result.rows[0];

  const otp = String(crypto.randomInt(100000, 999999));
  const hashedOtp = await hashPassword(otp);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await UserModel.setVerificationOtp(email, hashedOtp, expiresAt);

  const emailResult = await emailService.sendVerificationEmail({
    to: user.email,
    name: user.name,
    otp,
  });

  return {
    ...user,
    verificationRequired: true,
    emailSent: emailResult.sent,
    emailDevMode: emailResult.devMode || false,
  };
};

/** Returns the user's profile, or { challenge } when the account also needs a code. */
const login = async (email, password) => {
  const result = await UserModel.findByEmail(email);
  if (result.rows.length === 0) {
    const err = new Error("Invalid credentials");
    err.status = 400;
    throw err;
  }

  const user = result.rows[0];
  const isMatch = await verifyPassword(password, user.password);
  if (!isMatch) {
    const err = new Error("Invalid credentials");
    err.status = 400;
    throw err;
  }

  if (!user.email_verified) {
    const err = new Error("Please verify your email before signing in.");
    err.status = 403;
    err.code = "EMAIL_NOT_VERIFIED";
    throw err;
  }

  // Move accounts created with bcrypt to Argon2id
  let passwordHash = user.password;
  if (needsRehash(passwordHash)) {
    try {
      const upgraded = await hashPassword(password);
      await UserModel.updatePasswordHash(user.id, upgraded);
      passwordHash = upgraded;
    } catch (e) {
      logger.warn("Password hash upgrade failed:", e.message);
    }
  }

  if (await twoFactor.isEnabled(user.id)) return { challenge: createChallenge(user.id, passwordHash) };
  return completeLogin(user);
};

const completeLogin = async (user) => {
  try {
    await streakService.updateStreakOnLogin(user.id);
  } catch (e) {
    // Non-fatal - don't fail login if streak update fails
  }

  return {
    id:      user.id,
    name:    user.name,
    email:   user.email,
    role:    user.role,
    course:  user.course  || "",
    college: user.college || "",
    phone:   user.phone   || "",
    city:    user.city    || "",
  };
};

/** Second step: a code from the authenticator app, or a recovery code. */
const loginWithCode = async (challenge, code) => {
  const claim = readChallenge(challenge);
  const email = claim && (await UserModel.findById(claim.userId)).rows[0]?.email;
  const user = email && (await UserModel.findByEmail(email)).rows[0];
  if (!user || passwordFingerprint(user.password) !== claim.pwf) {
    throw Object.assign(new Error("This took too long. Please sign in again."), { status: 400, code: "START_AGAIN" });
  }
  if (!(await twoFactor.useCode(user.id, code))) {
    throw Object.assign(new Error("That code is not right, or it was already used. Try the newest one."), { status: 400, field: "code" });
  }
  return completeLogin(user);
};

const verifySignupOtp = async (email, otp) => {
  const result = await UserModel.findByVerificationEmail(email);
  if (result.rows.length === 0) {
    const err = new Error("No account found for that email.");
    err.status = 404;
    throw err;
  }

  const user = result.rows[0];
  if (user.email_verified) {
    return { id: user.id, name: user.name, email: user.email, verified: true };
  }

  if (!user.verification_otp || !user.verification_otp_expires) {
    const err = new Error("Verification code expired. Please resend a new one.");
    err.status = 400;
    throw err;
  }

  if (new Date(user.verification_otp_expires) < new Date()) {
    const err = new Error("Verification code expired. Please resend a new one.");
    err.status = 400;
    throw err;
  }

  const ok = await verifyPassword(String(otp).trim(), user.verification_otp);
  if (!ok) {
    const err = new Error("Invalid verification code.");
    err.status = 400;
    throw err;
  }

  const verified = await UserModel.verifyEmail(user.id);
  return {
    id: verified.rows[0].id,
    name: verified.rows[0].name,
    email: verified.rows[0].email,
    verified: true,
  };
};

const resendSignupOtp = async (email) => {
  const result = await UserModel.findByVerificationEmail(email);
  if (result.rows.length === 0) {
    const err = new Error("No account found for that email.");
    err.status = 404;
    throw err;
  }

  const user = result.rows[0];
  if (user.email_verified) {
    return { sent: false, alreadyVerified: true, verified: true };
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const hashedOtp = await hashPassword(otp);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await UserModel.setVerificationOtp(email, hashedOtp, expiresAt);

  const emailResult = await emailService.sendVerificationEmail({
    to: user.email,
    name: user.name,
    otp,
  });

  return {
    sent: true,
    emailSent: emailResult.sent,
    devMode: emailResult.devMode || false,
    otp: canExposeSecrets(emailResult) ? otp : undefined,
    expiresInMinutes: 10,
  };
};

const forgotPassword = async (email, options = {}) => {
  const result = await UserModel.findByEmail(email);
  if (result.rows.length === 0) {
    // Don't reveal whether the email exists — same response either way
    return { sent: true };
  }
  const user = result.rows[0];

  // Generate a secure random token, valid for 1 hour
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await UserModel.setResetToken(email, hashResetToken(token), expiresAt);

  const send = () =>
    emailService.sendResetEmail({ to: user.email, name: user.name, token, baseUrl: options.baseUrl });

  // Not awaited in production: the wait would reveal that the account exists.
  if (env.NODE_ENV === "production") {
    runInBackground("password reset email", async () => {
      const emailResult = await send();
      if (!emailResult.sent) logger.error("Password reset email was not sent. Check the SMTP settings.");
    });
    return { sent: true };
  }

  const emailResult = await send();
  return canExposeSecrets(emailResult)
    ? { sent: true, devMode: true, resetLink: emailResult.resetLink }
    : { sent: true };
};

const resetPassword = async (token, newPassword) => {
  if (!token) {
    const err = new Error("Reset token is required.");
    err.status = 400;
    throw err;
  }
  const invalid = () =>
    Object.assign(new Error("This reset link was already used or has expired. Please request a new one."), { status: 400 });
  const tokenHash = hashResetToken(token);
  if (!(await UserModel.findByResetToken(tokenHash)).rows.length) throw invalid();

  // The update looks for the token again, so of two requests at once only one succeeds
  const user = (await UserModel.resetPassword(tokenHash, await hashPassword(newPassword))).rows[0];
  if (!user) throw invalid();
  await session.endAll(user.id);

  return { id: user.id, name: user.name, email: user.email };
};

module.exports = {
  register,
  login,
  loginWithCode,
  verifySignupOtp,
  resendSignupOtp,
  forgotPassword,
  resetPassword,
};
