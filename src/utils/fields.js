"use strict";

const { hasMarkup } = require("./validator");

const fail = (field, message) => {
  throw Object.assign(new Error(message), { status: 400, field });
};

/**
 * Reads the allowed fields from a request body and drops everything else.
 * rules: { name: { label, max, required, oneOf, pattern, hint, plain } }
 * plain: no < or >, for text that is shown in many places. The error names the field.
 */
const readFields = (body, rules) => {
  const result = {};
  for (const [name, rule] of Object.entries(rules)) {
    const raw = body?.[name];
    if (raw !== undefined && raw !== null && !["string", "number"].includes(typeof raw)) fail(name, `${rule.label} must be text.`);
    const value = String(raw ?? "").replace(/\0/g, "").replace(/\r\n/g, "\n").trim();
    if (!value) {
      if (rule.required) fail(name, `${rule.label} is required.`);
      result[name] = null;
      continue;
    }
    if (value.length > rule.max) fail(name, `${rule.label} can have at most ${rule.max} characters.`);
    if (rule.oneOf && !rule.oneOf.includes(value)) fail(name, `${rule.label} must be one of: ${rule.oneOf.join(", ")}.`);
    if (rule.pattern && !rule.pattern.test(value)) fail(name, `${rule.label} ${rule.hint}`);
    if (rule.plain && hasMarkup(value)) fail(name, `${rule.label} cannot contain < or >.`);
    result[name] = value;
  }
  return result;
};

module.exports = { readFields, fail };
