"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const env = require("../config/env");

const ROOT = path.join(__dirname, "..", "..", "public");

/**
 * Pages link to scripts and styles as admin.js?v=<version>. The version comes from the files'
 * content, so browsers may keep them for a year and still get every change at once. The pages
 * themselves are checked on each visit.
 */
const load = () => {
  const files = fs.readdirSync(ROOT).sort();
  const hash = crypto.createHash("sha256");
  for (const file of files) hash.update(fs.readFileSync(path.join(ROOT, file)));
  const version = hash.digest("hex").slice(0, 12);
  const pages = new Map();
  for (const file of files.filter((name) => name.endsWith(".html"))) {
    const html = fs.readFileSync(path.join(ROOT, file), "utf8")
      .replace(/\b(src|href)="([\w-]+\.(?:js|css))"/g, `$1="$2?v=${version}"`);
    pages.set(`/${file}`, html);
  }
  return { version, pages };
};

let site = load();

// Vercel's CDN keeps answers until the next deployment
const CHECK = "public, max-age=0, s-maxage=86400, must-revalidate";
const KEEP = "public, max-age=31536000, immutable";

const pages = (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  if (env.NODE_ENV === "development") site = load(); // edits show without a restart
  const html = site.pages.get(req.path === "/" ? "/index.html" : req.path);
  if (!html) return next();
  res.set("Cache-Control", CHECK);
  return res.type("html").send(html); // Express adds the ETag and answers 304 when it still matches
};

const files = express.static(ROOT, {
  index: false,
  lastModified: false, // Vercel gives every file the same date
  setHeaders: (res, _file, stat) => {
    res.set("Cache-Control", res.req.query.v === site.version ? KEEP : CHECK);
    res.set("ETag", `W/"${site.version}-${stat.size.toString(16)}"`);
  },
});

module.exports = { pages, files };
