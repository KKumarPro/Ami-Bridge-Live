"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/interview.controller");
const { validateRegister } = require("../validators/auth.validator");
const authCtrl = require("../controllers/auth.controller");
const { idempotent } = require("../middlewares/idempotency.middleware");
const {
  requireAuth,
  requireRole,
  requireSelf,
  requireStudentAccess,
} = require("../middlewares/auth.middleware");

const adminOnly = [requireAuth, requireRole("admin")];

// Questions
router.get("/questions/:companyId", requireAuth, ctrl.getQuestions);
router.post("/questions", adminOnly, idempotent, ctrl.createQuestion);

// User profile — get and update
router.get("/users/:id", requireAuth, requireSelf(), ctrl.getUser);
router.put("/users/:id", requireAuth, requireSelf(), ctrl.updateProfile);

// Student attempts
router.post("/attempts", requireAuth, requireRole("student"), idempotent, ctrl.saveAttempt);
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
router.delete("/admin/assignments/:id", adminOnly, ctrl.deleteAssignment);

module.exports = router;
