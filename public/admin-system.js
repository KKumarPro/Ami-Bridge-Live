"use strict";

// The admin's System page: feature switches, failed work and recent errors. Loaded when it is opened.
(function () {
  const esc = window.escapeHtml;
  const byId = (id) => document.getElementById(id);

  const request = async (path, method = "GET", body) => {
    const response = await fetch(`${window.AMI_API_BASE}/api/admin/${path}`, {
      method, ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Please try again.");
    return data;
  };

  // ── Features ────────────────────────────────────────────────────────────────
  function drawFeatures(features) {
    byId("feature-list").innerHTML = features.map((f) => `
      <li><div><strong id="feature-${esc(f.key)}">${esc(f.name)}</strong><p>${esc(f.about)}</p></div>
        <button type="button" class="switch" role="switch" aria-checked="${f.enabled}" aria-labelledby="feature-${esc(f.key)}" data-key="${esc(f.key)}"></button></li>`).join("");
    for (const button of byId("feature-list").querySelectorAll("button")) button.addEventListener("click", () => flip(button));
  }

  async function flip(button) {
    const enabled = button.getAttribute("aria-checked") !== "true";
    const { key } = button.dataset;
    const name = byId(`feature-${key}`).textContent;
    button.disabled = true;
    try {
      drawFeatures(await request(`features/${key}`, "PUT", { enabled }));
      showToast(enabled ? `${name}: back on.` : `${name}: off for everyone. Switch it on again here.`, enabled ? "success" : "info");
      document.querySelector(`[data-key="${key}"]`).focus();
    } catch (err) {
      button.disabled = false;
      showToast(`Nothing was changed. ${err.message}`, "error");
    }
  }

  // ── Errors ──────────────────────────────────────────────────────────────────
  const when = (date) => new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  function drawErrors(errors) {
    byId("error-list").innerHTML = errors.map((e) => `
      <li><div class="min-w-0"><strong>${esc(e.message)}</strong>
          <p>${e.source === "browser" ? "In the browser, on" : "On the server, at"} ${esc(e.place)}. ${Number(e.count)} time${e.count === 1 ? "" : "s"}, last ${esc(when(e.last_seen))}</p>
          ${e.stack ? `<details><summary>Technical details</summary><pre tabindex="0">${esc(e.stack)}${e.request_id ? `\n\nRequest ${esc(e.request_id)}` : ""}${e.release ? `\nVersion ${esc(e.release)}` : ""}</pre></details>` : ""}</div>
        <button type="button" class="btn btn-ghost shrink-0" data-error="${Number(e.error_id)}">Fixed</button></li>`).join("")
      || "<li><p>No open errors.</p></li>";
    for (const button of byId("error-list").querySelectorAll("[data-error]")) {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await request(`errors/${button.dataset.error}`, "DELETE");
          showToast("Closed. It comes back here if it happens again.", "success");
          drawErrors(await request("errors"));
        } catch (err) {
          button.disabled = false;
          showToast(err.message, "error");
        }
      });
    }
  }

  // ── Failed work ─────────────────────────────────────────────────────────────
  function drawFailed(jobs) {
    byId("failed-list").innerHTML = jobs.map((job) => `
      <li><div class="min-w-0"><strong>${esc(job.resume_name)}</strong><p>Resume analysis for ${esc(job.student_name)}. ${esc(job.error)}</p></div>
        <button type="button" class="btn btn-ghost shrink-0" data-job="${Number(job.resume_id)}">Try again</button></li>`).join("")
      || "<li><p>Nothing has failed.</p></li>";
    for (const button of byId("failed-list").querySelectorAll("[data-job]")) {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await request(`failed-jobs/${button.dataset.job}/retry`, "POST");
          showToast("Started again. If it fails, it comes back here.", "success");
          button.closest("li").remove();
        } catch (err) {
          button.disabled = false;
          showToast(err.message, "error");
        }
      });
    }
  }

  window.showSystem = () => {
    const load = (box, path, draw) => amiPart(box, async () => draw(await amiGet(`/api/admin/${path}`)));
    return Promise.all([load("feature-list", "features", drawFeatures), load("failed-list", "failed-jobs", drawFailed), load("error-list", "errors", drawErrors)]);
  };
})();
