"use strict";

const router = require("express").Router();
const ctrl   = require("../controllers/resume.controller");
const { uploadResume, uploadCsv } = require("../middlewares/upload.middleware");
const { rateLimit, byUser }       = require("../middlewares/rateLimit.middleware");
const { idempotent }              = require("../middlewares/idempotency.middleware");
const { requireFeature } = require("../services/feature.service");
const {
  requireAuth,
  requireRole,
  requireSelf,
  requireStudentAccess,
  requireResumeAccess,
} = require("../middlewares/auth.middleware");

const perMinute = (name, max) => rateLimit({ name, max, windowMs: 60_000, keyBy: byUser });

// ── Student routes ────────────────────────────────────────────────────────────
router.post(  "/student/:id/resumes", requireAuth, requireRole("student"), requireSelf(), requireFeature("resume_upload"), perMinute("resume-upload", 5), idempotent, uploadResume, ctrl.upload);
router.get(   "/student/:id/resumes", requireAuth, requireStudentAccess, ctrl.list);

// ── Per-resume routes ─────────────────────────────────────────────────────────
router.get(   "/resume/:resumeId/view",       requireAuth, requireResumeAccess, ctrl.view);
router.delete("/resume/:resumeId",            requireAuth, requireRole("student", "admin"), requireResumeAccess, ctrl.remove);
router.post(  "/resume/:resumeId/analyze",    requireAuth, requireResumeAccess, requireFeature("resume_analysis"), perMinute("resume-analyze", 10), ctrl.analyze);
router.get(   "/resume/:resumeId/ai-feedback",requireAuth, requireResumeAccess, ctrl.getAIFeedback);
router.post(  "/resume/:resumeId/mentor-ai-suggest", requireAuth, requireRole("mentor", "admin"), requireResumeAccess, requireFeature("ai_suggestions"), perMinute("mentor-suggest", 20), ctrl.mentorAISuggest);

// ── Mentor / Admin OCR ────────────────────────────────────────────────────────
router.get("/mentor/:id/resumes-ocr", requireAuth, requireRole("mentor", "admin"), requireSelf(), perMinute("ocr", 30), ctrl.mentorOCR);
router.get("/admin/resumes-ocr",      requireAuth, requireRole("admin"), perMinute("ocr", 30), ctrl.adminOCR);

// ── CSV Bulk Register ─────────────────────────────────────────────────────────
const interviewCtrl = require("../controllers/interview.controller");
router.post("/admin/bulk-register", requireAuth, requireRole("admin", "mentor"), perMinute("bulk-register", 5), uploadCsv, interviewCtrl.bulkRegister);

module.exports = router;
