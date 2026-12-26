"use strict";

const InternshipModel = require("../models/internship.model");
const { parsePage, text } = require("../utils/pagination");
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

const create = async (req, res, next) => {
  try {
    const {
      company_name,
      role,
      location,
      type,
      stipend,
      duration,
      description,
      requirements,
      apply_contact,
    } = req.body;
    if (
      !company_name ||
      !role ||
      !location ||
      !duration ||
      !description ||
      !apply_contact
    ) {
      return R.badRequest(
        res,
        "Missing required fields: company_name, role, location, duration, description, apply_contact",
      );
    }
    const result = await InternshipModel.create(req.body);
    return R.created(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
};

const update = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      company_name,
      role,
      location,
      duration,
      description,
      apply_contact,
    } = req.body;
    if (
      !company_name ||
      !role ||
      !location ||
      !duration ||
      !description ||
      !apply_contact
    ) {
      return R.badRequest(res, "Missing required fields");
    }
    const result = await InternshipModel.update(id, req.body);
    if (result.rows.length === 0)
      return R.notFound(res, "Internship not found");
    return R.ok(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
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
