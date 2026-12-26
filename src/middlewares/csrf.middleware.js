"use strict";

const { forbidden } = require("../utils/response");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection on top of the SameSite cookie. Browsers cannot add a custom
 * header to a cross-site request without a CORS preflight, which app.js only
 * approves for our own origins. public/api-client.js sends the header.
 */
const csrfProtection = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.get("X-Requested-With") !== "ami-bridge") {
    return forbidden(res, "Request blocked. Please refresh the page and try again.");
  }
  next();
};

module.exports = { csrfProtection };
