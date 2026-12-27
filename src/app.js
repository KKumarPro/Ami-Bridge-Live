"use strict";

const express = require("express");
const cors = require("cors");

// Routes
const authRoutes = require("./routes/auth.routes");
const resumeRoutes = require("./routes/resume.routes");
const companyRoutes = require("./routes/company.routes");
const interviewRoutes = require("./routes/interview.routes");
const internshipRoutes = require("./routes/internship.routes");
const streakRoutes = require("./routes/streak.routes");
const badgeRoutes = require("./routes/badge.routes");
const twoFactorRoutes = require("./routes/twoFactor.routes");
const systemRoutes = require("./routes/system.routes");

// Middlewares
const { csrfProtection } = require("./middlewares/csrf.middleware");
const { securityHeaders } = require("./middlewares/securityHeaders.middleware");
const { pages, files } = require("./middlewares/pages.middleware");
const { shedLoad } = require("./middlewares/overload.middleware");
const { requestLog } = require("./middlewares/request.middleware");
const errorMiddleware = require("./middlewares/error.middleware");
const logger = require("./utils/logger");

const env = require("./config/env");
const { initDB } = require("./config/db");

const app = express();
app.disable("x-powered-by");

// Vercel's proxy sets X-Forwarded-For. Elsewhere it could be forged, which
// would let callers dodge the per-IP rate limits.
if (process.env.VERCEL) app.set("trust proxy", 1);

// The site and API share an origin, so other sites get no access. Local dev
// also allows pages served from another port, such as Live Server.
const isAllowedOrigin = (origin) =>
  env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || "");

// ── Core middleware ────────────────────────────────────────────────────────────
app.use(securityHeaders);
app.use(cors({ origin: (origin, cb) => cb(null, isAllowedOrigin(origin)), credentials: true }));
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

// Sam@X.com and sam@x.com are the same account
app.use((req, _res, next) => {
  if (typeof req.body?.email === "string") req.body.email = req.body.email.trim().toLowerCase();
  next();
});

// ── Pages, scripts and styles ─────────────────────────────────────────────────
app.use(pages, files);

app.use("/api", shedLoad);
app.use("/api", requestLog);
app.use("/api", csrfProtection);
app.use("/api", async (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    await initDB();
  } catch (err) {
    logger.error("[DB] Not available:", err.message); // routes answer with their own error
  }
  next();
});

// ── API Routes ────────────────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api", resumeRoutes);
app.use("/api", companyRoutes);
app.use("/api", interviewRoutes);
app.use("/api", internshipRoutes);
app.use("/api", streakRoutes);
app.use("/api", badgeRoutes);
app.use("/api", twoFactorRoutes);
app.use("/api", systemRoutes);

// ── Global error handler (must be last) ──────────────────────────────────────
app.use(errorMiddleware);

module.exports = app;
