"use strict";

// Copies every table in the public schema (structure and rows) without pg_dump.
// Values travel as text and are cast back on restore, so nothing is lost.

const quote = (name) => `"${name.replace(/"/g, '""')}"`;

// Keep the table, skip the rows: short-lived counters, and the schema version, so
// that the site applies migrations.js (with the access rules) to a restored database.
const SKIP_ROWS = new Set(["rate_limits", "idempotency_keys", "latency_buckets", "schema_version"]);

const readDatabase = async (query) => {
  const custom = await query(
    `SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd')`);
  if (custom.rows.length) {
    throw new Error("Custom types are not supported: " + custom.rows.map((r) => r.typname).join(", "));
  }

  const tables = [];
  const names = await query(
    `SELECT c.oid::int AS oid, c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`);

  for (const { oid, name } of names.rows) {
    const columns = await query(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required,
              a.attidentity AS identity, pg_get_expr(d.adbin, d.adrelid) AS "default",
              pg_get_serial_sequence($2, a.attname) AS sequence
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = $1 AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
      [oid, `public.${quote(name)}`]);
    const constraints = await query(
      `SELECT conname AS name, contype AS kind, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint WHERE conrelid = $1 AND contype IN ('p', 'u', 'c', 'f')`, [oid]);
    const indexes = await query(
      `SELECT pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i
       WHERE i.indrelid = $1 AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)`, [oid]);
    const list = columns.rows.map((c) => `${quote(c.name)}::text AS ${quote(c.name)}`).join(", ");
    const rows = SKIP_ROWS.has(name) ? [] : (await query(`SELECT ${list} FROM public.${quote(name)}`)).rows;

    tables.push({
      name,
      columns: columns.rows,
      constraints: constraints.rows,
      indexes: indexes.rows.map((r) => r.definition),
      rows: rows.map((row) => columns.rows.map((c) => row[c.name])),
    });
  }
  return { version: 1, createdAt: new Date().toISOString(), tables };
};

/** Restores into an empty database. The caller wraps this in a transaction. */
const writeDatabase = async (query, backup) => {
  if (backup.version !== 1) throw new Error("Unknown backup version");
  const existing = await query(
    `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' LIMIT 1`);
  if (existing.rows.length) throw new Error("The target database already has tables. Restore into an empty one.");

  for (const table of backup.tables) {
    const target = `public.${quote(table.name)}`;
    const serial = table.columns.filter((c) => c.sequence && !c.identity);
    for (const c of serial) await query(`CREATE SEQUENCE ${c.sequence}`);
    const definitions = table.columns.map((c) =>
      `${quote(c.name)} ${c.type}` +
      (c.identity ? ` GENERATED ${c.identity === "a" ? "ALWAYS" : "BY DEFAULT"} AS IDENTITY` : "") +
      (!c.identity && c.default ? ` DEFAULT ${c.default}` : "") +
      (c.required ? " NOT NULL" : ""));
    await query(`CREATE TABLE ${target} (${definitions.join(", ")})`);
    for (const c of serial) await query(`ALTER SEQUENCE ${c.sequence} OWNED BY ${target}.${quote(c.name)}`);

    const names = table.columns.map((c) => quote(c.name)).join(", ");
    const values = table.columns.map((c, i) => `$${i + 1}::text::${c.type}`).join(", ");
    for (const row of table.rows) {
      await query(`INSERT INTO ${target} (${names}) OVERRIDING SYSTEM VALUE VALUES (${values})`, row);
    }
    for (const c of table.columns.filter((col) => col.sequence)) {
      await query(`SELECT setval('${c.sequence.replace(/'/g, "''")}', COALESCE((SELECT MAX(${quote(c.name)}) FROM ${target}), 0) + 1, false)`);
    }
  }

  // Foreign keys go last, once every table and its rows exist
  for (const foreign of [false, true]) {
    for (const table of backup.tables) {
      for (const c of table.constraints.filter((x) => (x.kind === "f") === foreign)) {
        await query(`ALTER TABLE public.${quote(table.name)} ADD CONSTRAINT ${quote(c.name)} ${c.definition}`);
      }
    }
  }
  for (const table of backup.tables) for (const definition of table.indexes) await query(definition);
};

module.exports = { readDatabase, writeDatabase };
