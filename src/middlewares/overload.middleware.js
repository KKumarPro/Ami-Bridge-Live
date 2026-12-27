"use strict";

const { systemPool } = require("../config/db");
const logger = require("../utils/logger");
const { tooBusy } = require("../utils/limiter");

// Per instance; Vercel starts more instances under load. Both numbers come from
// npm run load-test: beyond them, answers only get slower, not more.
const MAX_REQUESTS = 200;
const MAX_WAITING_FOR_DATABASE = 300;

let inProgress = 0;
let turnedAway = 0;
let loggedAt = 0;

/**
 * Turns requests away while this instance has more work than it can finish in time. A quick
 * "try again" is better than every visitor waiting until all of them fail. The browser
 * retries by itself (api-client.js).
 */
const shedLoad = (req, res, next) => {
  if (req.path === "/health") return next();
  if (inProgress >= MAX_REQUESTS || systemPool.waitingCount >= MAX_WAITING_FOR_DATABASE) {
    turnedAway++;
    if (Date.now() - loggedAt > 10_000) { // one line, not one per request: logging is work too
      logger.warn("[Overload] Turning requests away", { turnedAway, inProgress, waitingForDatabase: systemPool.waitingCount });
      loggedAt = Date.now();
      turnedAway = 0;
    }
    const { message, retryAfter } = tooBusy();
    // The pause slows down whoever asks again at once, and leaves the time to the work in progress
    setTimeout(() => res.status(503).set("Retry-After", String(retryAfter)).json({ error: message }), 300);
    return;
  }
  inProgress++;
  res.once("close", () => inProgress--);
  next();
};

module.exports = { shedLoad };
