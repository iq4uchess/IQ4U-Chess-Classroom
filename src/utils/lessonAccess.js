import { lessonManifest } from "../lessons/manifest.js";

// Stable lesson-level authorization keys (never display labels).
export const APPROVED_LEVEL_IDS = ["beginner-1", "beginner-2", "intermediate-1", "intermediate-2", "advanced"];

// Canonical order ranges per level, mirroring src/pages/level.jsx LEVEL_FILTERS.
export function levelIdForOrder(order) {
  if (typeof order !== "number") return null;
  if (order >= 1 && order <= 12) return "beginner-1";
  if (order >= 13 && order <= 45) return "beginner-2";
  if (order >= 50 && order <= 85) return "intermediate-1";
  if (order >= 100 && order <= 135) return "advanced";
  return null;
}

// Resolve the canonical level for a lesson id from the lesson registry.
export function resolveLevelForLesson(lessonId) {
  if (typeof lessonId !== "string" || !lessonId) return null;
  const entry = lessonManifest.find((item) => item && item.id === lessonId);
  if (!entry || typeof entry.order !== "number") return null;
  return levelIdForOrder(entry.order);
}

// Confirm that a lesson genuinely belongs to the requested level (prevents URL manipulation).
export function validateLessonForLevel(lessonId, levelId) {
  return resolveLevelForLesson(lessonId) === levelId;
}

// Fail-closed lesson access resolution. Centralized authorization decision.
export function authorizeLessonAccess({ accountStatus, roles, permissions, levelId }) {
  if (accountStatus !== "active") {
    return { allowed: false, reason: "account-not-active" };
  }
  if (!roles || typeof roles !== "object") {
    return { allowed: false, reason: "authorization-unresolved" };
  }
  if (roles.platformAdmin === true) {
    return { allowed: true };
  }
  if (roles.teacher === true) {
    if (!APPROVED_LEVEL_IDS.includes(levelId)) {
      return { allowed: false, reason: "invalid-level" };
    }
    if (permissions && typeof permissions === "object" && permissions[levelId] === true) {
      return { allowed: true };
    }
    return { allowed: false, reason: "permission-denied" };
  }
  if (roles.student === true) {
    return { allowed: true };
  }
  return { allowed: false, reason: "unknown-role" };
}
