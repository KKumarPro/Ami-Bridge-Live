"use strict";

const crypto = require("crypto");
require("dotenv").config();

// Vercel's preview deployments are the staging site. They must never touch live data,
// so there DATABASE_URL (the live one) is ignored.
const IS_STAGING = process.env.VERCEL_ENV === "preview";
if (IS_STAGING) process.env.DATABASE_URL = process.env.STAGING_DATABASE_URL || "";

const required = ["DATABASE_URL"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required env var: ${IS_STAGING ? "STAGING_" : ""}${key}`);
}

if (!process.env.GROQ_API_KEY) {
  console.warn(
    "\n⚠️  GROQ_API_KEY not set — AI text analysis will not work.\n   Get free key: https://console.groq.com\n",
  );
}

if (!process.env.GEMINI_API_KEY) {
  console.warn(
    "\n⚠️  GEMINI_API_KEY not set — image/scanned PDF analysis will not work.\n   Get free key: https://aistudio.google.com/\n",
  );
}

const NODE_ENV = process.env.NODE_ENV || "development";

// Sessions are signed with this, so anyone who knows it can sign in as anyone.
function getJwtSecret() {
  const secret = process.env.JWT_SECRET || "";
  const isWeak = secret.length < 24 || secret === "ami-bridge-secret-change-in-prod";
  if (!isWeak) return secret;
  if (NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set to a private random value of at least 24 characters");
  }
  console.warn("\n⚠️  JWT_SECRET missing or weak — using a temporary one. Logins reset on restart.\n");
  return crypto.randomBytes(32).toString("hex");
}

module.exports = {
  PORT: process.env.PORT || 5000,
  DATABASE_URL: process.env.DATABASE_URL,
  DATABASE_REPLICA_URL: IS_STAGING ? "" : process.env.DATABASE_REPLICA_URL || "", // optional, for reports
  BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN || "", // optional private file store
  GROQ_API_KEY: process.env.GROQ_API_KEY || "",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  JWT_SECRET: getJwtSecret(),
  NODE_ENV,
  IS_STAGING,
  APP_URL: process.env.APP_URL || "",
  // Optional. Vercel's Redis integrations set one of these two pairs.
  REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "",
  REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "",
  CRON_SECRET: process.env.CRON_SECRET || "", // protects /api/cron/daily
  ALERT_EMAIL: process.env.ALERT_EMAIL || "", // gets a mail about new errors and slow endpoints
  SMTP_URL: process.env.SMTP_URL || "",
  SMTP_HOST: process.env.SMTP_HOST || "",
  SMTP_PORT: process.env.SMTP_PORT || "",
  SMTP_SECURE: process.env.SMTP_SECURE || "",
  SMTP_USER: process.env.SMTP_USER || "",
  SMTP_PASS: process.env.SMTP_PASS || "",
  SMTP_FROM: process.env.SMTP_FROM || "",
};
