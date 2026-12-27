"use strict";

const env = require("../config/env");
const authService = require("../services/auth.service");
const streakService = require("../services/streak.service");
const { requireFields } = require("../utils/validator");
const R = require("../utils/response");
const session = require("../services/session.service");

// Password reset links are built from this, so it must not come from the Origin
// header: a caller could point another user's link at their own site.
const getRequestBaseUrl = (req) => {
  if (env.IS_STAGING) return `https://${process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL}`;
  if (process.env.APP_URL) return process.env.APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return `${req.protocol}://${req.get("host")}`;
};

// The errors carry the form field that is wrong; the error handler sends it on
const register = async (req, res) => {
  if (req.body.role !== "student") return R.forbidden(res, "Mentor and admin accounts can only be created by an admin.");
  return R.created(res, await authService.signUp(req.body.name, req.body.email, req.body.password));
};

const createUserAsAdmin = async (req, res) =>
  R.created(res, await authService.register(req.body.name, req.body.email, req.body.password, req.body.role));

const logout = async (req, res) => {
  await session.end(req, res);
  return R.ok(res, { success: true });
};

const signIn = async (res, profile) => {
  await session.start(res, profile.id);
  // The streak is an extra: signing in must work without it
  const streak = await streakService.getStreakInfo(profile.id).catch(() => undefined);
  return R.ok(res, { ...profile, streak });
};

const login = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["email", "password"]);
    if (err) return R.badRequest(res, err);
    const result = await authService.login(req.body.email, req.body.password);
    if (result.challenge) return R.ok(res, { twoFactor: true, challenge: result.challenge });
    return await signIn(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code, signup: err.signup });
    next(err);
  }
};

const loginWithCode = async (req, res) =>
  signIn(res, await authService.loginWithCode(req.body?.challenge, req.body?.code));

const forgotPassword = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["email"]);
    if (err) return R.badRequest(res, err);
    const result = await authService.forgotPassword(req.body.email, {
      baseUrl: getRequestBaseUrl(req),
    });
    return R.ok(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const verifySignupOtp = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["email", "otp"]);
    if (err) return R.badRequest(res, err);
    const result = await authService.verifySignupOtp(req.body.email, req.body.otp, req.body.signup);
    return R.ok(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  }
};

const resendSignupOtp = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["email"]);
    if (err) return R.badRequest(res, err);
    const result = await authService.resendSignupOtp(req.body.email, req.body.signup);
    return R.ok(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["token", "password"]);
    if (err) return R.badRequest(res, err);
    const result = await authService.resetPassword(req.body.token, req.body.password);
    return R.ok(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, field: err.field });
    next(err);
  }
};

module.exports = {
  register,
  createUserAsAdmin,
  logout,
  login,
  loginWithCode,
  verifySignupOtp,
  resendSignupOtp,
  forgotPassword,
  resetPassword,
};
