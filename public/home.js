// ── CURSOR GLOW ──────────────────────────────────────────────────
(function () {
  const glow = document.getElementById("cursor-glow");
  if (!glow) return;
  let rx = 0,
    ry = 0,
    cx = window.innerWidth / 2,
    cy = window.innerHeight / 2;
  const lerp = (a, b, t) => a + (b - a) * t;
  document.addEventListener("mousemove", (e) => {
    rx = e.clientX;
    ry = e.clientY;
  });
  (function loop() {
    cx = lerp(cx, rx, 0.09);
    cy = lerp(cy, ry, 0.09);
    glow.style.transform = `translate3d(${cx - 250}px,${cy - 250}px,0)`;
    requestAnimationFrame(loop);
  })();
})();

// ── THEME TOGGLE ─────────────────────────────────────────────────
(function () {
  const root = document.documentElement;
  const btn = document.getElementById("theme-toggle-btn");
  const saved = localStorage.getItem("ami-theme") || "dark";
  root.setAttribute("data-theme", saved);
  if (!btn) return;
  btn.addEventListener("click", () => {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    localStorage.setItem("ami-theme", next);
  });
})();

// ── NAV SCROLL ───────────────────────────────────────────────────
const navbar = document.getElementById("navbar");
if (navbar) {
  window.addEventListener("scroll", () => {
    navbar.classList.toggle("scrolled", window.scrollY > 30);
  });
}

// ── TRUST MARQUEE ────────────────────────────────────────────────
const marqueeItems = [
  ["mq-dot-blue", "AI Resume Analysis"],
  ["mq-dot-violet", "Groq LLM · Gemini Vision"],
  ["mq-dot-emerald", "ATS Score Checker"],
  ["mq-dot-amber", "Local Internships"],
  ["mq-dot-rose", "Interview Practice"],
  ["mq-dot-blue", "Mentor Feedback"],
  ["mq-dot-violet", "Bulk CSV Registration"],
  ["mq-dot-emerald", "Company Q&A Bank"],
];
(function renderMarquee() {
  const track = document.getElementById("mq-track");
  if (!track) return;
  const fragment = document.createDocumentFragment();
  [...marqueeItems, ...marqueeItems].forEach(([dotClass, label]) => {
    const pill = document.createElement("div");
    pill.className = "mq-pill";
    const dot = document.createElement("div");
    dot.className = `mq-dot ${dotClass}`;
    pill.append(dot, document.createTextNode(label));
    fragment.appendChild(pill);
  });
  track.replaceChildren(fragment);
})();

// ── SCROLL REVEAL ────────────────────────────────────────────────
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        revealObserver.unobserve(e.target);
      }
    });
  },
  { threshold: 0.08 },
);
document
  .querySelectorAll(".reveal,.reveal-r")
  .forEach((el) => revealObserver.observe(el));

// ── STAT COUNTERS ────────────────────────────────────────────────
const counterObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target;
      const tgt = Number(el.dataset.target || 0);
      if (!tgt) return;
      const suffix = el.dataset.suffix || (tgt >= 100 ? "+" : "");
      let cur = 0;
      const step = Math.max(1, Math.ceil(tgt / 60));
      const t = setInterval(() => {
        cur = Math.min(cur + step, tgt);
        const v = tgt >= 1000 ? Math.round(cur / 1000) + "k" : cur;
        el.textContent = v + suffix;
        if (cur >= tgt) clearInterval(t);
      }, 22);
      counterObserver.unobserve(el);
    });
  },
  { threshold: 0.5 },
);
document
  .querySelectorAll("[data-target]")
  .forEach((el) => counterObserver.observe(el));

// ── AUTH MODAL ───────────────────────────────────────────────────
const modal = document.getElementById("auth-modal");
const box = document.getElementById("auth-box");
const lp = document.getElementById("login-panel");
const sp = document.getElementById("signup-panel");
const fp = document.getElementById("forgot-panel");
const rp = document.getElementById("reset-panel");
const vp = document.getElementById("verify-panel");
const tLogin = document.getElementById("tab-login");
const tSignup = document.getElementById("tab-signup");
const authTabs = document.querySelector(".auth-tabs");
const isVisible = "auth-visible";
const isHidden = "auth-hidden";
const authTransitionMs = 360;
let authCloseTimer = null;
const allAuthPanels = () => document.querySelectorAll(".auth-panel");

