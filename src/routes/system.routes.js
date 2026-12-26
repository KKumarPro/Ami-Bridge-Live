"use strict";

const crypto = require("crypto");
const router = require("express").Router();
const env = require("../config/env");
const { isSchemaCurrent } = require("../config/db");
const { requireAuth, requireRole } = require("../middlewares/auth.middleware");
const latency = require("../services/latency.service");
const { runDailyJob } = require("../jobs/daily.job");
const logger = require("../utils/logger");
const R = require("../utils/response");

// 503 when the database is unreachable or its schema is behind. The post-deploy
// check reads this to decide whether to roll back.
router.get("/health", async (_req, res) => {
  let database = "ok";
  try {
    if (!(await isSchemaCurrent())) database = "schema out of date";
  } catch (err) {
    logger.error("[Health] Database check failed:", err.message);
    database = "unreachable";
  }
  const healthy = database === "ok";
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "error",
    database,
    commit: process.env.VERCEL_GIT_COMMIT_SHA,
    ts: new Date().toISOString(),
  });
});

const digest = (text) => crypto.createHash("sha256").update(text).digest();

// Vercel calls this once a day (see vercel.json) and sends CRON_SECRET
router.get("/cron/daily", async (req, res) => {
  const given = digest(req.get("authorization") || "");
  if (!env.CRON_SECRET || !crypto.timingSafeEqual(given, digest(`Bearer ${env.CRON_SECRET}`))) {
    return R.unauthorized(res);
  }
  const result = await runDailyJob();
  return R.ok(res, result, result.ok ? 200 : 500);
});

router.get("/admin/latency", requireAuth, requireRole("admin"), async (_req, res) => {
  return R.ok(res, await latency.getReport(24));
});

module.exports = router;
