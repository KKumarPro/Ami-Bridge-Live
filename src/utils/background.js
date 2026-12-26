"use strict";

const { waitUntil } = require("@vercel/functions");
const logger = require("./logger");

/**
 * Runs work after the response is sent. Vercel pauses an instance once it has
 * responded, so waitUntil asks it to stay up until the work is done.
 */
const runInBackground = (name, task) => {
  const promise = Promise.resolve()
    .then(task)
    .catch((err) => logger.error(`[Background] ${name} failed:`, err.message));
  waitUntil(promise);
  return promise;
};

module.exports = { runInBackground };
