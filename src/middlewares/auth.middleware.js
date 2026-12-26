"use strict";

const UserModel = require("../models/user.model");
const InterviewModel = require("../models/interview.model");
const ResumeModel = require("../models/resume.model");
const { readSession, endSession, passwordFingerprint } = require("../utils/session");
const { badRequest, unauthorized, forbidden, notFound } = require("../utils/response");

const parseId = (value) => (/^[1-9]\d{0,9}$/.test(String(value)) ? Number(value) : null);

/**
 * Requires a valid session cookie and sets req.user from the database, so role
 * changes and deleted accounts take effect immediately.
 */
const requireAuth = async (req, res, next) => {
  const session = readSession(req);
  if (!session) return unauthorized(res, "Please sign in.");

  const result = await UserModel.findForSession(session.userId);
  const user = result.rows[0];
  if (!user || passwordFingerprint(user.password) !== session.pwf) {
    endSession(res);
    return unauthorized(res, "Your session has expired. Please sign in again.");
  }

  req.user = { id: Number(user.id), name: user.name, role: user.role };
  next();
};

/** Allows only the given roles. Use after requireAuth. */
const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return forbidden(res, `Access restricted to: ${roles.join(", ")}`);
  }
  next();
};

/** :id must be the signed-in user. Admins are also allowed unless adminAllowed is false. */
const requireSelf = ({ adminAllowed = true } = {}) => (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return badRequest(res, "Invalid id");
  if (id === req.user.id || (adminAllowed && req.user.role === "admin")) return next();
  return forbidden(res);
};

const canAccessStudent = async (user, studentId) => {
  if (user.role === "admin") return true;
  if (user.role === "student") return user.id === studentId;
  if (user.role === "mentor") {
    const result = await InterviewModel.checkAssignmentExists(user.id, studentId);
    return result.rows.length > 0;
  }
  return false;
};

/** :id must be a student the signed-in user may see: themselves, their mentee, or any for admins. */
const requireStudentAccess = async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return badRequest(res, "Invalid id");
  if (!(await canAccessStudent(req.user, id))) return forbidden(res);
  next();
};

/** Same rule, applied to the owner of :resumeId. */
const requireResumeAccess = async (req, res, next) => {
  const id = parseId(req.params.resumeId);
  if (!id) return badRequest(res, "Invalid id");
  const result = await ResumeModel.findOwner(id);
  const owner = result.rows[0];
  // Same answer for "missing" and "not yours", so ids cannot be probed.
  if (!owner || !(await canAccessStudent(req.user, Number(owner.student_id)))) {
    return notFound(res, "Resume not found");
  }
  next();
};

module.exports = {
  parseId,
  canAccessStudent,
  requireAuth,
  requireRole,
  requireSelf,
  requireStudentAccess,
  requireResumeAccess,
};
