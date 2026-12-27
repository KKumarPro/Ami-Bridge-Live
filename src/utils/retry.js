"use strict";

/**
 * Tries again after a failure that may pass by itself, waiting longer each time so a
 * struggling service can recover. The random part keeps callers from returning all at once.
 */
const retry = async (task, { tries = 3, baseMs = 200, when }) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (err) {
      if (attempt >= tries || !when(err)) throw err;
      const wait = baseMs * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, wait / 2 + Math.random() * wait));
    }
  }
};

module.exports = { retry };
