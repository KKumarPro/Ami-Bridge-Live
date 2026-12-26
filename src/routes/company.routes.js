"use strict";

const router = require("express").Router();
const ctrl   = require("../controllers/company.controller");
const { validateCreateCompany } = require("../validators/company.validator");
const { requireAuth, requireRole } = require("../middlewares/auth.middleware");
const { idempotent } = require("../middlewares/idempotency.middleware");

router.get( "/companies",  requireAuth, ctrl.getAll);
router.post("/companies",  requireAuth, requireRole("admin"), idempotent, validateCreateCompany, ctrl.create);

module.exports = router;
