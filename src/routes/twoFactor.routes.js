"use strict";

const router = require("express").Router();
const twoFactor = require("../services/twoFactor.service");
const session = require("../services/session.service");
const { requireAuth, requireRole, parseId } = require("../middlewares/auth.middleware");
const { rateLimit, byUser } = require("../middlewares/rateLimit.middleware");
const logger = require("../utils/logger");
const R = require("../utils/response");

// One limit for all three, because each of them checks a password or a code
const limited = [requireAuth, rateLimit({ name: "two-factor", max: 10, windowMs: 15 * 60_000, keyBy: byUser })];

router.get("/two-factor", requireAuth, async (req, res) => R.ok(res, await twoFactor.getStatus(req.user.id)));

router.post("/two-factor/setup", limited, async (req, res) => R.ok(res, await twoFactor.setUp(req.user.id, req.body?.password)));

router.post("/two-factor/enable", limited, async (req, res) => {
  const codes = await twoFactor.enable(req.user.id, req.body?.code);
  await session.endAll(req.user.id, req); // other browsers signed in without a code
  return R.ok(res, codes);
});

router.post("/two-factor/disable", limited, async (req, res) => {
  await twoFactor.disable(req.user.id, req.body?.password, req.body?.code);
  return R.ok(res, { enabled: false });
});

// For someone who lost both the phone and the recovery codes
router.delete("/admin/users/:id/two-factor", requireAuth, requireRole("admin"), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return R.badRequest(res, "Invalid id");
  if (id === req.user.id) return R.badRequest(res, "Turn off your own two-step sign-in in My Profile.");
  if (!(await twoFactor.remove(id))) return R.notFound(res, "Two-step sign-in is not on for this user.");
  logger.info("[2FA] Reset by admin", { userId: id, adminId: req.user.id });
  return R.ok(res, { enabled: false });
});

module.exports = router;
