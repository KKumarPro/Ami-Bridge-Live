"use strict";

// npm run restore -- backups/<file>.json.gz
// Restores into the EMPTY database in RESTORE_DATABASE_URL. It deliberately
// ignores DATABASE_URL, so it can never overwrite the live site.

const fs = require("fs");
const zlib = require("zlib");
const { Client } = require("pg");
const { writeDatabase } = require("./backup-lib");

(async () => {
  const file = process.argv[2];
  if (!file || !process.env.RESTORE_DATABASE_URL) {
    throw new Error("Usage: set RESTORE_DATABASE_URL, then npm run restore -- <backup file>");
  }
  const backup = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
  const url = new URL(process.env.RESTORE_DATABASE_URL);
  url.search = "";
  const client = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true } });
  await client.connect();
  try {
    await client.query("BEGIN");
    await writeDatabase((text, params) => client.query(text, params), backup);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    await client.end();
  }
  console.log(`Restored ${backup.tables.length} tables from ${backup.createdAt}`);
})().catch((err) => {
  console.error("Restore failed:", err.message);
  process.exit(1);
});