function setAuthOpen(open) {
  if (!modal || !box) return;
  if (authCloseTimer) {
    clearTimeout(authCloseTimer);
    authCloseTimer = null;
  }
  if (open) {
    modal.hidden = false;
    modal.removeAttribute("inert");
    modal.setAttribute("aria-hidden", "false");
  }
  modal.style.opacity = open ? "1" : "0";
  modal.style.pointerEvents = open ? "auto" : "none";
  box.style.transform = open ? "scale(1)" : "scale(.95)";
  if (!open) {
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    authCloseTimer = setTimeout(() => {
      modal.hidden = true;
    }, authTransitionMs);
  }
}
function openAuth(type = "login") {
  setAuthOpen(true);
  document.body.style.overflow = "hidden";
  toggleAuth(type);
}
function closeAuth() {
  setAuthOpen(false);
  document.body.style.overflow = "";
}
function closeAuthOnBackdropClick(event) {
  if (event.target === modal) closeAuth();
}
/** Show exactly one auth panel, hide the rest, with a fade transition */
function showAuthPanel(panelToShow) {
  allAuthPanels().forEach((panel) => {
    if (panel === panelToShow) return;
    if (panel.classList.contains(isVisible)) {
      panel.classList.remove(isVisible);
      panel.classList.add(isHidden);
    }
  });
  setTimeout(() => {
    panelToShow.classList.remove(isHidden);
    panelToShow.classList.add(isVisible);
  }, 130);
}
function toggleAuth(type = "login") {
  // Tabs only make sense for login/signup — hide them for forgot/reset
  if (authTabs) {
    authTabs.style.display = (type === "login" || type === "signup") ? "" : "none";
  }
  if (type === "login") {
    tLogin?.classList.add("is-active");
    tSignup?.classList.remove("is-active");
    showAuthPanel(lp);
  } else if (type === "signup") {
    tSignup?.classList.add("is-active");
    tLogin?.classList.remove("is-active");
    showAuthPanel(sp);
  } else if (type === "forgot") {
    showAuthPanel(fp);
  } else if (type === "reset") {
    showAuthPanel(rp);
  } else if (type === "verify") {
    showAuthPanel(vp);
  } else if (type === "code") {
    showAuthPanel(document.getElementById("code-panel"));
  }
}
function openVerifyPanel(email) {
  const verifyEmail = document.getElementById("verify-email");
  const verifyOtp = document.getElementById("verify-otp");
  if (verifyEmail) verifyEmail.value = email || window.__pendingVerifyEmail || "";
  if (verifyOtp) verifyOtp.value = "";
  window.__pendingVerifyEmail = email || window.__pendingVerifyEmail || "";
  toggleAuth("verify");
}
function openForgotPassword() {
  // Pre-fill with whatever email was typed on the login form
  const loginEmail = document.getElementById("login-email")?.value || "";
  const forgotEmailInput = document.getElementById("forgot-email");
  if (forgotEmailInput) forgotEmailInput.value = loginEmail;
  const devBox = document.getElementById("forgot-dev-box");
  if (devBox) devBox.hidden = true;
  toggleAuth("forgot");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAuth();
});
setAuthOpen(false);

// ── TOAST ────────────────────────────────────────────────────────
const getCssVar = (v) =>
  getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const colors = {
    success: {
      bg: "rgba(16,185,129,.15)",
      border: "rgba(16,185,129,.3)",
      icon: "fa-check-circle",
      color: getCssVar("--c-emerald-1"),
    },
    error: {
      bg: "rgba(244,63,94,.15)",
      border: "rgba(244,63,94,.3)",
      icon: "fa-exclamation-circle",
      color: getCssVar("--c-rose"),
    },
    info: {
      bg: "rgba(37,99,235,.15)",
      border: "rgba(37,99,235,.3)",
      icon: "fa-info-circle",
      color: getCssVar("--c-blue-1"),
    },
  };
  const c = colors[type] || colors.info;
  const toast = document.createElement("div");
  toast.style.cssText = `background:${c.bg};border:1px solid ${c.border};color:var(--fg);backdrop-filter:blur(14px);`;
  const icon = document.createElement("i");
  icon.className = `fas ${c.icon}`;
  icon.style.cssText = `color:${c.color};font-size:15px;`;
  const text = document.createElement("span");
  text.textContent = message;
  toast.append(icon, text);
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateX(20px)";
    toast.style.transition = "all .3s ease";
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

