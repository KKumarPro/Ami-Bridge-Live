"use strict";

// Loaded before server.js by reliability.test.js: asks the server to stop while a request is
// still in progress. (Windows can't send SIGTERM to a process, so it is raised from inside.)
require("./setup");
const http = require("http");

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, ...args) {
  if (event === "request" && args[0].url === "/api/site") process.emit("SIGTERM", "SIGTERM");
  return emit.call(this, event, ...args);
};
