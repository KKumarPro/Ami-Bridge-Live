"use strict";

require("./src/config/env"); // first: it loads .env and stops if something required is missing
require("./src/tracing"); // before express and pg, so it can trace them

const app = require("./src/app");
const env = require("./src/config/env");
const { initDB } = require("./src/config/db");
const analysis = require("./src/services/analysis.service");
const logger = require("./src/utils/logger");

// Vercel imports the app below without running this block. There, app.js sets up
// the database on the first request and a daily cron job does the catch-up.
if (require.main === module) {
  initDB()
    .then(() => {
      app.listen(env.PORT, () => logger.info(`Server running at http://localhost:${env.PORT}`));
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
