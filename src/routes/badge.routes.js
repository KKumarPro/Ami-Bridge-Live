"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/badge.controller");
const { requireAuth, requireStudentAccess } = require("../middlewares/auth.middleware");

router.get("/student/:id/badges", requireAuth, requireStudentAccess, ctrl.getUserBadges);
router.get("/student/:id/badge-current", requireAuth, requireStudentAccess, ctrl.getCurrentBadge);

module.exports = router;
