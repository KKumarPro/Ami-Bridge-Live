"use strict";

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const wasm = require("hash-wasm");
const logger = require("./logger");
const { createLimiter } = require("./limiter");

// The native version works in the background. The other one gives the same results but stops
// everything else while it works, so it is only for systems where the native one can't load.
let native = null;
try {
  native = require("@node-rs/argon2");
} catch (err) {
  logger.warn("[Password] Native hashing is not available, sign-ins will be slower:", err.message);
}

// Hashing is slow on purpose. Without a limit, a rush of sign-ins would use up all memory.
const limited = createLimiter({ running: 4, waiting: 60 });

// OWASP baseline for Argon2id: 19 MiB memory, 2 iterations, 1 lane.
const ARGON2_OPTIONS = { memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32 };
const CURRENT_PREFIX = "$argon2id$v=19$m=19456,t=2,p=1$";

const hashPassword = (plain) =>
  limited(() => native
    ? native.hash(String(plain), { memoryCost: ARGON2_OPTIONS.memorySize, timeCost: ARGON2_OPTIONS.iterations,
      parallelism: ARGON2_OPTIONS.parallelism, outputLen: ARGON2_OPTIONS.hashLength })
    : wasm.argon2id({ ...ARGON2_OPTIONS, password: String(plain), salt: crypto.randomBytes(16), outputType: "encoded" }));

/** Accepts Argon2id hashes and the bcrypt hashes created before the switch. */
const verifyPassword = async (plain, hash) => {
  if (!hash) return false;
  if (hash.startsWith("$argon2id$")) {
    return limited(() => native ? native.verify(hash, String(plain)) : wasm.argon2Verify({ password: String(plain), hash }));
  }
  return limited(() => bcrypt.compare(String(plain), hash));
};

const needsRehash = (hash) => !String(hash).startsWith(CURRENT_PREFIX);

module.exports = { hashPassword, verifyPassword, needsRehash };
