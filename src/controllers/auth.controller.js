"use strict";

const authService = require("../services/auth.service");
const { requireFields } = require("../utils/validator");
const R = require("../utils/response");
const { startSession, endSession } = require("../utils/session");

// Password reset links are built from this, so it must not come from the Origin
// header: a caller could point another user's link at their own site.
const getRequestBaseUrl = (req) => {
  if (process.env.APP_URL) return process.env.APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return `${req.protocol}://${req.get("host")}`;
};

const createAccount = (allowedRoles) => async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["name", "email", "password", "role"]);
    if (err) return R.badRequest(res, err);
    if (!allowedRoles.includes(req.body.role)) {
      return R.forbidden(res, "Admin accounts can only be created by an existing admin.");
    }
    const user = await authService.register(
      req.body.name,
      req.body.email,
      req.body.password,
      req.body.role,
      { baseUrl: getRequestBaseUrl(req) },
    );
    return R.created(res, user);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const register = createAccount(["student", "mentor"]);
const createUserAsAdmin = createAccount(["student", "mentor", "admin"]);

const logout = (_req, res) => {
  endSession(res);
  return R.ok(res, { success: true });
};

const login = async (req, res, next) => {
  try {
    const err = requireFields(req.body, ["email", "password"]);
    if (err) return R.badRequest(res, err);
    const { profile: user, passwordHash } = await authService.login(req.body.email, req.body.password);
    startSession(res, user.id, passwordHash);

    // Get streak info
    const streakService = require("../services/streak.service");
    try {
      const streak = await streakService.getStreakInfo(user.id);
      user.streak = streak;
    } catch (e) {
      // Non-fatal
    }

    return R.ok(res, user);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  }
};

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
    const result = await authService.verifySignupOtp(req.body.email, req.body.otp);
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
    const result = await authService.resendSignupOtp(req.body.email);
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
    if (typeof req.body.password !== "string" || req.body.password.length < 6) {
      return R.badRequest(res, "Password must be at least 6 characters");
    }
    const result = await authService.resetPassword(req.body.token, req.body.password);
    return R.ok(res, result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

module.exports = {
  register,
  createUserAsAdmin,
  logout,
  login,
  verifySignupOtp,
  resendSignupOtp,
  forgotPassword,
  resetPassword,
};
