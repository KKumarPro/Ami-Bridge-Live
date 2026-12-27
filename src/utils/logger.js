"use strict";

const { AsyncLocalStorage } = require("async_hooks");

const requestContext = new AsyncLocalStorage();
const isProduction = process.env.NODE_ENV === "production";

const toText = (part) => {
  if (part instanceof Error) return part.message;
  return typeof part === "string" ? part : JSON.stringify(part);
};

// Log storage is not the place for personal data
const redact = (text) => text.replace(/[^\s@<>"'()]+@[^\s@<>"'()]+\.[^\s@<>"'()]+/g, "[email]");

const write = (level, parts) => {
  const last = parts[parts.length - 1];
  const hasFields = parts.length > 1 && last && Object.getPrototypeOf(last) === Object.prototype;
  const fields = hasFields ? last : {};
  const message = redact((hasFields ? parts.slice(0, -1) : parts).map(toText).join(" "));
  const time = new Date().toISOString();
  const requestId = requestContext.getStore()?.requestId;
  const out = console[level === "info" || level === "debug" ? "log" : level];

  if (isProduction) {
    out(JSON.stringify({ time, level, message, requestId, ...fields }));
  } else {
    const extra = Object.keys(fields).length ? " " + JSON.stringify(fields) : "";
    out(`[${time}] [${level.toUpperCase()}] ${message}${extra}`);
  }
};

/** Pass a plain object last to add searchable fields: logger.info("Saved", { id: 4 }) */
const logger = {
  info:  (...args) => write("info", args),
  warn:  (...args) => write("warn", args),
  error: (...args) => write("error", args),
  debug: (...args) => { if (!isProduction) write("debug", args); },
};

module.exports = logger;
module.exports.redact = redact;
module.exports.requestContext = requestContext;

/** Runs work that is not done on behalf of the signed-in user, with full database access. */
module.exports.asSystem = (task) =>
  requestContext.run({ requestId: requestContext.getStore()?.requestId }, task);