// ── API ──────────────────────────────────────────────────────────
const API_BASE = window.AMI_API_BASE;
const DASHBOARD_BY_ROLE = {
  admin: "admin_dashboard.html",
  mentor: "mentor_dashboard.html",
  student: "student_dashboard.html",
};

function getInputValue(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : "";
}

function getDashboardPath(role) {
  return DASHBOARD_BY_ROLE[role] || DASHBOARD_BY_ROLE.student;
}

function saveSession(data) {
  localStorage.setItem("ami_user", JSON.stringify(data));
}

function setSubmitLoading(button, text) {
  const original = button.innerHTML;
  button.innerHTML = `<i class="fas fa-spinner fa-spin"></i>&nbsp;${text}`;
  button.disabled = true;
  return () => {
    button.innerHTML = original;
    button.disabled = false;
  };
}

async function parseResponseData(response) {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

async function submitAuth(event, config) {
  event.preventDefault();
  const submitBtn = event.target.querySelector("button[type='submit']");
  if (!submitBtn) return;
  const restoreSubmit = setSubmitLoading(submitBtn, config.loadingText);
  try {
    const response = await fetch(API_BASE + config.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config.payload),
    });
    const data = await parseResponseData(response);
    if (!data) {
      showToast(
        "Server error. Please ensure the backend is running.",
        "error",
      );
      restoreSubmit();
      return;
    }
    if (!response.ok) {
      showToast(data.error || config.errorText, "error");
      restoreSubmit();
      return;
    }
    saveSession(data);
    const successText =
      typeof config.successText === "function"
        ? config.successText(data)
        : config.successText;
    showToast(successText, "success");
    setTimeout(() => {
      location.href = getDashboardPath(data.role);
    }, 800);
  } catch (err) {
    console.error(err);
    showToast("Network error. Cannot reach the server.", "error");
    restoreSubmit();
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const email = getInputValue("login-email").toLowerCase();
  const password = document.getElementById("login-password")?.value || "";
  if (!amiRequire("login-email", "login-password")) return;

  const form = e.target;
  const btn = form.querySelector(".auth-submit");
  const origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = "<span>Signing in…</span>";

  try {
    const res = await fetch(API_BASE + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 403 && data.code === "EMAIL_NOT_VERIFIED") {
      openSignup.set(data.signup || null);
      window.__pendingVerifyEmail = email;
      openVerifyPanel(email);
      showToast("Please verify your email before signing in.", "info");
      return;
    }

    if (res.status === 400) {
      // The server does not say which of the two is wrong, so neither do we
      amiFieldError("login-password", "That email and password do not match. Check both, or reset your password.");
      return;
    }
    if (!res.ok) throw new Error(data.error || "Login failed.");

    if (data.twoFactor) {
      loginChallenge = data.challenge;
      const input = document.getElementById("code-input");
      input.value = "";
      toggleAuth("code");
      setTimeout(() => input.focus(), 200); // once the panel is shown
      return;
    }
    enterDashboard(data);
  } catch (err) {
    console.error(err);
    showToast(err.message || "Network error. Cannot reach the server.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHTML;
  }
}

let loginChallenge = null; // proves the password was right while we ask for the code

function enterDashboard(user) {
  saveSession(user);
  showToast("Login successful! Redirecting…", "success");
  setTimeout(() => {
    location.href = getDashboardPath(user.role);
  }, 800);
}

async function handleLoginCode(e) {
  e.preventDefault();
  const btn = e.target.querySelector(".auth-submit");
  btn.disabled = true;
  try {
    const res = await fetch(API_BASE + "/api/auth/login/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge: loginChallenge, code: getInputValue("code-input") }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return enterDashboard(data);
    if (data.code === "START_AGAIN") {
      toggleAuth("login");
      showToast(data.error, "info");
    } else {
      amiFieldError("code-input", data.error || "Something went wrong. Please try again.");
    }
  } catch (err) {
    showToast("Cannot reach the server. Check your connection and try again.", "error");
  } finally {
    btn.disabled = false;
  }
}

// The id of a sign-up that still needs its code. Kept for this tab only, so a reload doesn't lose it.
const openSignup = {
  get: () => { try { return sessionStorage.getItem("ami_signup") || undefined; } catch (_) { return openSignup.id; } },
  set(id) {
    openSignup.id = id;
    try {
      if (id) sessionStorage.setItem("ami_signup", id);
      else sessionStorage.removeItem("ami_signup");
    } catch (_) { /* storage is blocked: the variable is enough */ }
  },
};

/** Shows what is wrong with the email, with a button to take over a suggested correction. */
function showEmailError(message) {
  amiFieldError("signup-email", message);
  const better = /^Did you mean (\S+@\S+)\?$/.exec(message)?.[1];
  if (!better) return;
  const use = document.createElement("button");
  use.type = "button";
  use.className = "auth-link";
  use.textContent = "Use this";
  use.addEventListener("click", () => {
    const input = document.getElementById("signup-email");
    input.value = better;
    input.dispatchEvent(new Event("input", { bubbles: true })); // also clears the error
    input.focus();
  });
  document.getElementById("signup-email-error").append(" ", use);
}

amiPasswordRules("signup-password", () => ({ name: getInputValue("signup-name"), email: getInputValue("signup-email") }));
amiPasswordRules("reset-password");

async function handleSignup(e) {
  e.preventDefault();
  const name = getInputValue("signup-name");
  const email = getInputValue("signup-email").toLowerCase();
  const password = document.getElementById("signup-password")?.value || "";
  if (!amiRequire("signup-name", "signup-email", "signup-password")) return;
  const problem = amiPasswordProblem(password, { name, email });
  if (problem) {
    amiFieldError("signup-password", problem);
    return;
  }

  const form = e.target;
  const btn = form.querySelector(".auth-submit");
  const origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = "<span>Creating…</span>";

  try {
    const res = await fetch(API_BASE + "/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, role: "student" }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.field === "email") return showEmailError(data.error);
    if (data.field === "password") return amiFieldError("signup-password", data.error);
    if (!res.ok) throw new Error(data.error || "Signup failed.");
    openSignup.set(data.signup);

    window.__pendingVerifyEmail = email;
    openVerifyPanel(email);

    if (data.emailSent) {
      showToast("We sent a verification code to your email.", "success");
    } else {
      showToast(
        "The email with your code could not be sent right now. Press Resend code in a minute.",
        "error",
      );
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || "Network error. Cannot reach the server.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHTML;
  }
}

async function handleVerifySignup(e) {
  e.preventDefault();
  const email = getInputValue("verify-email").toLowerCase();
  const otp = getInputValue("verify-otp");
  if (!amiRequire("verify-email", "verify-otp")) return;
  const form = e.target;
  const btn = form.querySelector(".auth-submit");
  const origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = "<span>Verifying…</span>";

  try {
    const res = await fetch(API_BASE + "/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp, signup: openSignup.get() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 || res.status === 404) {
      amiFieldError(res.status === 404 ? "verify-email" : "verify-otp", data.error);
      return;
    }
    if (!res.ok) throw new Error(data.error || "Verification failed.");

    window.__pendingVerifyEmail = null;
    openSignup.set(null);
    showToast("Email verified! Your account is ready. You can sign in now.", "success");
    setTimeout(() => toggleAuth("login"), 700);
    const loginEmail = document.getElementById("login-email");
    if (loginEmail) loginEmail.value = email;
  } catch (err) {
    showToast(err.message || "Verification failed.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHTML;
  }
}

async function handleResendVerification() {
  const email = getInputValue("verify-email").toLowerCase() || window.__pendingVerifyEmail || "";
  if (!email) {
    showToast("Please enter your email first.", "error");
    return;
  }

  try {
    const res = await fetch(API_BASE + "/api/auth/resend-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, signup: openSignup.get() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not resend code.");

    if (data.devMode && data.otp) {
      showToast(`Dev code: ${data.otp}`, "info");
    } else {
      showToast("A new verification code has been sent.", "success");
    }
  } catch (err) {
    showToast(err.message || "Could not resend code.", "error");
  }
}

async function handleForgotPassword(e) {
  e.preventDefault();
  const email = getInputValue("forgot-email").toLowerCase();
  if (!amiRequire("forgot-email")) return;
  const form = e.target;
  const btn = form.querySelector(".auth-submit");
  const origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = "<span>Sending\u2026</span>";

  try {
    const res = await fetch(API_BASE + "/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong.");

    if (data.devMode && data.resetLink) {
      const link = data.resetLink;
      const devBox = document.getElementById("forgot-dev-box");
      const devLink = document.getElementById("forgot-dev-link");
      devLink.href = link;
      devLink.textContent = link;
      devBox.hidden = false;
      showToast("Reset link generated below.", "success");
    } else {
      showToast(
        "If that email has an account, a reset link is on its way.",
        "success",
      );
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHTML;
  }
}

async function handleResetPassword(e) {
  e.preventDefault();
  const password = document.getElementById("reset-password")?.value || "";
  const confirmPw = document.getElementById("reset-password-confirm")?.value || "";
  const token = window.__resetToken;

  if (!token) {
    showToast("Missing or invalid reset link.", "error");
    return;
  }
  const problem = amiPasswordProblem(password);
  if (problem) {
    amiFieldError("reset-password", problem);
    return;
  }
  if (password !== confirmPw) {
    amiFieldError("reset-password-confirm", "The two passwords are not the same.");
    return;
  }

  const form = e.target;
  const btn = form.querySelector(".auth-submit");
  const origHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = "<span>Resetting\u2026</span>";

  try {
    const res = await fetch(API_BASE + "/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.field === "password") return amiFieldError("reset-password", data.error);
    if (!res.ok) throw new Error(data.error || "Reset failed.");

    showToast("Password reset! Please sign in with your new password.", "success");
    const url = new URL(window.location.href);
    url.searchParams.delete("reset_token");
    window.history.replaceState({}, "", url.toString());
    window.__resetToken = null;
    setTimeout(() => toggleAuth("login"), 900);
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHTML;
  }
}

// Auto-open the reset panel if the page was loaded via a reset link
(function checkForResetToken() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("reset_token");
  if (token) {
    window.__resetToken = token;
    openAuth("reset");
  }
})();

/* ── LANDING PAGE MOBILE NAV DRAWER ──────────────────────────── */
(function () {
  if (window.innerWidth > 768) return;

  var nav = document.querySelector(".nav");
  if (!nav) return;

  /* Create drawer */
  var drawer = document.createElement("div");
  drawer.className = "mob-nav-drawer";
  drawer.innerHTML = [
    '<div class="mob-nav-drawer__head">',
      '<div class="mob-nav-drawer__brand">',
        '<div class="nav-mark">A</div>',
        '<span>Ami-Bridge</span>',
      '</div>',
      '<button class="mob-nav-drawer__close" id="mob-nav-close" aria-label="Close menu">',
        '<i class="fas fa-times"></i>',
      '</button>',
    '</div>',
    '<div class="mob-nav-drawer__links">',
      '<a href="#features" data-onclick="closeMobNav()"><i class="fas fa-robot"></i> Features</a>',
      '<a href="#numbers"  data-onclick="closeMobNav()"><i class="fas fa-chart-line"></i> Impact</a>',
      '<a href="#roles"    data-onclick="closeMobNav()"><i class="fas fa-users"></i> Roles</a>',
      '<a href="#how"      data-onclick="closeMobNav()"><i class="fas fa-map-signs"></i> How it works</a>',
    '</div>',
    '<div class="mob-nav-drawer__actions">',
      '<button type="button" class="btn btn-ghost" data-onclick="closeMobNav(); openAuth(\'login\')">Sign in</button>',
      '<button type="button" class="btn btn-primary" data-onclick="closeMobNav(); openAuth(\'signup\')">Get started</button>',
    '</div>',
  ].join("");
  document.body.appendChild(drawer);

  /* Overlay */
  var ov = document.createElement("div");
  ov.style.cssText = "display:none;position:fixed;inset:0;z-index:199;background:rgba(0,0,0,0.5);backdrop-filter:blur(3px);";
  document.body.appendChild(ov);

  window.closeMobNav = function () {
    drawer.classList.remove("mob-open");
    ov.style.display = "none";
    document.body.style.overflow = "";
  };
  ov.addEventListener("click", closeMobNav);

  /* Hamburger */
  var ham = document.createElement("button");
  ham.className = "nav-hamburger";
  ham.setAttribute("aria-label", "Open menu");
  ham.innerHTML = '<i class="fas fa-bars"></i>';
  nav.appendChild(ham);

  ham.addEventListener("click", function () {
    drawer.classList.add("mob-open");
    ov.style.display = "block";
    document.body.style.overflow = "hidden";
  });

  document.getElementById("mob-nav-close").addEventListener("click", closeMobNav);

  window.addEventListener("resize", function () {
    if (window.innerWidth > 768) closeMobNav();
  });
})();
