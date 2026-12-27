"use strict";

const crypto = require("crypto");

// Time-based codes as in RFC 6238, with the settings every authenticator app
// expects: SHA-1, 6 digits, a new code every 30 seconds.
const STEP_SECONDS = 30;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const toBase32 = (bytes) => {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{1,5}/g).map((five) => ALPHABET[parseInt(five.padEnd(5, "0"), 2)]).join("");
};

const codeAt = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = crypto.createHmac("sha1", secret).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

const currentStep = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);

/** The time step a code belongs to, or null. Allows a phone clock that is 30 seconds off. */
const findStep = (secret, code) => {
  const now = currentStep();
  return [now, now - 1, now + 1].find((step) =>
    crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) ?? null;
};

module.exports = { toBase32, codeAt, currentStep, findStep };
