"use strict";

// Two-step sign-in settings in My Profile. Loaded when that page is opened.
(function () {
  const card = () => document.getElementById("two-factor-card");
  const esc = window.escapeHtml;

  const request = async (path = "", body) => {
    const response = await fetch(`${window.AMI_API_BASE}/api/two-factor${path}`, body && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || "Please try again."), { field: data.field });
    return data;
  };

  const draw = (html) => (card().innerHTML = `<div class="profile-section-title"><i class="fas fa-shield-alt"></i> Two-step sign-in</div>${html}`);

  const PASSWORD = `<div class="profile-field"><label class="profile-label" for="tf-password">Your password</label>
    <input type="password" id="tf-password" class="profile-input" autocomplete="current-password" required /></div>`;
  const code = (label, hint) => `<div class="profile-field"><label class="profile-label" for="tf-code">${label}</label>
    <input type="text" id="tf-code" class="profile-input" autocomplete="one-time-code" ${hint} required /></div>`;
  const button = (label) => `<button type="submit" class="btn btn-primary">${label}</button>`;
  const cancel = '<button type="button" class="btn btn-ghost" data-cancel>Cancel</button>';

  /** Runs the form's action and shows a refusal under the field it is about. */
  const onSubmit = (action) => {
    card().querySelector("[data-cancel]")?.addEventListener("click", start);
    const form = card().querySelector("form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector("[type=submit]");
      submit.disabled = true;
      try {
        await action((id) => document.getElementById(id).value);
      } catch (err) {
        if (err.field && document.getElementById(`tf-${err.field}`)) amiFieldError(`tf-${err.field}`, err.message);
        else showToast(err.message, "error");
      } finally {
        submit.disabled = false;
      }
    });
    form.querySelector("input").focus({ preventScroll: true });
  };

  function askPassword() {
    draw(`<p>First, confirm that it is you.</p><form>${PASSWORD}<div class="actions">${button("Continue")}${cancel}</div></form>`);
    onSubmit(async (value) => showQr(await request("/setup", { password: value("tf-password") })));
  }

  function showQr({ qr, secret }) {
    draw(`<p>Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or Authy. Then enter the 6-digit code it shows.</p>
      <img class="qr" src="${esc(qr)}" width="200" height="200" alt="QR code for your authenticator app" />
      <p>Can't scan it? Type this key into the app: <span class="secret">${esc(secret)}</span></p>
      <form>${code("6-digit code", 'inputmode="numeric" maxlength="6" pattern="[0-9]{6}" data-hint="Enter the 6 digits from your app."')}
      <div class="actions">${button("Turn on")}${cancel}</div></form>`);
    onSubmit(async (value) => showRecovery((await request("/enable", { code: value("tf-code") })).recovery_codes));
  }

  function showRecovery(codes) {
    draw(`<p><strong>Two-step sign-in is on. Save these recovery codes now.</strong> If you lose your phone, each one signs you in once. They are not shown again.</p>
      <ul class="codes">${codes.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      <div class="actions"><button type="button" class="btn btn-primary" id="tf-copy">Copy codes</button>
      <button type="button" class="btn btn-ghost" data-cancel>I have saved them</button></div>`);
    card().querySelector("[data-cancel]").addEventListener("click", start);
    document.getElementById("tf-copy").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codes.join("\n"));
        showToast("Recovery codes copied. Paste them somewhere safe.", "success");
      } catch (_) {
        showToast("Copying is blocked in this browser. Please write the codes down.", "error");
      }
    });
  }

  function askToTurnOff() {
    draw(`<p>Your account will then be protected by the password alone.</p>
      <form>${PASSWORD}${code("Code from your app, or a recovery code", 'maxlength="12"')}<div class="actions">${button("Turn off")}${cancel}</div></form>`);
    onSubmit(async (value) => {
      await request("/disable", { password: value("tf-password"), code: value("tf-code") });
      showToast("Two-step sign-in is off.", "info");
      start();
    });
  }

  async function start() {
    try {
      const { enabled, recovery_codes_left: left } = await request();
      draw(enabled
        ? `<p>On. Signing in needs your password and a code from your phone. You have ${Number(left)} recovery codes left.</p>
           <button type="button" class="btn btn-ghost" id="tf-go">Turn off</button>`
        : `<p>Off. Turn it on and signing in also needs a code from your phone, so a stolen password is not enough.</p>
           <button type="button" class="btn btn-primary" id="tf-go">Set up two-step sign-in</button>`);
      document.getElementById("tf-go").addEventListener("click", enabled ? askToTurnOff : askPassword);
    } catch (_) {
      draw("<p>This could not be loaded. Please try again later.</p>");
    }
  }

  window.showTwoFactor = () => card().childElementCount || start();
})();
