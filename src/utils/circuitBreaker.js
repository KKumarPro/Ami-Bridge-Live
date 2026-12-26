"use strict";

const logger = require("./logger");

/**
 * Stops calling a service that keeps failing, so requests fail fast instead of
 * each waiting for a timeout. After cooldownMs one call is let through to test it.
 * State is per server instance.
 */
const createBreaker = (name, { failures = 5, cooldownMs = 60_000 } = {}) => {
  let failed = 0;
  let openUntil = 0;

  return {
    isOpen: () => Date.now() < openUntil,
    async run(fn) {
      if (Date.now() < openUntil) {
        const err = new Error(`${name} is temporarily unavailable`);
        err.code = "CIRCUIT_OPEN";
        throw err;
      }
      try {
        const result = await fn();
        failed = 0;
        return result;
      } catch (err) {
        failed += 1;
        if (failed >= failures) {
          openUntil = Date.now() + cooldownMs;
          failed = failures - 1; // a failed test call reopens the circuit
          logger.warn(`[Breaker] ${name} paused for ${cooldownMs / 1000}s after repeated failures`);
        }
        throw err;
      }
    },
  };
};

module.exports = { createBreaker };
