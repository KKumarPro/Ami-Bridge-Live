"use strict";

const CompanyModel  = require("../models/company.model");
const { cached, invalidate } = require("../utils/cache");

const COMPANIES_KEY = "companies";
const TTL_SECONDS = 600; // edits clear the entry at once; this limits any missed clear

const getAllCompanies = () =>
  cached(COMPANIES_KEY, TTL_SECONDS, async () => (await CompanyModel.getAll()).rows);

const createCompany = async (data) => {
  const { company_name, description, icon_class, bg_color, text_color } = data;
  const result = await CompanyModel.create(company_name, description, icon_class, bg_color, text_color);
  await invalidate(COMPANIES_KEY);
  return result.rows[0];
};

module.exports = { getAllCompanies, createCompany };
