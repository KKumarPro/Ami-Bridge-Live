"use strict";

const resumeService = require("../services/resume.service");
const { parsePage } = require("../utils/pagination");
const R = require("../utils/response");

// ── Student ──────────────────────────────────────────────────────────────────

const upload = async (req, res, next) => {
  try {
    if (!req.file) return R.badRequest(res, "No file uploaded");
    // The name and type come from the browser and can be faked; the content can't.
    if (!req.file.buffer.subarray(0, 1024).includes("%PDF-")) {
      return R.badRequest(res, "Only PDF files are accepted.");
    }
    // A CV has no use for these: they start programs, run code or carry other files
    if (/\/(Launch|JavaScript|JS|EmbeddedFile|RichMedia)\b/.test(req.file.buffer.toString("latin1"))) {
      return R.badRequest(res, "This PDF contains scripts or attached files. Please export your CV as a plain PDF and try again.");
    }
    req.file.mimetype = "application/pdf";
    req.file.originalname = req.file.originalname.replace(/[<>"'`\\\r\n]/g, "_");

    // Upload is intentionally save-only; AI runs via /resume/:id/analyze
    const resume = await resumeService.uploadResume(
      req.file,
      req.params.id,
      req.body?.target_role,
    );

    return R.created(res, resume);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const list = async (req, res, next) => {
  try {
    const resumes = await resumeService.listResumes(req.params.id);
    return R.ok(res, resumes);
  } catch (err) {
    next(err);
  }
};

const view = async (req, res, next) => {
  try {
    const { buffer, name, type } = await resumeService.getResumeFile(
      req.params.resumeId,
    );
    // Never serve an uploaded file as a type the browser would run, such as HTML
    const isPdf = !type || type === "application/pdf";
    res.type(isPdf ? "application/pdf" : "application/octet-stream");
    res.set("X-Content-Type-Options", "nosniff");
    res.set(
      "Content-Disposition",
      `${isPdf ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name || "resume.pdf")}`,
    );
    res.setHeader("Content-Length", buffer.length);
    return res.end(buffer);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const remove = async (req, res, next) => {
  try {
    await resumeService.deleteResume(req.params.resumeId);
    return R.ok(res, { success: true });
  } catch (err) {
    next(err);
  }
};

const analyze = async (req, res, next) => {
  try {
    const job = await resumeService.requestAnalysis(req.params.resumeId, req.body?.target_role);
    return res.status(202).json(job);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const getAIFeedback = async (req, res, next) => {
  try {
    const feedback = await resumeService.getAIFeedback(req.params.resumeId);
    return R.ok(res, feedback);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

// ── Mentor ───────────────────────────────────────────────────────────────────

const mentorAISuggest = async (req, res, next) => {
  try {
    const suggestion = await resumeService.getMentorAISuggestion(
      req.params.resumeId,
      req.user.name,
      req.body.focus_area,
    );
    return R.ok(res, { suggestion });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

const mentorOCR = async (req, res) =>
  R.ok(res, await resumeService.getAnalysedResumes(Number(req.params.id), parsePage(req.query)));

// ── Admin ────────────────────────────────────────────────────────────────────

const adminOCR = async (req, res) =>
  R.ok(res, await resumeService.getAnalysedResumes(null, parsePage(req.query)));

module.exports = {
  upload,
  list,
  view,
  remove,
  analyze,
  getAIFeedback,
  mentorAISuggest,
  mentorOCR,
  adminOCR,
};
