"use strict";

const BadgeModel = require("../models/badge.model");
const logger = require("../utils/logger");

// Badge IDs for auto-award logic
const BADGES = {
  PROFILE_STARTER: 1, // First profile view
  PROFILE_COMPLETE: 2, // Profile 50% complete
  RESUME_UPLOADED: 3, // First resume upload
  RESUME_SCORE_50: 4, // Resume score >= 50
  RESUME_SCORE_75: 5, // Resume score >= 75
  RESUME_SCORE_90: 6, // Resume score >= 90
  QUIZ_STARTER: 7, // First quiz attempt
  QUIZ_5_ATTEMPTS: 8, // 5 quiz attempts
  QUIZ_10_ATTEMPTS: 9, // 10 quiz attempts
  CONSISTENCY_7: 10, // 7-day streak
  CONSISTENCY_30: 11, // 30-day streak
  INTERVIEW_READY: 12, // Mentor assigned
};

/** Awards badges the user does not have yet. Never fails the action that earned them. */
const award = async (userId, badgeIds) => {
  if (!badgeIds.length) return;
  try {
    await BadgeModel.awardBadges(userId, badgeIds);
  } catch (err) {
    logger.error("[Badge] Award failed:", err.message);
  }
};

const awardResumeUploaded = (userId) => award(userId, [BADGES.RESUME_UPLOADED]);

const awardResumeScoreBadges = (userId, score) =>
  award(userId, [
    ...(score >= 50 ? [BADGES.RESUME_SCORE_50] : []),
    ...(score >= 75 ? [BADGES.RESUME_SCORE_75] : []),
    ...(score >= 90 ? [BADGES.RESUME_SCORE_90] : []),
  ]);

const awardQuizBadges = (userId, attempts) =>
  award(userId, [
    ...(attempts >= 1 ? [BADGES.QUIZ_STARTER] : []),
    ...(attempts >= 5 ? [BADGES.QUIZ_5_ATTEMPTS] : []),
    ...(attempts >= 10 ? [BADGES.QUIZ_10_ATTEMPTS] : []),
  ]);

const awardStreakBadges = (userId, streak) =>
  award(userId, [
    ...(streak >= 7 ? [BADGES.CONSISTENCY_7] : []),
    ...(streak >= 30 ? [BADGES.CONSISTENCY_30] : []),
  ]);

/**
 * Get all earned badges for a user
 */
const getUserBadges = async (userId) => {
  const result = await BadgeModel.getUserBadges(userId);
  return result.rows;
};

/**
 * Get current/latest badge
 */
const getCurrentBadge = async (userId) => {
  const result = await BadgeModel.getCurrentBadge(userId);
  return result.rows.length > 0 ? result.rows[0] : null;
};

module.exports = {
  awardResumeUploaded,
  awardResumeScoreBadges,
  awardQuizBadges,
  awardStreakBadges,
  getUserBadges,
  getCurrentBadge,
};
