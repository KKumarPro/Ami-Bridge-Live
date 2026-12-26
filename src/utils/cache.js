"use strict";

const env = require("../config/env");
const logger = require("./logger");

/**
 * Redis cache over HTTP (Upstash, or Redis from the Vercel Marketplace). It is
 * off until its two env vars are set, and any problem falls back to the
 * database. There is no in-memory fallback on purpose: instances would disagree
 * after an edit.
 */
const enabled = Boolean(env.REDIS_REST_URL && env.REDIS_REST_TOKEN);
const PREFIX = "ami:v1:";

const command = async (...args) => {
  const response = await fetch(env.REDIS_REST_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.REDIS_REST_TOKEN}` },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(1000),
  });
  if (!response.ok) throw new Error(`Redis responded ${response.status}`);
  return (await response.json()).result;
};

const cached = async (key, ttlSeconds, load) => {
  if (!enabled) return load();
  try {
    const hit = await command("GET", PREFIX + key);
    if (hit) return JSON.parse(hit);
  } catch (err) {
    logger.warn("[Cache] Read failed:", err.message);
    return load();
  }
  const value = await load();
  try {
    await command("SET", PREFIX + key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (err) {
    logger.warn("[Cache] Write failed:", err.message);
  }
  return value;
};

const invalidate = async (key) => {
  if (!enabled) return;
  try {
    await command("DEL", PREFIX + key);
  } catch (err) {
    logger.warn("[Cache] Clear failed:", err.message);
  }
};

module.exports = { cached, invalidate };
