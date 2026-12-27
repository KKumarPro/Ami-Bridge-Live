"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/interview.controller");
const { validateRegister } = require("../validators/auth.validator");
const authCtrl = require("../controllers/auth.controller");
const { idempotent } = require("../middlewares/idempotency.middleware");
const { requireFeature } = require("../services/feature.service");
const {
  validId,
  requireAuth,
  requireRole,
  requireSelf,
  requireStudentAccess,
} = require("../middlewares/auth.middleware");

const adminOnly = [requireAuth, requireRole("admin")];
const studentOnly = [requireAuth, requireRole("student")];

// Questions
router.get("/questions/:companyId", adminOnly, ctrl.getQuestions);
router.post("/questions", adminOnly, idempotent, ctrl.createQuestion);
router.put("/questions/:id", adminOnly, ctrl.updateQuestion);
router.delete("/questions/:id", adminOnly, ctrl.deleteQuestion);

// Quizzes. The right answers leave the server only in a review, after submission.
router.get("/quizzes", studentOnly, ctrl.getQuizzes);
router.post("/quizzes/:companyId/start", studentOnly, requireFeature("quizzes"), ctrl.startQuiz);
router.put("/quiz-sessions/:id", studentOnly, ctrl.saveAnswers);
router.post("/quiz-sessions/:id/submit", studentOnly, ctrl.submitQuiz);

// User profile — get and update
router.get("/users/:id", requireAuth, requireSelf(), ctrl.getUser);
router.put("/users/:id", requireAuth, requireSelf(), ctrl.updateProfile);

// Student attempts
router.get("/attempts/:id/review", requireAuth, ctrl.getReview);
router.get("/student/:id/attempts", requireAuth, requireStudentAccess, ctrl.getAttempts);

// Feedback
router.get("/student/:id/feedback", requireAuth, requireStudentAccess, ctrl.getFeedback);
router.post("/feedback", requireAuth, requireRole("mentor"), idempotent, ctrl.saveFeedback);

// Mentor — read assigned students
router.get("/mentor/:id/overview", requireAuth, requireRole("mentor", "admin"), requireSelf(), ctrl.getMentorOverview);

// Admin — users
router.get("/admin/summary", adminOnly, ctrl.getSummary);
router.get("/admin/people", adminOnly, ctrl.getPeople);
router.get("/admin/users", adminOnly, ctrl.getUsers);
router.post("/admin/users", adminOnly, idempotent, validateRegister, authCtrl.createUserAsAdmin);

// Admin — assignments
router.get("/admin/assignments", adminOnly, ctrl.getAssignments);
router.post("/admin/assignments", adminOnly, idempotent, ctrl.createAssignment);
router.delete("/admin/assignments/:id", adminOnly, (req, res, next) => validId(req, res, next, req.params.id), ctrl.deleteAssignment);

module.exports = router;
