"use strict";

const { isEmail } = require("../utils/validator");
const { readFields, fail } = require("../utils/fields");

const ROLES = ["student", "mentor", "admin"];
// Length is what makes a password strong. The upper limit keeps hashing affordable.
const PASSWORD = { label: "Password", required: true, max: 200, pattern: /^[\s\S]{8,}$/, hint: "must have at least 8 characters." };

const checkEmail = (email) => {
  if (typeof email !== "string" || email.length > 255 || !isEmail(email)) fail("email", "Enter a full email address, like name@example.com.");
};

const validateRegister = (req, _res, next) => {
  const body = req.body || {};
  // The password is checked but kept as typed: spaces may be part of it
  const { name, role } = readFields(body, {
    name: { label: "Name", required: true, max: 200, plain: true },
    password: PASSWORD,
    role: { label: "Role", required: true, max: 20, oneOf: ROLES },
  });
  if (typeof body.password !== "string") fail("password", "Password must be text.");
  checkEmail(body.email);
  Object.assign(body, { name, role });
  next();
};

const validateLogin = (req, _res, next) => {
  const { email, password } = req.body || {};
  if (typeof password !== "string" || !password || password.length > PASSWORD.max) fail("password", "Email and password are required");
  checkEmail(email);
  next();
};

module.exports = { validateRegister, validateLogin, PASSWORD };
