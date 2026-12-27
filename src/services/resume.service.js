"use strict";

const ResumeModel = require("../models/resume.model");
const analysis = require("./analysis.service");
const badgeService = require("./badge.service");
const { generateMentorSuggestion } = require("./ai.service");
const storage = require("./storage.service");
const { runInBackground } = require("../utils/background");
const { toPage } = require("../utils/pagination");

function normalizeTargetRole(targetRole) {
  const role = String(targetRole || "").trim().replace(/\s+/g, " ");
  if (!role) return "Web Developer";
  return role.length > 120 ? role.slice(0, 120) : role;
}

const MAX_RESUMES = 20;

// ── Upload ───────────────────────────────────────────────────────────────────
const uploadResume = async (file, studentId, targetRole) => {
  const normalizedRole = normalizeTargetRole(targetRole);

  if ((await ResumeModel.countByStudent(studentId)).rows[0].count >= MAX_RESUMES) {
    throw Object.assign(new Error(`You can keep ${MAX_RESUMES} resumes. Delete an old one first.`), { status: 400 });
  }

  // 1. The PDF goes to the file store, or into the database when there is none
  const fileKey = storage.enabled() ? await storage.save(file.buffer, studentId) : null;
  const fileData = fileKey ? null : file.buffer.toString("base64");

  // 2. Save first, analyze after upload from the dedicated endpoint.
  // This keeps upload fast and prevents client-side upload timeouts
  // for scanned/image-based PDFs that need slower vision models.
  let result;
  try {
    result = await ResumeModel.create(studentId, file.originalname.slice(-255), fileKey, fileData, file.mimetype, normalizedRole);
  } catch (err) {
    if (fileKey) await storage.remove(fileKey).catch(() => {}); // no file without its resume
    throw err;
  }

  await badgeService.awardResumeUploaded(studentId);

  // Return newly created resume with null score (pending analysis).
  return {
    ...result.rows[0],
    target_role: normalizedRole,
    gemini_score: null,
  };
};

// ── List ─────────────────────────────────────────────────────────────────────
const listResumes = async (studentId) => {
  const result = await ResumeModel.findByStudent(studentId);
  return result.rows.map((row) => {
    let parsed = null;
    if (row.gemini_feedback) {
      try {
        parsed = JSON.parse(row.gemini_feedback);
      } catch (_) {}
    }
    return {
      ...row,
      target_role: normalizeTargetRole(parsed?.target_role || row.target_role),
      ats_score:
        typeof parsed?.ats_score === "number" ? parsed.ats_score : null,
    };
  });
};

// ── View (stream) ────────────────────────────────────────────────────────────
const getResumeFile = async (resumeId) => {
  const result = await ResumeModel.findFileById(resumeId);
  if (result.rows.length === 0) {
    const err = new Error("Resume not found");
    err.status = 404;
    throw err;
  }
  const { resume_name, file_data, file_key, file_type } = result.rows[0];
  if (!file_data && !file_key) {
    const err = new Error("Resume file not available");
    err.status = 404;
    throw err;
  }
  return {
    buffer: file_key ? await storage.read(file_key) : Buffer.from(file_data, "base64"),
    name: resume_name,
    type: file_type,
  };
};

// ── Delete ───────────────────────────────────────────────────────────────────
const deleteResume = async (resumeId) => {
  const fileKey = (await ResumeModel.delete(resumeId)).rows[0]?.file_key;
  if (fileKey) runInBackground("resume file removal", () => storage.remove(fileKey));
};

// ── AI Analysis ──────────────────────────────────────────────────────────────
const parseFeedback = (json) => {
  try {
    return json ? JSON.parse(json) : {};
  } catch (_) {
    return {};
  }
};

/** Queues the analysis. The page then asks getAIFeedback until it is finished. */
const requestAnalysis = async (resumeId, targetRole) => {
  const role = String(targetRole || "").trim() ? normalizeTargetRole(targetRole) : null;
  if (!(await analysis.request(resumeId, role))) {
    const err = new Error("Resume file not found. Please re-upload.");
    err.status = 400;
    throw err;
  }
  return { status: "queued" };
};

const getAIFeedback = async (resumeId) => {
  const result = await ResumeModel.getAIFeedback(resumeId);
  if (result.rows.length === 0) {
    const err = new Error("Resume not found");
    err.status = 404;
    throw err;
  }
  const row = result.rows[0];
  const status = analysis.publicStatus(row);
  if (status === "queued" || status === "running") {
    analysis.drainInBackground(); // continues the work if the instance doing it was stopped
    return { status };
  }
  if (status !== "done") return { status, message: row.analysis_error };
  return {
    status,
    ...parseFeedback(row.gemini_feedback),
    score: row.gemini_score,
    target_role: normalizeTargetRole(row.target_role),
  };
};

// ── Mentor AI Suggest ────────────────────────────────────────────────────────
const getMentorAISuggestion = async (resumeId, mentorName, focusArea) => {
  const { name, gemini_feedback } = (await ResumeModel.findForSuggestion(resumeId)).rows[0];
  const { summary, strengths, improvements } = parseFeedback(gemini_feedback);
  const review = summary ? { summary, strengths, improvements } : null;
  return generateMentorSuggestion(mentorName, name, focusArea, review);
};

// ── Analysed resumes for mentors and admins ──────────────────────────────────
/** Shows what is ready now. Anything not analysed yet is queued and counted in pending. */
const getAnalysedResumes = async (mentorId, paging) => {
  await analysis.queueMissing(mentorId);
  const result = await ResumeModel.getAnalysisPage({ mentorId, ...paging });
  const pending = result.rows[0]?.pending ?? 0;
  if (pending) analysis.drainInBackground();

  const { items, ...rest } = toPage(result.rows, paging);
  return {
    ...rest,
    pending,
    items: items.map(({ gemini_feedback, pending: _pending, ...row }) => ({
      ...parseFeedback(gemini_feedback),
      ...row,
      target_role: normalizeTargetRole(row.target_role),
    })),
  };
};

module.exports = {
  uploadResume,
  listResumes,
  getResumeFile,
  deleteResume,
  requestAnalysis,
  getAIFeedback,
  getMentorAISuggestion,
  getAnalysedResumes,
};
