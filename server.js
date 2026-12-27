"use strict";

require("./src/config/env"); // first: it loads .env and stops if something required is missing
require("./src/tracing"); // before express and pg, so it can trace them

const app = require("./src/app");
const env = require("./src/config/env");
const { initDB, systemPool } = require("./src/config/db");
const analysis = require("./src/services/analysis.service");
const latency = require("./src/services/latency.service");
const { settleBackground } = require("./src/utils/background");
const logger = require("./src/utils/logger");

const SHUTDOWN_MS = 25_000;

/** Takes no new requests, finishes the ones in progress and the work behind them, then stops. */
const shutDown = async (server, signal) => {
  logger.info(`${signal}: finishing what is in progress`);
  setTimeout(() => {
    logger.error("Shutdown took too long. Stopping now.");
    process.exit(1);
  }, SHUTDOWN_MS).unref();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeIdleConnections();
  });
  await settleBackground();
  await latency.flush().catch(() => {});
  await systemPool.end();
  process.exit(0);
};

// Vercel imports the app below without running this block. There, app.js sets up
// the database on the first request and a daily cron job does the catch-up.
if (require.main === module) {
  initDB()
    .then(() => {
      const server = app.listen(env.PORT, () => logger.info(`Server running at http://localhost:${env.PORT}`));
      for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => shutDown(server, signal));
      const catchUp = () => analysis.catchUp().catch((err) => logger.error("[Analysis] Catch-up failed:", err.message));
      setTimeout(catchUp, 10_000);
      setInterval(catchUp, 60 * 60 * 1000);
    })
    .catch((err) => {
      logger.error("Could not start:", err.message);
      process.exit(1);
    });
}

module.exports = app;
