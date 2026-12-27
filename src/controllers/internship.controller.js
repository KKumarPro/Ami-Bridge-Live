"use strict";

const InternshipModel = require("../models/internship.model");
const { parsePage, text } = require("../utils/pagination");
const { readFields } = require("../utils/fields");
const R = require("../utils/response");

const getAll = async (req, res, next) => {
  try {
    const { page, pageSize, offset } = parsePage(req.query, 12);
    const result = await InternshipModel.getPage({
      search: text(req.query.search),
      type: ["paid", "unpaid"].includes(req.query.type) ? req.query.type : "",
      activeOnly: req.user.role === "student",
      pageSize,
      offset,
    });
    return R.ok(res, { ...result, page, pageSize });
  } catch (err) {
    next(err);
  }
};

const read = (body) => ({
  ...readFields(body, {
    company_name: { label: "Company name", required: true, max: 200 },
    role: { label: "Role", required: true, max: 200 },
    location: { label: "Location", required: true, max: 200 },
    type: { label: "Type", required: true, max: 10, oneOf: ["paid", "unpaid"] },
    stipend: { label: "Stipend", max: 100 },
    duration: { label: "Duration", required: true, max: 100 },
    description: { label: "Description", required: true, max: 5000 },
    requirements: { label: "Requirements", max: 5000 },
    apply_contact: { label: "Contact", required: true, max: 200 },
  }),
  is_active: body.is_active !== false,
});

const create = async (req, res) => R.created(res, (await InternshipModel.create(read(req.body))).rows[0]);

const update = async (req, res) => {
  const result = await InternshipModel.update(req.params.id, read(req.body));
  return result.rows.length ? R.ok(res, result.rows[0]) : R.notFound(res, "Internship not found");
};

const remove = async (req, res, next) => {
  try {
    await InternshipModel.remove(req.params.id);
    return R.ok(res, { success: true });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAll, create, update, remove };
