"use strict";

const { waitUntil } = require("@vercel/functions");
const logger = require("./logger");

const running = new Set();

/**
 * Runs work after the response is sent. Vercel pauses an instance once it has
 * responded, so waitUntil asks it to stay up until the work is done.
 */
const runInBackground = (name, task) => {
  const promise = Promise.resolve()
    .then(() => logger.asSystem(task))
    .catch((err) => {
      logger.error(`[Background] ${name} failed:`, err.message);
      // Loaded here because the error log itself uses this file's callers
      return require("../services/errorLog.service").record({ place: `Background: ${name}`, message: err.message, stack: err.stack });
    });
  running.add(promise);
  promise.finally(() => running.delete(promise));
  waitUntil(promise);
  return promise;
};

/** Resolves once all background work is done, for a clean shutdown. */
const settleBackground = async () => {
  while (running.size) await Promise.allSettled(running);
};

module.exports = { runInBackground, settleBackground };
