"use strict";

const InterviewModel = require("../models/interview.model");
const { parseId } = require("../middlewares/auth.middleware");

const DIFFICULTIES = ["Easy", "Medium", "Hard"];
const SHARED = "shared"; // questions for every company

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

const parseCompany = (value) =>
  value === SHARED ? null : parseId(value) || fail(400, "Choose a company.");

const clean = (value, name, max, required = true) => {
  const text = String(value ?? "").replace(/\r\n/g, "\n").trim();
  if (required && !text) fail(400, `${name} is required.`);
  if (text.length > max) fail(400, `${name} can have at most ${max} characters.`);
  return text || null;
};

const parseQuestion = (body = {}) => {
  const options = ["a", "b", "c", "d"].map((letter) =>
    clean(body[`option_${letter}`], `Option ${letter.toUpperCase()}`, 255));
  if (new Set(options).size < 4) fail(400, "The four options must be different.");
  if (!["0", "1", "2", "3"].includes(String(body.correct_answer))) fail(400, "Choose the correct answer.");
  if (!DIFFICULTIES.includes(body.difficulty)) fail(400, "Choose a difficulty.");
  return {
    company_id: parseCompany(body.company_id),
    topic: clean(body.topic, "Topic", 100),
    difficulty: body.difficulty,
    question_text: clean(body.question_text, "Question", 2000),
    // Leading spaces matter in code
    code: String(body.code ?? "").trim() ? String(body.code).replace(/\r\n/g, "\n").trimEnd().slice(0, 4000) : null,
    options,
    correct_answer: String(body.correct_answer),
    explanation: clean(body.explanation, "Explanation", 2000),
  };
};

const save = async (query) => {
  try {
    const row = (await query).rows[0];
    return row || fail(404, "Question not found.");
  } catch (err) {
    if (err.code === "23503") fail(400, "Choose an existing company."); // foreign key
    throw err;
  }
};

const questionId = (value) => parseId(value) || fail(400, "Invalid id");

const list = async (company) => (await InterviewModel.getQuestions(parseCompany(company))).rows;
const create = async (body) => save(InterviewModel.createQuestion(parseQuestion(body)));
const update = async (id, body) => save(InterviewModel.updateQuestion(questionId(id), parseQuestion(body)));
const remove = async (id) => save(InterviewModel.retireQuestion(questionId(id)));

module.exports = { list, create, update, remove };
