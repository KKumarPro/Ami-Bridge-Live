"use strict";

const tooBusy = () =>
  Object.assign(new Error("The site is very busy. Please try again in a few seconds."), { status: 503, retryAfter: 3 });

/** Runs at most `running` tasks at a time and lets at most `waiting` more queue up. */
const createLimiter = ({ running, waiting }) => {
  let active = 0;
  const queue = [];
  return async (task) => {
    if (active >= running) {
      if (queue.length >= waiting) throw tooBusy();
      await new Promise((resolve) => queue.push(resolve)); // the finished task hands over its place
    } else {
      active++;
    }
    try {
      return await task();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
};

module.exports = { createLimiter, tooBusy };
