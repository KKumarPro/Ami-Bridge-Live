"use strict";

const { isEmail } = require("../utils/validator");
const { readFields, fail } = require("../utils/fields");

const ROLES = ["student", "mentor", "admin"];
const MAX_PASSWORD = 200; // keeps hashing affordable

// Only the form of the input. auth.service.js decides whether the email and password are good enough.
const checkCredentials = ({ email, password }) => {
  if (typeof email !== "string" || email.length > 255 || !isEmail(email)) fail("email", "Enter a full email address, like name@gmail.com.");
  if (typeof password !== "string" || !password || password.length > MAX_PASSWORD) fail("password", "Enter your password.");
};

const validateRegister = (req, _res, next) => {
  const body = req.body || {};
  const { name, role } = readFields(body, {
    name: { label: "Name", required: true, max: 200, plain: true },
    role: { label: "Role", required: true, max: 20, oneOf: ROLES },
  });
  checkCredentials(body);
  Object.assign(body, { name, role });
  next();
};

const validateLogin = (req, _res, next) => {
  checkCredentials(req.body || {});
  next();
};

module.exports = { validateRegister, validateLogin };
