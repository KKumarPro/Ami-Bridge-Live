"use strict";

const { systemPool } = require("../config/db");
const logger = require("../utils/logger");

// Parts of the site an admin can switch off. Data already saved is never touched.
const FEATURES = {
  signup: { name: "New sign-ups", about: "Students creating their own account" },
  quizzes: { name: "Quizzes", about: "Starting a quiz. Quizzes in progress can be finished" },
  resume_upload: { name: "Resume upload", about: "Adding new resumes" },
  resume_analysis: { name: "AI resume analysis", about: "Scoring resumes. Waiting ones continue once it is back on" },
  ai_suggestions: { name: "AI feedback for mentors", about: "Suggested feedback text" },
  internships: { name: "Internships for students", about: "The list students see" },
};

const REFRESH_MS = 10_000; // how long other instances can take to notice a switch
let off = new Set();
let readAt = 0;

const load = async () => {
  if (Date.now() - readAt < REFRESH_MS) return off;
  try {
    const rows = (await systemPool.query("SELECT key FROM feature_flags WHERE NOT enabled")).rows;
    off = new Set(rows.map((r) => r.key));
  } catch (err) {
    logger.warn("[Features] Keeping the last known switches:", err.message);
  }
  readAt = Date.now();
  return off;
};

const isEnabled = async (key) => !(await load()).has(key);

const list = async () => {
  readAt = 0;
  const disabled = await load();
  return Object.entries(FEATURES).map(([key, info]) => ({ key, ...info, enabled: !disabled.has(key) }));
};

/** { signup: true, quizzes: false, … } */
const getStates = async () => {
  const disabled = await load();
  return Object.fromEntries(Object.keys(FEATURES).map((key) => [key, !disabled.has(key)]));
};

const set = async (key, enabled, userId) => {
  if (!Object.hasOwn(FEATURES, key)) return false;
  await systemPool.query(
    `INSERT INTO feature_flags (key, enabled, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET enabled = $2, updated_by = $3, updated_at = NOW()`,
    [key, enabled, userId],
  );
  readAt = 0;
  logger.info("[Features] Switched", { key, enabled, userId });
  return true;
};

/** Middleware: answers 503 while the feature is off. */
const requireFeature = (key) => async (_req, res, next) => {
  if (await isEnabled(key)) return next();
  res.status(503).json({ error: `${FEATURES[key].name}: switched off for the moment. Please try again later.`, code: "FEATURE_OFF" });
};

module.exports = { isEnabled, list, getStates, set, requireFeature };
