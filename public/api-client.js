"use strict";

// Shared by every page: API access and safe HTML helpers. Load it before the page's own script.
(function () {
  // Live Server (port 55xx) serves only the pages, so point it at the local API.
  // Keep the same hostname: the login cookie is not shared between localhost and 127.0.0.1.
  const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const base = isLocal && /^55\d\d$/.test(location.port) ? `http://${location.hostname}:5000` : "";
  const apiPrefix = `${base || location.origin}/api/`;

  // Put any text from users, the database or AI through this before adding it to HTML.
  const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
  window.escapeHtml = (value) => String(value ?? "").replace(/[&<>"'`]/g, (ch) => ENTITIES[ch]);

  // For text passed to a function inside an onclick="..." attribute. Adds its own quotes.
  window.jsArg = (value) => window.escapeHtml(JSON.stringify(String(value ?? "")));

  const nativeFetch = window.fetch.bind(window);

  window.AMI_API_BASE = base;

  // A double click, or a retry after a lost connection, sends the same key, so the
  // server does the work once. The same data sent again later is a new submission.
  const recent = new Map();
  window.amiIdempotencyKey = function (signature) {
    const now = Date.now();
    for (const [key, entry] of recent) if (entry.until < now) recent.delete(key);
    const entry = recent.get(signature) || { key: crypto.randomUUID ? crypto.randomUUID() : `${now}-${Math.random().toString(36).slice(2)}` };
    entry.until = now + 10_000;
    recent.set(signature, entry);
    return entry.key;
  };

  window.amiSignOutLocally = function () {
    localStorage.removeItem("ami_user");
    localStorage.removeItem("ami_token");
  };

  // Adds the login cookie and the header the server's CSRF check requires.
  window.fetch = async function (input, options) {
    if (typeof input !== "string" || !new URL(input, location.href).href.startsWith(apiPrefix)) {
      return nativeFetch(input, options);
    }
    const headers = new Headers(options && options.headers);
    headers.set("X-Requested-With", "ami-bridge");
    if (options?.method === "POST" && typeof options.body === "string") {
      headers.set("Idempotency-Key", window.amiIdempotencyKey(input + options.body));
    }
    const response = await nativeFetch(input, { ...options, headers, credentials: "include" });
    if (response.status === 401) {
      window.amiSignOutLocally();
      if (/_dashboard/.test(location.pathname)) location.href = "index.html";
    }
    return response;
  };

  window.amiLogout = function () {
    window.amiSignOutLocally();
    return window.fetch(`${base}/api/auth/logout`, { method: "POST" }).catch(() => {});
  };
})();
