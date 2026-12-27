"use strict";

const errorLog = require("../services/errorLog.service");
const { runInBackground } = require("../utils/background");
const { routeName } = require("./request.middleware");
const logger = require("../utils/logger");

// Global error handler — must have 4 params so Express recognises it
// eslint-disable-next-line no-unused-vars
const errorMiddleware = (err, req, res, next) => {
  logger.error(`[${req.method}] ${req.path} —`, err.message);

  // Multer file filter errors
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "File too large." });
  }
  if (err.message && err.message.includes("Only")) {
    return res.status(400).json({ error: err.message });
  }

  // Unexpected errors can contain database details, so only the log gets them.
  const status = err.status || 500;
  const requestId = res.get("X-Request-Id");
  if (err.retryAfter) res.set("Retry-After", String(err.retryAfter)); // busy, not broken
  else if (status >= 500) {
    runInBackground("error log", () => errorLog.record({ place: routeName(req), message: err.message, stack: err.stack, requestId }));
  }
  res.status(status).json({
    error: (status < 500 || err.retryAfter) && err.message ? err.message : "Something went wrong on our side. Please try again.",
    code: err.status ? err.code : undefined,
    field: err.field, // the form field to correct, if one is to blame
  });
};

module.exports = errorMiddleware;
