"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/interview.controller");
const { validateRegister } = require("../validators/auth.validator");
const authCtrl = require("../controllers/auth.controller");
const {
  requireAuth,
  requireRole,
  requireSelf,
  requireStudentAccess,
} = require("../middlewares/auth.middleware");

const adminOnly = [requireAuth, requireRole("admin")];

// Questions
router.get("/questions/:companyId", requireAuth, ctrl.getQuestions);
router.post("/questions", adminOnly, ctrl.createQuestion);

// User profile — get and update
router.get("/users/:id", requireAuth, requireSelf(), ctrl.getUser);
router.put("/users/:id", requireAuth, requireSelf(), ctrl.updateProfile);

// Student attempts
router.post("/attempts", requireAuth, requireRole("student"), ctrl.saveAttempt);
router.get("/student/:id/attempts", requireAuth, requireStudentAccess, ctrl.getAttempts);

// Feedback
router.get("/student/:id/feedback", requireAuth, requireStudentAccess, ctrl.getFeedback);
router.post("/feedback", requireAuth, requireRole("mentor"), ctrl.saveFeedback);

// Mentor — read assigned students
router.get("/mentor/:id/students", requireAuth, requireRole("mentor", "admin"), requireSelf(), ctrl.getAssignedStudents);

// Admin — users
router.get("/admin/users", adminOnly, ctrl.getAllUsers);
router.post("/admin/users", adminOnly, validateRegister, authCtrl.createUserAsAdmin);

// Admin — assignments
router.get("/admin/assignments", adminOnly, ctrl.getAllAssignments);
router.post("/admin/assignments", adminOnly, ctrl.createAssignment);
router.delete("/admin/assignments/:id", adminOnly, ctrl.deleteAssignment);

module.exports = router;
