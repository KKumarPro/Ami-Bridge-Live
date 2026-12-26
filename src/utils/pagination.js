"use strict";

const toInt = (value, fallback, max) => {
  const n = parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
};

const parsePage = (query, defaultSize = 25) => {
  const page = toInt(query.page, 1, 100_000);
  const pageSize = toInt(query.pageSize, defaultSize, 100);
  return { page, pageSize, offset: (page - 1) * pageSize };
};

/** A search term from the query string. */
const text = (value) => (typeof value === "string" ? value.trim().slice(0, 100) : "");

/** Splits rows that each carry a COUNT(*) OVER() total. */
const toPage = (rows, { page, pageSize }) => ({
  items: rows.map(({ total, ...row }) => row),
  total: rows[0]?.total ?? 0,
  page,
  pageSize,
});

module.exports = { parsePage, text, toPage };
