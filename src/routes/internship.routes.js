"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/internship.controller");
const { requireAuth, requireRole, validId } = require("../middlewares/auth.middleware");
const { requireFeature } = require("../services/feature.service");
const { idempotent } = require("../middlewares/idempotency.middleware");

router.param("id", validId);
const canManage = [requireAuth, requireRole("mentor", "admin")];
const whenOnForStudents = (req, res, next) =>
  req.user.role === "student" ? requireFeature("internships")(req, res, next) : next();

router.get("/internships", requireAuth, whenOnForStudents, ctrl.getAll);
router.post("/internships", canManage, idempotent, ctrl.create);
router.put("/internships/:id", canManage, ctrl.update);
router.delete("/internships/:id", canManage, ctrl.remove);

module.exports = router;
