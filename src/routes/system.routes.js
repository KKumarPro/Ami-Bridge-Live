"use strict";

const crypto = require("crypto");
const router = require("express").Router();
const env = require("../config/env");
const { isSchemaCurrent } = require("../config/db");
const analysis = require("../services/analysis.service");
const { requireAuth, requireRole, parseId } = require("../middlewares/auth.middleware");
const { rateLimit } = require("../middlewares/rateLimit.middleware");
const errorLog = require("../services/errorLog.service");
const features = require("../services/feature.service");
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

const adminOnly = [requireAuth, requireRole("admin")];

// What each page needs to know before anyone signs in
router.get("/site", async (_req, res) => {
  res.set("Cache-Control", "public, max-age=0, s-maxage=10");
  return R.ok(res, { features: await features.getStates(), staging: env.IS_STAGING });
});

// Errors from the visitors' browsers, sent by api-client.js
router.post("/errors", rateLimit({ name: "browser-errors", max: 30, windowMs: 10 * 60_000 }), async (req, res) => {
  const { message, page, stack } = req.body || {};
  if (typeof message !== "string" || !message) return R.badRequest(res, "message is required");
  await errorLog.record({ source: "browser", place: String(page || "").split(/[?#]/)[0], message, stack });
  return res.status(204).end();
});

router.get("/admin/errors", adminOnly, async (_req, res) => R.ok(res, await errorLog.list()));

router.delete("/admin/errors/:id", adminOnly, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id || !(await errorLog.resolve(id))) return R.notFound(res, "Error not found");
  return R.ok(res, { resolved: true });
});

// Work that failed every time it was tried. Nothing is lost: it can be started again.
router.get("/admin/failed-jobs", adminOnly, async (_req, res) => R.ok(res, await analysis.listFailed()));

router.post("/admin/failed-jobs/:id/retry", adminOnly, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id || !(await analysis.request(id, null))) return R.notFound(res, "Resume not found");
  return R.ok(res, { status: "queued" }, 202);
});

router.get("/admin/features", adminOnly, async (_req, res) => R.ok(res, await features.list()));

router.put("/admin/features/:key", adminOnly, async (req, res) => {
  if (typeof req.body?.enabled !== "boolean") return R.badRequest(res, "enabled must be true or false");
  if (!(await features.set(req.params.key, req.body.enabled, req.user.id))) return R.notFound(res, "Unknown feature");
  return R.ok(res, await features.list());
});

router.get("/admin/latency", adminOnly, async (_req, res) => {
  return R.ok(res, await latency.getReport(24));
});

module.exports = router;
