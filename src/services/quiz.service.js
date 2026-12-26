"use strict";

const QuizModel = require("../models/quiz.model");
const InterviewModel = require("../models/interview.model");
const companyService = require("./company.service");
const badgeService = require("./badge.service");

const QUESTIONS_PER_QUIZ = 10;
const SECONDS_PER_QUESTION = 90;
const PASS_PERCENT = 70;

/** Every company with its quiz and the student's record in it. */
const list = async (studentId) => {
  const [companies, topics, stats, open] = await Promise.all([
    companyService.getAllCompanies(),
    QuizModel.countTopics(),
    QuizModel.getStudentStats(studentId),
    QuizModel.getOpenSessions(studentId),
  ]);
  const topicsOf = (companyId) => topics.rows.filter((t) => t.company_id === companyId);
  const total = (rows) => rows.reduce((sum, t) => sum + t.count, 0);
  const shared = topicsOf(null);

  return companies.map((company) => {
    const own = topicsOf(company.company_id);
    const used = total(own) >= QUESTIONS_PER_QUIZ ? own : [...own, ...shared];
    const questions = Math.min(QUESTIONS_PER_QUIZ, total(used));
    const record = stats.rows.find((s) => s.company_id === company.company_id);
    return {
      ...company,
      questions,
      minutes: Math.ceil((questions * SECONDS_PER_QUESTION) / 60),
      bank_size: total(used),
      topics: [...new Set(used.map((t) => t.topic))],
      pass_percent: PASS_PERCENT,
      attempts: record?.attempts || 0,
      best_percent: record?.best_percent ?? null,
      in_progress: open.rows.some((s) => s.company_id === company.company_id),
    };
  });
};

/** Starts a quiz, or returns the one the student already has open for this company. */
const start = async (studentId, companyId) => {
  const open = (await QuizModel.getOpenSessions(studentId)).rows.find((s) => s.company_id === companyId);
  const session = open ||
    (await QuizModel.createSession(studentId, companyId, QUESTIONS_PER_QUIZ, SECONDS_PER_QUESTION)).rows[0];
  if (!session) throw Object.assign(new Error("This quiz is not available yet."), { status: 404 });
  const { question_ids, ...rest } = session;
  return { ...rest, questions: (await QuizModel.getQuestionsForStudent(question_ids)).rows };
};

/** Keeps only { "<question id>": "0".."3" }. */
const parseAnswers = (answers) =>
  Object.fromEntries(
    Object.entries(answers && typeof answers === "object" ? answers : {})
      .filter(([id, choice]) => /^\d{1,10}$/.test(id) && /^[0-3]$/.test(String(choice)))
      .slice(0, 100)
      .map(([id, choice]) => [id, String(choice)]),
  );

const saveAnswers = async (studentId, sessionId, answers) =>
  (await QuizModel.saveAnswers(studentId, sessionId, parseAnswers(answers))).rows.length > 0;

/**
 * Scores a quiz and returns the attempt id, or null if the session is not the
 * student's. Sending it twice gives the same result. Answers that arrive after
 * the time is up are ignored, and the last saved ones count.
 */
const submit = async (studentId, sessionId, answers) => {
  const session = (await QuizModel.getSession(studentId, sessionId)).rows[0];
  if (!session) return null;
  if (session.attempt_id) return session.attempt_id;

  const final = session.in_time && answers ? parseAnswers(answers) : session.answers;
  const saved = (await QuizModel.saveResult(sessionId, final)).rows[0];
  // Another request saved it first
  if (!saved) return (await QuizModel.getSession(studentId, sessionId)).rows[0].attempt_id;

  const attempts = await InterviewModel.countAttempts(studentId);
  await badgeService.awardQuizBadges(studentId, attempts.rows[0].count);
  return saved.attempt_id;
};

/** Scores quizzes that were left open until the time ran out. */
const finishExpired = async (studentId) => {
  for (const { session_id } of (await QuizModel.getExpiredSessions(studentId)).rows) {
    await submit(studentId, session_id);
  }
};

const getReview = async (attemptId) => {
  const attempt = (await QuizModel.getAttempt(attemptId)).rows[0];
  if (!attempt) return null;
  const questions = (await QuizModel.getAttemptQuestions(attemptId)).rows;
  const topics = {};
  for (const { topic, is_correct } of questions) {
    topics[topic] ||= { topic, correct: 0, total: 0 };
    topics[topic].total++;
    if (is_correct) topics[topic].correct++;
  }
  const percent = attempt.max_score ? Math.round((attempt.total_score / attempt.max_score) * 100) : 0;
  return { ...attempt, percent, passed: percent >= PASS_PERCENT, topics: Object.values(topics), questions };
};

module.exports = { list, start, saveAnswers, submit, finishExpired, getReview };
