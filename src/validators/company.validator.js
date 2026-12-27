"use strict";

const { readFields } = require("../utils/fields");

const CSS_CLASSES = { max: 50, pattern: /^[\w\s:/-]*$/, hint: "can only have letters, numbers and dashes." };

const validateCreateCompany = (req, _res, next) => {
  req.body = readFields(req.body, {
    company_name: { label: "Company name", required: true, max: 200, plain: true },
    description: { label: "Description", max: 2000 },
    icon_class: { ...CSS_CLASSES, label: "Icon", max: 100 },
    bg_color: { ...CSS_CLASSES, label: "Background colour" },
    text_color: { ...CSS_CLASSES, label: "Text colour" },
  });
  next();
};

module.exports = { validateCreateCompany };
