"use strict";

const express = require("express");
const cors = require("cors");
const path = require("path");

// Routes
const authRoutes = require("./routes/auth.routes");
const resumeRoutes = require("./routes/resume.routes");
const companyRoutes = require("./routes/company.routes");
const interviewRoutes = require("./routes/interview.routes");
const internshipRoutes = require("./routes/internship.routes");
const streakRoutes = require("./routes/streak.routes");
const badgeRoutes = require("./routes/badge.routes");
const systemRoutes = require("./routes/system.routes");

// Middlewares
const { csrfProtection } = require("./middlewares/csrf.middleware");
const { requestLog } = require("./middlewares/request.middleware");
const errorMiddleware = require("./middlewares/error.middleware");
const logger = require("./utils/logger");

const env = require("./config/env");
const { initDB } = require("./config/db");

const app = express();

// Vercel's proxy sets X-Forwarded-For. Elsewhere it could be forged, which
// would let callers dodge the per-IP rate limits.
if (process.env.VERCEL) app.set("trust proxy", 1);

// The site and API share an origin, so other sites get no access. Local dev
// also allows pages served from another port, such as Live Server.
const isAllowedOrigin = (origin) =>
  env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || "");

// ── Core middleware ────────────────────────────────────────────────────────────
app.use(cors({ origin: (origin, cb) => cb(null, isAllowedOrigin(origin)), credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Sam@X.com and sam@x.com are the same account
app.use((req, _res, next) => {
  if (typeof req.body?.email === "string") req.body.email = req.body.email.trim().toLowerCase();
  next();
});

// ── Static files (frontend) ───────────────────────────────────────────────────
// Vercel's CDN keeps these until the next deployment. Browsers check back each
// time, so an update shows at once. Vercel gives every file the same date, so the
// usual size-and-date ETag misses an edit that keeps the size: use the commit.
app.use(express.static(path.join(__dirname, "..", "public"), {
  lastModified: false,
  setHeaders: (res, _file, stat) => {
    res.set("Cache-Control", "public, max-age=0, s-maxage=86400, must-revalidate");
    const commit = process.env.VERCEL_GIT_COMMIT_SHA;
    if (commit) res.set("ETag", `W/"${commit.slice(0, 12)}-${stat.size.toString(16)}"`);
  },
}));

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
app.use("/api", systemRoutes);

// ── Global error handler (must be last) ──────────────────────────────────────
app.use(errorMiddleware);

module.exports = app;
