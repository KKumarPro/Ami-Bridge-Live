"use strict";

const router = require("express").Router();
const ctrl   = require("../controllers/auth.controller");
const { validateRegister, validateLogin } = require("../validators/auth.validator");
const { requireFeature } = require("../services/feature.service");
const { readChallenge } = require("../utils/challenge");
const { rateLimit, byEmail, byIpAndEmail } = require("../middlewares/rateLimit.middleware");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// A whole campus can share one address, so the limits per address are generous and sign-ins
// count only when they fail. The limits per account are what stops guessing.
router.post("/register",
  rateLimit({ name: "register-ip", max: 300, windowMs: HOUR }),
  // Each sign-up sends a mail, so an address can't be flooded
  rateLimit({ name: "register-account", max: 5, windowMs: HOUR, keyBy: byEmail }),
  requireFeature("signup"), validateRegister, ctrl.register);

router.post("/login",
  rateLimit({ name: "login-ip", max: 300, windowMs: 15 * MINUTE, failuresOnly: true }),
  rateLimit({ name: "login-account", max: 10, windowMs: 15 * MINUTE, keyBy: byIpAndEmail }),
  validateLogin, ctrl.login);

// Few tries per account: a code has only six digits. The challenge proves the password was right.
router.post("/login/code",
  rateLimit({ name: "code-ip", max: 300, windowMs: 15 * MINUTE, failuresOnly: true }),
  rateLimit({ name: "code-account", max: 5, windowMs: 15 * MINUTE,
    keyBy: (req) => readChallenge(req.body?.challenge)?.userId ?? req.ip }),
  ctrl.loginWithCode);

router.post("/logout", ctrl.logout);

// Six-digit codes are guessable, so attempts are capped per account from any IP.
router.post("/verify-email",
  rateLimit({ name: "verify-account", max: 10, windowMs: 10 * MINUTE, keyBy: byEmail }),
  ctrl.verifySignupOtp);

router.post("/resend-verification",
  rateLimit({ name: "resend-ip", max: 300, windowMs: HOUR }),
  rateLimit({ name: "resend-account", max: 5, windowMs: HOUR, keyBy: byEmail }),
  ctrl.resendSignupOtp);

router.post("/forgot-password",
  rateLimit({ name: "forgot-ip", max: 60, windowMs: HOUR }),
  rateLimit({ name: "forgot-account", max: 5, windowMs: HOUR, keyBy: byEmail }),
  ctrl.forgotPassword);

router.post("/reset-password",
  rateLimit({ name: "reset-ip", max: 60, windowMs: HOUR }),
  ctrl.resetPassword);

module.exports = router;
