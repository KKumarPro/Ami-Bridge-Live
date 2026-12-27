"use strict";

const questionService = require("../services/question.service");
const quizService = require("../services/quiz.service");
const InterviewModel = require("../models/interview.model");
const UserModel = require("../models/user.model");
const adminService = require("../services/admin.service");
const mentorService = require("../services/mentor.service");
const { bulkRegister: registerFromCsv } = require("../services/bulkRegister.service");
const R = require("../utils/response");
const { readFields } = require("../utils/fields");
const { parsePage, text, toPage } = require("../utils/pagination");
const { parseId, canAccessStudent } = require("../middlewares/auth.middleware");

// ── Question bank (admin) ─────────────────────────────────────────────────────
const getQuestions = async (req, res) => R.ok(res, await questionService.list(req.params.companyId));

const createQuestion = async (req, res) => R.created(res, await questionService.create(req.body));

const updateQuestion = async (req, res) => R.ok(res, await questionService.update(req.params.id, req.body));

const deleteQuestion = async (req, res) => R.ok(res, await questionService.remove(req.params.id));

// ── Quizzes ───────────────────────────────────────────────────────────────────
const getQuizzes = async (req, res) => R.ok(res, await quizService.list(req.user.id));

const startQuiz = async (req, res) => {
  const companyId = parseId(req.params.companyId);
  if (!companyId) return R.badRequest(res, "Invalid id");
  return R.ok(res, await quizService.start(req.user.id, companyId));
};

const saveAnswers = async (req, res) => {
  const sessionId = parseId(req.params.id);
  if (!sessionId) return R.badRequest(res, "Invalid id");
  if (!(await quizService.saveAnswers(req.user.id, sessionId, req.body?.answers)))
    return R.notFound(res, "This quiz is no longer open.");
  return R.ok(res, { saved: true });
};

const submitQuiz = async (req, res) => {
  const sessionId = parseId(req.params.id);
  if (!sessionId) return R.badRequest(res, "Invalid id");
  const attemptId = await quizService.submit(req.user.id, sessionId, req.body?.answers);
  if (!attemptId) return R.notFound(res, "Quiz not found.");
  return R.ok(res, await quizService.getReview(attemptId));
};

const getReview = async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return R.badRequest(res, "Invalid id");
  const review = await quizService.getReview(id);
  // Same answer for "missing" and "not yours", so ids cannot be probed.
  if (!review || !(await canAccessStudent(req.user, review.student_id)))
    return R.notFound(res, "No review is available for this quiz.");
  return R.ok(res, review);
};

const getAttempts = async (req, res) => {
  const studentId = Number(req.params.id);
  await quizService.finishExpired(studentId);
  const result = await InterviewModel.getAttemptsByStudent(studentId);
  return R.ok(res, result.rows);
};

// ── Feedback ──────────────────────────────────────────────────────────────────
const getFeedback = async (req, res, next) => {
  try {
    const result = await InterviewModel.getFeedbackForStudent(req.params.id);
    return R.ok(res, result.rows);
  } catch (err) {
    next(err);
  }
};

const saveFeedback = async (req, res, next) => {
  try {
    const { feedback_type, feedback_text } = readFields(req.body, {
      feedback_type: { label: "Type", max: 100, plain: true },
      feedback_text: { label: "Message", required: true, max: 5000 },
    });
    const mentor_id = req.user.id;
    const student_id = parseId(req.body.student_id);
    if (!student_id) return R.badRequest(res, "Choose a student.");
    if (!(await canAccessStudent(req.user, student_id)))
      return R.forbidden(res, "This student is not assigned to you");
    const result = await InterviewModel.saveFeedback(
      mentor_id,
      student_id,
      feedback_type || "General",
      feedback_text,
    );
    return R.created(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// ── Mentor ────────────────────────────────────────────────────────────────────
const getMentorOverview = async (req, res) => R.ok(res, await mentorService.getOverview(req.params.id));

// ── Admin — users ─────────────────────────────────────────────────────────────
const getUsers = async (req, res) => {
  const paging = parsePage(req.query);
  const role = ["student", "mentor", "admin"].includes(req.query.role) ? req.query.role : "";
  const result = await UserModel.getPage({ ...paging, role, search: text(req.query.search) });
  return R.ok(res, toPage(result.rows, paging));
};

const getSummary = async (_req, res) => R.ok(res, await adminService.getSummary());

const getPeople = async (_req, res) => R.ok(res, await adminService.getPeople());

// ── Admin — assignments  ─────────────────────────────────────────────────

const getAssignments = async (req, res) => {
  const paging = parsePage(req.query);
  const result = await InterviewModel.getAssignmentsPage(paging);
  return R.ok(res, toPage(result.rows, paging));
};

// POST /api/admin/assignments  {mentor_id, student_id}  →  save to DB
const createAssignment = async (req, res, next) => {
  try {
    const mentor_id = parseId(req.body?.mentor_id);
    const student_id = parseId(req.body?.student_id);
    if (!mentor_id || !student_id) return R.badRequest(res, "Choose a mentor and a student.");

    // Prevent duplicates
    const exists = await InterviewModel.checkAssignmentExists(
      mentor_id,
      student_id,
    );
    if (exists.rows.length > 0)
      return R.badRequest(
        res,
        "This student is already assigned to that mentor",
      );

    const result = await InterviewModel.assignStudentToMentor(mentor_id, student_id);
    if (!result.rows.length) return R.badRequest(res, "Choose an existing mentor and student");
    return R.created(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// DELETE /api/admin/assignments/:id  →  remove from DB
const deleteAssignment = async (req, res, next) => {
  try {
    const result = await InterviewModel.deleteAssignment(req.params.id);
    if (result.rows.length === 0)
      return R.notFound(res, "Assignment not found");
    return R.ok(res, { deleted: true, assignment_id: req.params.id });
  } catch (err) {
    next(err);
  }
};

// ── Bulk Register ─────────────────────────────────────────────────────────────
const bulkRegister = async (req, res, next) => {
  if (!req.file) return R.badRequest(res, "No CSV file uploaded");
  try {
    return R.created(res, await registerFromCsv(req.file.buffer));
  } catch (err) {
    next(err);
  }
};

// ── Get single user profile ───────────────────────────────────────────────────
const getUser = async (req, res, next) => {
  try {
    const result = await UserModel.findById(Number(req.params.id));
    if (!result.rows.length) return R.notFound(res, "User not found.");
    return R.ok(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// ── Update user profile name ──────────────────────────────────────────────────
const updateProfile = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, course, college, phone, city } = readFields(req.body, {
      name: { label: "Name", required: true, max: 200, plain: true },
      course: { label: "Course", max: 200, plain: true },
      college: { label: "College", max: 200, plain: true },
      phone: { label: "Phone", max: 30, pattern: /^[\d\s()+.-]+$/, hint: "can only have digits, spaces and + - ( )." },
      city: { label: "City", max: 150, plain: true },
    });
    const result = await UserModel.updateProfile(Number(id), name, course, college, phone, city);
    if (!result.rows.length) return R.notFound(res, "User not found.");
    return R.ok(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getQuestions,
  createQuestion,
  updateQuestion,
  deleteQuestion,
  getQuizzes,
  startQuiz,
  saveAnswers,
  submitQuiz,
  getReview,
  getAttempts,
  getFeedback,
  saveFeedback,
  getMentorOverview,
  getUsers,
  getSummary,
  getPeople,
  getAssignments,
  createAssignment,
  deleteAssignment,
  bulkRegister,
  updateProfile,
  getUser,
};
