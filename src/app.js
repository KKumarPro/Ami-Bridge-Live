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

// Middlewares
const { csrfProtection } = require("./middlewares/csrf.middleware");
const errorMiddleware = require("./middlewares/error.middleware");

const env = require("./config/env");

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

// ── Static files (frontend) ───────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, "..", "public")));

app.use("/api", csrfProtection);
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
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

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", (_req, res) =>
  res.json({ status: "ok", ts: new Date().toISOString() }),
);

// ── Global error handler (must be last) ──────────────────────────────────────
app.use(errorMiddleware);

module.exports = app;
