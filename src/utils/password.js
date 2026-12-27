"use strict";

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { argon2id, argon2Verify } = require("hash-wasm");
const { createLimiter } = require("./limiter");

// Hashing is slow on purpose. Without a limit, a rush of sign-ins would stop everything else.
const limited = createLimiter({ running: 4, waiting: 60 });

// OWASP baseline for Argon2id: 19 MiB memory, 2 iterations, 1 lane.
const ARGON2_OPTIONS = { memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32 };
const CURRENT_PREFIX = "$argon2id$v=19$m=19456,t=2,p=1$";

const hashPassword = (plain) =>
  limited(() => argon2id({
    ...ARGON2_OPTIONS,
    password: String(plain),
    salt: crypto.randomBytes(16),
    outputType: "encoded",
  }));

/** Accepts Argon2id hashes and the bcrypt hashes created before the switch. */
const verifyPassword = async (plain, hash) => {
  if (!hash) return false;
  if (hash.startsWith("$argon2id$")) {
    return limited(() => argon2Verify({ password: String(plain), hash }));
  }
  return limited(() => bcrypt.compare(String(plain), hash));
};

const needsRehash = (hash) => !String(hash).startsWith(CURRENT_PREFIX);

module.exports = { hashPassword, verifyPassword, needsRehash };
