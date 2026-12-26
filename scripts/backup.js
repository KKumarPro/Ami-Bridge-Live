"use strict";

// npm run backup — saves the whole database to backups/ and keeps the newest 14.
// The files contain personal data and password hashes: keep them private.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { Client } = require("pg");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });
const { readDatabase } = require("./backup-lib");

const KEEP = 14;
const folder = path.join(__dirname, "..", "backups");
const isBackup = (name) => /^ami-bridge-\d{4}-\d{2}-\d{2}T[\d-]+Z\.json\.gz$/.test(name);

(async () => {
  const url = new URL(process.env.DATABASE_URL);
  url.search = "";
  const client = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 15_000 });
  await client.connect();
  let backup;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); // one consistent moment
    backup = await readDatabase((text, params) => client.query(text, params));
    await client.query("COMMIT");
  } finally {
    await client.end();
  }

  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `ami-bridge-${backup.createdAt.replace(/[:.]/g, "-")}.json.gz`);
  fs.writeFileSync(file + ".tmp", zlib.gzipSync(JSON.stringify(backup)));
  fs.renameSync(file + ".tmp", file);

  const old = fs.readdirSync(folder).filter(isBackup).sort().reverse().slice(KEEP);
  for (const name of old) fs.unlinkSync(path.join(folder, name));

  const rows = backup.tables.reduce((sum, t) => sum + t.rows.length, 0);
  console.log(`Saved ${backup.tables.length} tables, ${rows} rows to ${file}`);
})().catch((err) => {
  console.error("Backup failed:", err.message);
  process.exit(1);
});
