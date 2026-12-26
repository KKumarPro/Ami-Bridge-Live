"use strict";

const crypto = require("crypto");
const logger = require("../utils/logger");
const latency = require("../services/latency.service");

/** Gives every API request an id, then logs and measures it when it finishes. */
const requestLog = (req, res, next) => {
  const requestId = crypto.randomUUID();
  const startedAt = process.hrtime.bigint();
  res.set("X-Request-Id", requestId);

  logger.requestContext.run({ requestId }, () => {
    res.on("finish", () => {
      const durationMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6);
      // The pattern (/api/users/:id), not the real path, so ids stay out of the logs
      const mount = req.originalUrl.startsWith("/api/auth/") ? "/api/auth" : "/api";
      const route = `${req.method} ${req.route ? mount + req.route.path : "(unmatched)"}`;
      const level = res.statusCode >= 500 ? "error" : "info";
      logger[level]("request", { route, status: res.statusCode, durationMs, userId: req.user?.id });
      latency.record(route, durationMs);
    });
    next();
  });
};

module.exports = { requestLog };
