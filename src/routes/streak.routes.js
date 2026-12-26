"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/streak.controller");
const { requireAuth, requireSelf, requireStudentAccess } = require("../middlewares/auth.middleware");

router.get("/student/:id/streak", requireAuth, requireStudentAccess, ctrl.getStreak);
router.post("/student/:id/streak", requireAuth, requireSelf({ adminAllowed: false }), ctrl.updateStreak);

module.exports = router;
