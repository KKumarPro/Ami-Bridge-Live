"use strict";

const env = require("../config/env");

// Scripts run only from our own files and this one library. Code inside HTML never runs,
// so text that slips into a page cannot act as a script. Pages use data-onclick instead.
const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.4/",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
  "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
  "img-src 'self' data: blob: https://api.dicebear.com",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = (req, res, next) => {
  // The browser's PDF viewer needs a looser policy, and API answers hold no scripts
  res.set("Content-Security-Policy", req.path.startsWith("/api/") ? "frame-ancestors 'self'" : PAGE_POLICY);
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "SAMEORIGIN");
  res.set("Referrer-Policy", "same-origin"); // page addresses can hold a password reset token
  res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.set("Cross-Origin-Opener-Policy", "same-origin");
  // HTTPS only, for two years, also when someone types http://
  if (env.NODE_ENV === "production") res.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  next();
};

module.exports = { securityHeaders };
