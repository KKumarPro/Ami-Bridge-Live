"use strict";

// Makes every page work without a mouse: a link past the menu, dialogs that keep the focus
// inside, Escape to close, and Enter or Space on anything that can be clicked.
(function () {
  const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), iframe, [tabindex="0"]';
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

  // ── Skip link ───────────────────────────────────────────────────────────────
  const main = document.querySelector("main") || document.querySelector("section");
  if (main) {
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "skip-link";
    skip.textContent = "Skip to content";
    skip.addEventListener("click", () => {
      main.tabIndex = -1;
      main.focus({ preventScroll: true });
      main.scrollIntoView();
    });
    document.body.prepend(skip);
  }

  // ── Dialogs ─────────────────────────────────────────────────────────────────
  // Whatever opens or closes them, this notices it and moves the focus along.
  const DIALOGS = ".modal-backdrop, [id$='-modal'], #logout-confirm-overlay, .dash-side, .mob-nav-drawer";
  const open = []; // [{ dialog, cameFrom }], the newest last

  const isOpen = (el) => {
    if (!el.isConnected) return false;
    if (el.matches(".dash-side, .mob-nav-drawer")) return el.classList.contains("mob-open");
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && style.pointerEvents !== "none";
  };
  const update = () => {
    for (let i = open.length - 1; i >= 0; i--) {
      if (isOpen(open[i].dialog)) continue;
      const [{ cameFrom }] = open.splice(i, 1);
      if (cameFrom?.isConnected && visible(cameFrom)) cameFrom.focus({ preventScroll: true });
    }
    for (const dialog of document.querySelectorAll(DIALOGS)) {
      if (!isOpen(dialog) || open.some((o) => o.dialog === dialog)) continue;
      open.push({ dialog, cameFrom: document.activeElement });
      if (!dialog.matches(".dash-side")) {
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        const title = dialog.querySelector("h2, h3");
        if (title) dialog.setAttribute("aria-label", title.textContent.trim());
      }
      if (!dialog.contains(document.activeElement)) {
        const items = [...dialog.querySelectorAll(FOCUSABLE)].filter(visible);
        (items.find((el) => el.matches("input, select, textarea")) || items[0])?.focus({ preventScroll: true });
      }
    }
  };
  let queued;
  new MutationObserver(() => {
    clearTimeout(queued);
    queued = setTimeout(update, 30);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });

  document.addEventListener("transitionend", (event) => event.target.matches?.(DIALOGS) && update());

  const close = (dialog) => {
    if (dialog.matches(".dash-side")) return document.querySelector(".mob-overlay")?.click();
    const button = [...dialog.querySelectorAll("button")].find((el) =>
      /^(close|removeElement)/.test(el.dataset.onclick || "") || /close/i.test(el.getAttribute("aria-label") || ""));
    button?.click();
  };

  document.addEventListener("keydown", (event) => {
    const top = open.at(-1)?.dialog;
    if (event.key === "Escape") {
      if (top) return close(top);
      for (const id of ["notif-dropdown", "filter-dropdown"]) document.getElementById(id)?.classList.add("hidden");
    }
    if (event.key === "Tab" && top) {
      const items = [...top.querySelectorAll(FOCUSABLE)].filter(visible);
      if (!items.length) return;
      const edge = event.shiftKey ? items[0] : items.at(-1);
      if (document.activeElement === edge || !top.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0]).focus();
      }
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.('[role="button"]:not(button)')) {
      event.preventDefault();
      event.target.click();
    }
  });
})();
