"use strict";

const { check } = require("../../public/password-rules");
const { fail } = require("../utils/fields");

const MAX = 200; // keeps hashing affordable
const MIN_GUESSES = 1e9; // how many tries a computer that knows common passwords would need

// Knows the most used passwords, words, names, dates and keyboard paths. Loaded when first needed,
// because its word lists are large.
let estimator;
const getEstimator = () => {
  if (!estimator) {
    const { ZxcvbnFactory } = require("@zxcvbn-ts/core");
    const common = require("@zxcvbn-ts/language-common");
    const english = require("@zxcvbn-ts/language-en");
    estimator = new ZxcvbnFactory({
      graphs: common.adjacencyGraphs,
      dictionary: { ...common.dictionary, ...english.dictionary },
      translations: english.translations,
    });
  }
  return estimator;
};

/** What is wrong with a new password, in words for the user, or null. who: { name, email } */
const passwordProblem = (password, who = {}) => {
  if (typeof password !== "string" || !password) return "Password is required.";
  if (password.length > MAX) return `Password can have at most ${MAX} characters.`;
  const missing = check(password, who).filter((rule) => !rule.ok).map((rule) => rule.text.charAt(0).toLowerCase() + rule.text.slice(1));
  if (missing.length) return `This password still needs: ${missing.join("; ")}.`;
  // Rules alone let predictable ones through, such as Summer@2026x
  const known = [who.name, who.email].filter(Boolean).flatMap((text) => String(text).split(/[\s@._-]+/));
  if (getEstimator().check(password.slice(0, 100), known).guesses < MIN_GUESSES) return "This password is easy to guess. Add another word or a few more characters.";
  return null;
};

const checkPassword = (password, who) => {
  const problem = passwordProblem(password, who);
  if (problem) fail("password", problem);
};

module.exports = { passwordProblem, checkPassword };
