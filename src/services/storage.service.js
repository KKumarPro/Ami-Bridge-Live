"use strict";

const crypto = require("crypto");
const { put, get, del } = require("@vercel/blob");
const env = require("../config/env");
const { retry } = require("../utils/retry");

/**
 * Private file store for resumes (Vercel Blob). On once BLOB_READ_WRITE_TOKEN is set. Until
 * then, and for resumes from before, the PDF is in the database. Files are never public:
 * they are read here and sent on after the access check.
 */
const enabled = () => Boolean(env.BLOB_READ_WRITE_TOKEN);
const options = () => ({ access: "private", token: env.BLOB_READ_WRITE_TOKEN });
const again = (task) => retry(task, { when: (err) => !/not found|access denied|suspended/i.test(err.message) });

const save = async (buffer, studentId) => {
  const key = `resumes/${studentId}/${crypto.randomUUID()}.pdf`;
  await again(() => put(key, buffer, { ...options(), contentType: "application/pdf", allowOverwrite: true }));
  return key;
};

const read = async (key) => {
  const file = await again(() => get(key, options()));
  if (!file?.stream) throw Object.assign(new Error("Resume file not available"), { status: 404 });
  return Buffer.from(await new Response(file.stream).arrayBuffer());
};

const remove = (key) => again(() => del(key, { token: env.BLOB_READ_WRITE_TOKEN }));

module.exports = { enabled, save, read, remove };
