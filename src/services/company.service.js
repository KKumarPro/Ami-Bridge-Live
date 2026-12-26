"use strict";

const CompanyModel  = require("../models/company.model");
const InterviewModel = require("../models/interview.model");
const { cached, invalidate } = require("../utils/cache");

const COMPANIES_KEY = "companies";
const questionsKey = (companyId) => `questions:${companyId}`;
const TTL_SECONDS = 600; // edits clear the entry at once; this limits any missed clear

const getAllCompanies = () =>
  cached(COMPANIES_KEY, TTL_SECONDS, async () => (await CompanyModel.getAll()).rows);

const createCompany = async (data) => {
  const { company_name, description, icon_class, bg_color, text_color } = data;
  const result = await CompanyModel.create(company_name, description, icon_class, bg_color, text_color);
  await invalidate(COMPANIES_KEY);
  return result.rows[0];
};

const getQuestions = (companyId) =>
  cached(questionsKey(companyId), TTL_SECONDS, async () => (await InterviewModel.getQuestionsByCompany(companyId)).rows);

const createQuestion = async (data) => {
  const { company_id, question_text, option_a, option_b, option_c, option_d, correct_answer } = data;
  if (!company_id || !question_text || !option_a || !option_b) {
    const err = new Error("company_id, question_text, option_a, and option_b are required.");
    err.status = 400;
    throw err;
  }
  const result = await InterviewModel.createQuestion(
    company_id,
    question_text,
    option_a,
    option_b,
    option_c ?? null,
    option_d ?? null,
    correct_answer ?? 0,
  );
  await invalidate(questionsKey(company_id));
  return result.rows[0];
};

module.exports = { getAllCompanies, createCompany, getQuestions, createQuestion };