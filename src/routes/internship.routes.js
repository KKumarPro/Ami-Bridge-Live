"use strict";

const router = require("express").Router();
const ctrl = require("../controllers/internship.controller");
const { requireAuth, requireRole } = require("../middlewares/auth.middleware");

const canManage = [requireAuth, requireRole("mentor", "admin")];

router.get("/internships", requireAuth, ctrl.getAll);
router.post("/internships", canManage, ctrl.create);
router.put("/internships/:id", canManage, ctrl.update);
router.delete("/internships/:id", canManage, ctrl.remove);

module.exports = router;
