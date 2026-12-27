"use strict";

const { systemPool: pool } = require("../config/db");
const env = require("../config/env");
const analysis = require("../services/analysis.service");
const errorLog = require("../services/errorLog.service");
const latency = require("../services/latency.service");
const SignupModel = require("../models/signup.model");
const session = require("../services/session.service");
const { sendMail } = require("../services/email.service");
const logger = require("../utils/logger");

const cleanUp = async () => {
  await pool.query("DELETE FROM rate_limits WHERE reset_at <= NOW()");
  await pool.query("DELETE FROM idempotency_keys WHERE created_at < NOW() - INTERVAL '1 day'");
  await pool.query("DELETE FROM quiz_sessions WHERE expires_at < NOW() - INTERVAL '7 days'");
  await pool.query("DELETE FROM latency_buckets WHERE hour < NOW() - INTERVAL '30 days'");
  await errorLog.cleanUp();
  await session.cleanUp();
  await SignupModel.cleanUp();
};

const alertOnSlowEndpoints = async () => {
  const slow = (await latency.getReport(24)).filter((row) => row.slow);
  if (!slow.length) return;
  for (const row of slow) logger.error("[Latency] Slow endpoint", { alert: "slow_endpoint", ...row });
  if (env.ALERT_EMAIL) {
    const lines = slow.map((r) => `${r.route}: 95% of ${r.requests} requests finished within ${r.p95_ms} ms`);
    await sendMail({
      to: env.ALERT_EMAIL,
      subject: `Ami-Bridge: ${slow.length} slow endpoint(s)`,
      text: `Over the last 24 hours:\n\n${lines.join("\n")}`,
    });
  }
};

/** Every step may run twice or late without harm: Vercel cron timing is best effort. */
const runDailyJob = async () => {
  const steps = { cleanUp, alertOnSlowEndpoints, alertOnNewErrors: () => errorLog.alertNew({ includeBrowser: true }), analyseWaitingResumes: analysis.catchUp };
  const failed = [];
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
    } catch (err) {
      failed.push(name);
      logger.error(`[Daily] ${name} failed:`, err.message);
      await errorLog.record({ place: `Daily job: ${name}`, message: err.message, stack: err.stack });
    }
  }
  return { ok: failed.length === 0, failed };
};

module.exports = { runDailyJob };
