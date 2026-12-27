"use strict";

// Shared by the three dashboards: pages and history, error boxes, loading placeholders,
// undo, long lists and paged lists.
(function () {
  window.amiDebounce = function (fn, ms = 300) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  };

  // ── Pages ───────────────────────────────────────────────────────────────────
  // Each page of the dashboard has its own address (#resume), so Back, Forward and reload
  // work, and each entry in the history remembers how far it was scrolled.
  // Which element scrolls depends on the page's width
  const scroller = () => {
    const page = document.scrollingElement;
    const own = getComputedStyle(page).overflowY !== "visible" ? [document.body] : [];
    return [document.querySelector(".dash-content"), ...own].find((el) =>
      el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) || page;
  };
  const scrollBack = (top) => {
    const until = performance.now() + 1500; // a list may still have to arrive
    const step = () => {
      const el = scroller();
      el.scrollTo({ top, behavior: "instant" });
      if (Math.abs(el.scrollTop - top) > 2 && performance.now() < until) requestAnimationFrame(step);
    };
    step();
  };

  /**
   * titles: { page: "Title" }, first: the page to start on, shown(page): runs after it appears.
   * Sets window.navigate(page).
   */
  window.amiPages = function ({ titles, first, shown }) {
    let current = null;
    const valid = (page) => (Object.hasOwn(titles, page) ? page : first);

    const show = (page) => {
      current = page;
      for (const button of document.querySelectorAll("aside nav button")) {
        const active = button.id === `nav-${page}`;
        button.classList.toggle("active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      }
      for (const section of document.querySelectorAll(".section-container")) {
        const active = section.id === `sec-${page}`;
        section.classList.toggle("hidden", !active);
        section.classList.toggle("block", active);
        if (active) for (const el of [section, ...section.querySelectorAll(".reveal")]) el.classList.add("in");
      }
      document.getElementById("page-title").textContent = titles[page];
      document.title = `${titles[page]} | Ami-Bridge`;
      amiPart(null, () => shown(page));
    };

    const remember = () => current && history.replaceState({ page: current, top: scroller().scrollTop }, "");
    window.navigate = (page) => {
      if (page !== current) {
        remember();
        history.pushState({ page, top: 0 }, "", `#${page}`);
      }
      show(page);
      scrollBack(0);
    };

    history.scrollRestoration = "manual";
    document.addEventListener("scroll", amiDebounce(remember, 150), true);
    window.addEventListener("popstate", (event) => {
      show(valid(event.state?.page || location.hash.slice(1)));
      scrollBack(event.state?.top || 0);
    });
    const start = valid(location.hash.slice(1));
    const top = history.state?.page === start ? history.state.top : 0;
    history.replaceState({ page: start, top }, "", `#${start}`);
    show(start);
    if (top) scrollBack(top);
  };

  // ── Error boxes ─────────────────────────────────────────────────────────────
  /** Says what went wrong where the content would be, with a button to try again. */
  window.amiFailed = function (box, message, retry) {
    const note = document.createElement("div");
    note.className = "failed-box";
    note.setAttribute("role", "alert");
    const text = document.createElement("p");
    text.textContent = message;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost";
    button.textContent = "Try again";
    note.append(text, button);

    const target = box ? document.getElementById(box) : document.getElementById("toast-container");
    let holder = note;
    if (target.tagName === "TBODY") {
      holder = document.createElement("tr");
      const cell = holder.insertCell();
      cell.colSpan = 20;
      cell.append(note);
    }
    if (box) target.replaceChildren(holder);
    else target.append(holder);
    button.addEventListener("click", () => {
      button.disabled = true;
      button.textContent = "Trying…";
      if (!box) holder.remove();
      retry();
    });
  };

  /**
   * Loads and draws one part of the page. When that fails, the rest keeps working and
   * this part shows an error box. Without a box the error is shown as a message.
   */
  window.amiPart = async function (box, task) {
    try {
      await task();
    } catch (err) {
      console.error(err);
      if (err instanceof TypeError || err instanceof ReferenceError) window.amiReport(err); // our mistake, not the connection's
      const message = err.constructor === Error ? err.message : "This part could not be shown.";
      window.amiFailed(box, message, () => window.amiPart(box, task));
    }
  };

  /** Loads the chart library the first time a chart is drawn. */
  window.amiCharts = async function () {
    await amiScript("https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) Chart.defaults.animation = false;
  };

  // ── Long lists ──────────────────────────────────────────────────────────────
  /**
   * Draws a long list a screenful at a time while the user scrolls, so a phone does
   * not have to build thousands of rows at once.
   */
  window.amiLongList = function (box, items, toHtml, size = 30) {
    const target = document.getElementById(box);
    target.innerHTML = "";
    let shown = 0;
    const more = () => {
      target.insertAdjacentHTML("beforeend", items.slice(shown, shown + size).map((item, i) => toHtml(item, shown + i)).join(""));
      shown += size;
      if (shown >= items.length) return;
      const watcher = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        watcher.disconnect();
        if (target.contains(last)) more(); // not when the list was drawn anew
      }, { root: scroller() === document.scrollingElement ? null : scroller(), rootMargin: "800px" });
      const last = target.lastElementChild;
      watcher.observe(last);
    };
    more();
  };

  /** Placeholders shown while loading. kind: "row" (needs columns), "card" or "line". */
  window.amiSkeleton = function (kind, count = 3, columns = 4) {
    const bar = '<span class="skeleton skeleton-line"></span>';
    const one = {
      row: `<tr aria-hidden="true">${`<td class="px-6 py-4">${bar}</td>`.repeat(columns)}</tr>`,
      card: '<div class="skeleton skeleton-card" aria-hidden="true"></div>',
      line: '<div class="skeleton skeleton-block" aria-hidden="true"></div>',
    }[kind];
    return one.repeat(count);
  };

  // ── Undo ────────────────────────────────────────────────────────────────────
  const UNDO_MS = 7000;
  const waiting = new Set();

  /**
   * For an item the page has just hidden. Waits a few seconds before the server
   * deletes it, so a mistake can be taken back.
   *   url         what to DELETE
   *   restore()   puts the item back: on Undo, or when the server says no
   *   done()      runs after it is really gone
   */
  window.amiUndo = function ({ message, url, restore, done }) {
    const toast = document.createElement("div");
    toast.className = "undo-toast";
    toast.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = message;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Undo";
    toast.append(text, button);
    document.getElementById("toast-container").append(toast);

    let timer;
    const job = { close() { clearTimeout(timer); waiting.delete(job); toast.remove(); }, url };
    const send = async () => {
      job.close();
      try {
        const response = await fetch(url, { method: "DELETE" });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Please try again.");
      } catch (err) {
        restore();
        showToast(`That was not deleted. ${err.message}`, "error");
        return;
      }
      done?.();
    };
    const wait = () => { clearTimeout(timer); timer = setTimeout(send, UNDO_MS); };

    button.addEventListener("click", () => { job.close(); restore(); });
    // No rush for someone who is reaching for the button
    for (const type of ["mouseenter", "focusin"]) toast.addEventListener(type, () => clearTimeout(timer));
    for (const type of ["mouseleave", "focusout"]) toast.addEventListener(type, () => waiting.has(job) && wait());
    waiting.add(job);
    wait();
  };

  /** Leaving the page or signing out: nothing can be undone any more, so delete now. */
  window.amiFinishDeletes = function () {
    for (const job of [...waiting]) {
      job.close();
      fetch(job.url, { method: "DELETE", keepalive: true }).catch(() => {});
    }
  };
  window.addEventListener("pagehide", window.amiFinishDeletes);

  function renderPager(container, { page, pageSize, total }, onPage) {
    container.textContent = "";
    const pages = Math.ceil(total / pageSize);
    container.classList.toggle("hidden", pages <= 1);
    if (pages <= 1) return;

    const button = (label, target, enabled) => {
      const el = document.createElement("button");
      el.type = "button";
      el.textContent = label;
      el.disabled = !enabled;
      el.addEventListener("click", () => onPage(target));
      return el;
    };
    const text = document.createElement("span");
    text.setAttribute("aria-live", "polite");
    text.textContent = `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`;
    container.append(button("Previous", page - 1, page > 1), text, button("Next", page + 1, page < pages));
  }

  /**
   * A list the server sends one page at a time.
   *   url(page)          address of a page; the answer is { items, total, page, pageSize }
   *   render(data)       draws it
   *   placeholder()      draws the loading state, on the first load only
   *   box                id of the element for an error and its Try again button
   *   pager              id of the element for the Previous / Next buttons
   * load(page) loads a page; load() reloads the current one.
   * remove(...) hides an item and deletes it unless the user presses Undo.
   */
  window.amiPagedList = function ({ url, render, placeholder, box, pager }) {
    const list = { page: 1, data: null };
    const hidden = new Set(); // tests for the items whose deletion can still be undone
    let latest = 0;

    const draw = () => {
      const items = list.data.items.filter((item) => ![...hidden].some((matches) => matches(item)));
      const data = { ...list.data, items, total: list.data.total - (list.data.items.length - items.length) };
      render(data);
      renderPager(document.getElementById(pager), data, list.load);
    };

    list.load = async function (page = list.page) {
      const request = ++latest;
      if (!list.data && placeholder) placeholder();
      try {
        const data = await amiGet(url(page).slice(AMI_API_BASE.length));
        if (request !== latest) return; // a newer search is already on its way
        const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
        if (page > lastPage) return list.load(lastPage); // the last item on this page was removed
        list.page = page;
        list.data = data;
        draw();
      } catch (err) {
        if (request !== latest) return;
        console.error(err);
        window.amiFailed(box, err.message, () => list.load(page));
      }
    };

    list.remove = function (matches, { message, url: address }) {
      const show = () => { hidden.delete(matches); draw(); };
      hidden.add(matches);
      draw();
      window.amiUndo({
        message,
        url: address,
        restore: show,
        done: () => list.load().finally(() => hidden.delete(matches)),
      });
    };

    /** Every item, for exports. */
    list.all = async function () {
      const items = [];
      for (let page = 1; ; page++) {
        const response = await fetch(`${url(page)}&pageSize=100`);
        if (!response.ok) throw new Error("Export failed. Please try again.");
        const data = await response.json();
        items.push(...data.items);
        if (!data.items.length || items.length >= data.total) return items;
      }
    };

    return list;
  };

  /** Address of a paged list, leaving out empty filters. */
  window.amiListUrl = function (path, params) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) if (value && value !== "all") query.set(name, value);
    return `${window.AMI_API_BASE}${path}?${query}`;
  };
})();
