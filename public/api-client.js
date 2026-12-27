"use strict";

// Shared by every page: theme, page actions, API access, safe HTML helpers, form errors and
// error reports. Load it before the page's own script.
(function () {
  // Before the page is drawn, so it never flashes in the other theme
  try {
    document.documentElement.dataset.theme = localStorage.getItem("ami-theme") || "dark";
  } catch (_) { /* storage is blocked: the page's own default stays */ }

  // Live Server (port 55xx) serves only the pages, so point it at the local API.
  // Keep the same hostname: the login cookie is not shared between localhost and 127.0.0.1.
  const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const base = isLocal && /^55\d\d$/.test(location.port) ? `http://${location.hostname}:5000` : "";
  const apiPrefix = `${base || location.origin}/api/`;

  // Put any text from users, the database or AI through this before adding it to HTML.
  const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
  window.escapeHtml = (value) => String(value ?? "").replace(/[&<>"'`]/g, (ch) => ENTITIES[ch]);

  // For text passed to a function inside a data-onclick="..." attribute. Adds its own quotes.
  window.jsArg = (value) => window.escapeHtml(JSON.stringify(String(value ?? "")));

  // ── Page actions ────────────────────────────────────────────────────────────
  // data-onclick="save(4, 'x')" instead of onclick, because the Content-Security-Policy
  // blocks code inside HTML. That is what stops an injected script from running. Only calls
  // to the page's own functions with plain values are understood, never other code.
  const CALL = /\s*([\w.]+)\(((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^"'()])*)\)\s*(?:;|$)/y;
  const VALUE = /"(?:[^"\\]|\\.)*"|'[^']*'|[^,\s]+/g;
  const toValue = (text, element, event) => {
    if (text === "event") return event;
    if (text === "this") return element;
    return text[0] === "'" ? text.slice(1, -1) : JSON.parse(text);
  };
  const runActions = (code, element, event) => {
    CALL.lastIndex = 0;
    while (CALL.lastIndex < code.length) {
      const call = CALL.exec(code);
      if (!call) throw new Error(`Action not understood: ${code}`);
      const next = CALL.lastIndex;
      const path = call[1].split(".");
      const name = path.pop();
      const owner = path[0] === "event" ? event : path.reduce((value, key) => value?.[key], window);
      if (typeof owner?.[name] !== "function") throw new Error(`Action not found: ${call[1]}`);
      owner[name](...(call[2].match(VALUE) || []).map((text) => toValue(text, element, event)));
      CALL.lastIndex = next;
    }
  };
  const dispatch = (event) => {
    for (let el = event.target; el && el !== document; el = el.parentNode) {
      const code = el.dataset?.[`on${event.type}`];
      if (code) runActions(code, el, event);
      if (event.cancelBubble) return;
    }
  };
  for (const type of ["click", "submit", "change", "input", "dragover", "dragleave", "drop"]) {
    document.documentElement.addEventListener(type, dispatch);
  }
  // These do not bubble
  document.addEventListener("error", (event) => {
    const code = event.target.dataset?.onerror;
    if (code) runActions(code, event.target, event);
  }, true);

  const elementOf = (target) => (typeof target === "string" ? document.getElementById(target) : target);
  window.removeElement = (target) => elementOf(target)?.remove();
  window.hideElement = (target) => elementOf(target)?.classList.add("hidden");
  window.clickOn = (id) => document.getElementById(id).click();
  window.closeDialog = (element) => element.closest("dialog").close();
  window.scrollToTop = () => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  window.dragOver = (event, element) => { event.preventDefault(); element.classList.add("dragover"); };
  window.dragLeave = (element) => element.classList.remove("dragover");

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

  // Two parts of a page that ask for the same thing at the same moment share one request.
  // What fails because the connection or the server is struggling is tried again, each time
  // after a longer, partly random pause so that browsers do not all return at once. Anything
  // but a read is only repeated after a busy answer (503 with Retry-After): then the server
  // has not started on it.
  const running = new Map();
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const LAST_ATTEMPT = 3;
  const sendWithRetry = async (input, options, isRead) => {
    for (let attempt = 0; ; attempt++) {
      const wait = 400 * 2 ** attempt * (0.5 + Math.random());
      try {
        const response = await nativeFetch(input, options);
        const full = response.status === 503 && response.headers.has("Retry-After");
        const failed = full || (isRead && [502, 504].includes(response.status));
        if (!failed || attempt === LAST_ATTEMPT) return response;
        const asked = Math.min(5, Number(response.headers.get("Retry-After")) || 0) * 1000;
        await pause(Math.max(wait, asked * (0.7 + Math.random() * 1.3)));
      } catch (err) {
        if (!isRead || attempt === LAST_ATTEMPT || options.signal?.aborted) throw err;
        await pause(wait);
      }
    }
  };
  const read = async (input, options) => {
    if (options.signal) return sendWithRetry(input, options, true);
    if (!running.has(input)) {
      running.set(input, sendWithRetry(input, options, true).finally(() => running.delete(input)));
    }
    return (await running.get(input)).clone();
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
    const all = { ...options, headers, credentials: "include" };
    const response = await (/^get$/i.test(all.method || "GET") ? read(input, all) : sendWithRetry(input, all, false));
    if (response.status === 401) {
      window.amiSignOutLocally();
      if (/_dashboard/.test(location.pathname)) location.href = "index.html";
    }
    return response;
  };

  /** The JSON at an API address. Throws with a message for the user when it can't be had. */
  window.amiGet = async function (path) {
    let response;
    try {
      response = await window.fetch(base + path);
    } catch (_) {
      throw new Error("No connection. Check your internet and try again.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) throw new Error(data?.error || "The server did not answer as expected. Please try again.");
    return data;
  };

  window.amiLogout = async function () {
    window.amiFinishDeletes?.(); // these still need the session
    window.amiSignOutLocally();
    return window.fetch(`${base}/api/auth/logout`, { method: "POST" }).catch(() => {});
  };

  // ── Code and settings loaded on demand ──────────────────────────────────────
  const scripts = {};
  const version = new URL(document.currentScript.src).search; // see assets.js on the server
  /** Loads a script once, the first time it is needed. */
  window.amiScript = (src) =>
    (scripts[src] ||= new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = /^https:/.test(src) ? src : src + version;
      el.onload = resolve;
      el.onerror = () => {
        delete scripts[src]; // so the next try loads it again
        el.remove();
        reject(new Error("Part of the page could not be loaded. Check your connection and try again."));
      };
      document.head.append(el);
    }));

  /** Hides what an admin has switched off, and marks the staging site. */
  window
    .fetch(`${base}/api/site`)
    .then((response) => (response.ok ? response.json() : null))
    .then((site) => {
      if (!site) return;
      const hide = Object.keys(site.features).filter((key) => !site.features[key]).map((key) => `[data-feature="${key}"]`);
      const style = document.createElement("style");
      if (hide.length) style.textContent = `${hide.join(",")}{display:none !important}`;
      document.head.append(style);
      if (site.staging) {
        const label = document.createElement("div");
        label.textContent = "Test site. Not real data";
        label.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:9999;padding:6px 12px;border-radius:8px;background:#f59e0b;color:#1c1917;font:600 12px/1.4 system-ui;pointer-events:none";
        document.body.append(label); // the answer arrives after the page's HTML
      }
    })
    .catch(() => {});

  // ── Error reports ───────────────────────────────────────────────────────────
  // Tells the server about errors in this page, so the owner hears of them before users complain.
  const reported = new Set();
  const report = (message, stack) => {
    const text = String(message || "");
    // Browser extensions and scripts from other sites are not ours to fix
    if (!text || /^Script error|ResizeObserver|extension:\/\//.test(text + (stack || ""))) return;
    if (reported.has(text) || reported.size >= 5) return;
    reported.add(text);
    window
      .fetch(`${base}/api/errors`, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text.slice(0, 500), page: location.pathname, stack: String(stack || "").slice(0, 4000) }),
      })
      .catch(() => {});
  };
  window.amiReport = (err) => report(err.message, err.stack);
  window.addEventListener("error", (e) => report(e.message, e.error?.stack));
  window.addEventListener("unhandledrejection", (e) => {
    // Losing the connection is not a bug
    if (!/failed to fetch|networkerror|load failed/i.test(e.reason?.message || "")) report(e.reason?.message || e.reason, e.reason?.stack);
  });

  // ── Form errors ─────────────────────────────────────────────────────────────
  // Shown under the field they belong to, and gone as soon as the field is edited.
  const nameOf = (input) => (input.labels?.[0]?.textContent || "This field").replace(/[*:]|\(.*?\)/g, "").trim().replace(/\s+/g, " ");

  const clearFieldError = (input) => {
    document.getElementById(`${input.id}-error`)?.remove();
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  };

  window.amiFieldError = function (id, message, { focus = true } = {}) {
    const input = document.getElementById(id);
    clearFieldError(input);
    const note = document.createElement("p");
    note.id = `${id}-error`;
    note.className = "field-error";
    note.setAttribute("role", "alert");
    note.textContent = message;
    input.after(note);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", note.id);
    if (focus) input.focus();
  };

  window.amiClearErrors = (root) => root.querySelectorAll("[aria-invalid]").forEach(clearFieldError);

  /** Marks the empty ones of these fields. True when all are filled in. */
  window.amiRequire = function (...ids) {
    const empty = ids.filter((id) => !document.getElementById(id).value.trim());
    empty.forEach((id, i) => window.amiFieldError(id, whatIsMissing(document.getElementById(id)), { focus: i === 0 }));
    return !empty.length;
  };

  const whatIsMissing = (input) => (input.tagName === "SELECT" ? "Choose an option from the list." : `${nameOf(input)} is required.`);

  const explain = (input) => {
    const v = input.validity;
    if (v.valueMissing) return whatIsMissing(input);
    if (v.typeMismatch && input.type === "email") return "Enter a full email address, like name@example.com.";
    if (v.tooShort) return `Use at least ${input.minLength} characters. You have ${input.value.length}.`;
    return input.dataset.hint || input.validationMessage;
  };

  // Replaces the browser's own bubble, which shows one problem at a time and then disappears
  let focused = false;
  document.addEventListener("invalid", (e) => {
    if (!e.target.id) return;
    e.preventDefault();
    window.amiFieldError(e.target.id, explain(e.target), { focus: !focused });
    focused = true;
    setTimeout(() => (focused = false));
  }, true);
  for (const type of ["input", "change"]) {
    document.addEventListener(type, (e) => e.target.getAttribute?.("aria-invalid") && clearFieldError(e.target), true);
  }
})();
