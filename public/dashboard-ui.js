"use strict";

// Shared by the three dashboards: search delay, loading placeholders and paged lists.
(function () {
  window.amiDebounce = function (fn, ms = 300) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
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
   *   failed()           draws the error state
   *   pager              id of the element for the Previous / Next buttons
   * load(page) loads a page; load() reloads the current one.
   */
  window.amiPagedList = function ({ url, render, placeholder, failed, pager }) {
    const list = { page: 1, data: null };
    let latest = 0;

    list.load = async function (page = list.page) {
      const request = ++latest;
      if (!list.data && placeholder) placeholder();
      try {
        const response = await fetch(url(page));
        if (!response.ok) throw new Error(`Request failed (${response.status})`);
        const data = await response.json();
        if (request !== latest) return; // a newer search is already on its way
        const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
        if (page > lastPage) return list.load(lastPage); // the last item on this page was removed
        list.page = page;
        list.data = data;
        render(data);
        renderPager(document.getElementById(pager), data, list.load);
      } catch (err) {
        if (request !== latest) return;
        console.error(err);
        if (failed) failed(err);
      }
    };

    /**
     * Shows a removal at once and tells the server after. If the server says no,
     * the item comes back and the error is thrown for the caller to show.
     */
    list.remove = async function (matches, send) {
      const before = list.data;
      latest++; // ignore answers that were requested before the removal
      list.data = { ...before, items: before.items.filter((item) => !matches(item)), total: before.total - 1 };
      render(list.data);
      try {
        const response = await send();
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Please try again.");
      } catch (err) {
        list.data = before;
        render(before);
        throw err;
      }
      return list.load();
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
