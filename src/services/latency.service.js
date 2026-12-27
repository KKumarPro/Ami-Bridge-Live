"use strict";

const { systemPool: pool } = require("../config/db");
const { runInBackground } = require("../utils/background");

// Upper edges in ms. A request is counted in the first bucket it fits.
const BUCKETS = [25, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 30000, 60000];
const FLUSH_EVERY_MS = 10_000;
const SLOW_P95_MS = 2000;
const MIN_REQUESTS_FOR_ALERT = 20;

let pending = new Map();
let lastFlush = Date.now();

const flush = async () => {
  if (!pending.size) return;
  const rows = [...pending.values()];
  pending = new Map();
  lastFlush = Date.now();
  await pool.query(
    `INSERT INTO latency_buckets (hour, route, bucket_ms, count)
     SELECT date_trunc('hour', NOW()), route, bucket_ms, count
     FROM unnest($1::text[], $2::int[], $3::int[]) AS t(route, bucket_ms, count)
     ON CONFLICT (hour, route, bucket_ms)
     DO UPDATE SET count = latency_buckets.count + EXCLUDED.count`,
    [rows.map((r) => r.route), rows.map((r) => r.bucket), rows.map((r) => r.count)],
  );
};

/** Counts are batched, so an instance that shuts down can lose its last few seconds. */
const record = (route, durationMs) => {
  const bucket = BUCKETS.find((edge) => durationMs <= edge) || BUCKETS[BUCKETS.length - 1];
  const key = `${route}|${bucket}`;
  const entry = pending.get(key) || { route, bucket, count: 0 };
  entry.count += 1;
  pending.set(key, entry);
  if (Date.now() - lastFlush >= FLUSH_EVERY_MS) runInBackground("latency flush", flush);
};

/** p95 is the upper edge of the bucket holding the 95th percentile request. */
const getReport = async (hours = 24) => {
  await flush();
  const result = await pool.query(
    `WITH totals AS (
       SELECT route, bucket_ms, SUM(count)::int AS count
       FROM latency_buckets
       WHERE hour >= NOW() - $1::int * INTERVAL '1 hour'
       GROUP BY route, bucket_ms
     ), running AS (
       SELECT route, bucket_ms,
              SUM(count) OVER (PARTITION BY route ORDER BY bucket_ms) AS seen,
              SUM(count) OVER (PARTITION BY route) AS total
       FROM totals
     )
     SELECT route, MAX(total)::int AS requests,
            MIN(bucket_ms) FILTER (WHERE seen >= total * 0.95)::int AS p95_ms
     FROM running GROUP BY route ORDER BY p95_ms DESC, requests DESC`,
    [hours],
  );
  return result.rows.map((row) => ({
    ...row,
    slow: row.p95_ms > SLOW_P95_MS && row.requests >= MIN_REQUESTS_FOR_ALERT,
  }));
};


module.exports = { record, flush, getReport };
