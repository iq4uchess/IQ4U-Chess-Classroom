import { HttpsError } from "firebase-functions/v2/https";
import { db, sha256, requireRole, requireAnyRole } from "./shared.js";
import {
  eligibleAtFromVerifiedTimestamp,
  lifecycleGenerationFor,
  expiryQueueKey,
  canonicalPath,
  RETENTION_CATEGORIES,
  contextFor,
  expiryQueueEntryFor,
  roomLifecycleActivityAt,
  roomLifecycleExpiryAt,
  isRetentionEmergencyDisabled,
} from "./rtdbRetention.js";
import {
  isBoundedSavedPlayGame, isBoundedTacticsReview, isBoundedPlayInvitation, isBoundedChallenge,
  isBoundedBoardAnnotation, isShellSavedRecord
} from "./retentionSchemas.js";
import {
  permanentlyDeleteClosedInvitation, permanentlyDeleteClosedChallenge,
  permanentlyDeleteClosedRoomAnnotation, permanentlyDeleteInactiveStudentAnnotation,
  permanentlyDeleteSavedGame, permanentlyDeleteLocalGame, permanentlyDeleteRetiredRoomHistory,
  permanentlyDeleteExpiredRoomActivity, permanentlyDeleteExpiredRoomLink,
  permanentlyDeleteTacticsReview
} from "./rtdbRetentionCleanup.js";

// Manual RTDB cleanup — Phase 2 backend eligibility engine and read-only preview.
// Owner-controlled manual cleanup facility inside the Authorization Admin page.
// No deletion occurs in this module; deletion is Phase 3 (rtdbManualCleanup execution).

export const MANUAL_CLEANUP_HOUR_OPTIONS = Object.freeze([1, 5, 12, 24, 48, 72]);
export const MANUAL_CLEANUP_DEFAULT_HOURS = 48;
export const MANUAL_CLEANUP_HOURS_MS = (hours) => Math.max(1, Number(hours || 0)) * 60 * 60 * 1000;

// Server-side allowlist of temporary categories eligible for manual cleanup.
// Unknown categories are protected by default. Never generic root-level deletion.
export const MANUAL_CLEANUP_CATEGORIES = Object.freeze([
  "playInvites", "challenges", "localGames", "savedPlayGames",
  "studentAnnotations", "roomAnnotations", "roomHistory", "roomLifecycle", "roomLinks", "tacticsReview"
]);

// Bounded discovery budgets to avoid full database downloads / 504 timeouts.
export const MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY = 25;
export const MANUAL_PREVIEW_PAGE_SIZE = 100;
export const MANUAL_PREVIEW_MAX_CANDIDATES = 2_000;
export const MANUAL_PREVIEW_EXECUTION_BUDGET_MS = 240_000;

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const INVITE_RE = /^i_[a-f0-9]{30}$/;
const TERMINAL_INVITE_STATES = new Set(["cancelled", "declined", "expired"]);
const TERMINAL_CHALLENGE_STATES = new Set(["accepted", "cancelled", "declined", "expired", "rejected"]);
const RETIRED_ROOM_STATES = new Set(["cancelled", "expired", "rejected"]);
const ROOM_HISTORY_TERMINAL_STATES = new Set([...RETIRED_ROOM_STATES, "ended"]);

function isValidHours(hours) {
  return Number.isInteger(hours) && MANUAL_CLEANUP_HOUR_OPTIONS.includes(hours);
}

export function validateManualCleanupHours(hours) {
  if (!isValidHours(hours)) {
    throw new Error(`Invalid cleanup age. Allowed: ${MANUAL_CLEANUP_HOUR_OPTIONS.join(", ")} hours.`);
  }
  return hours;
}

export function computeManualCutoff(serverNowMs, selectedHours) {
  const now = Number.isSafeInteger(serverNowMs) && serverNowMs > 0 ? serverNowMs : Date.now();
  validateManualCleanupHours(selectedHours);
  return { now, cutoff: now - MANUAL_CLEANUP_HOURS_MS(selectedHours), selectedHours: Number(selectedHours) };
}

/** Trusted server time. Cloud Function runs on the server; Date.now() here is server clock. */
export function getTrustedServerTime() {
  return Date.now();
}

function validTs(value) {
  const ts = Number(value);
  return Number.isSafeInteger(ts) && ts > 0 ? ts : null;
}

function byteLen(value) { return Buffer.byteLength(JSON.stringify(value), "utf8"); }

/* ========================= per-category trusted timestamps & eligibility ========================= */

/** Returns { timestamp, kind } where kind is one of: created, completed, ended, activity, retired, expiry. */
function trustedTimestampFor(category, record, context = {}) {
  switch (category) {
    case "playInvites": {
      const status = record?.status;
      if (TERMINAL_INVITE_STATES.has(status)) {
        const t = validTs(record[`${status}At`]);
        if (t) return { timestamp: t, kind: "terminal" };
      }
      if (status === "pending") {
        const t = validTs(record?.createdAt);
        if (t) return { timestamp: t, kind: "created" };
        const t2 = validTs(record?.expiresAt);
        if (t2) return { timestamp: t2, kind: "expiry" };
      }
      return { timestamp: null, kind: null };
    }
    case "challenges": {
      const status = record?.status;
      if (TERMINAL_CHALLENGE_STATES.has(status)) {
        const t = validTs(record[`${status}At`]);
        if (t) return { timestamp: t, kind: "terminal" };
      }
      if (record?.status === "pending") {
        const t = validTs(record?.createdAt) || validTs(record?.expiresAt);
        if (t) return { timestamp: t, kind: "created" };
      }
      return { timestamp: null, kind: null };
    }
    case "localGames": {
      const meta = record?.meta || {};
      if (meta.status === "ended") {
        const t = validTs(meta.retentionCompletedAt) || validTs(meta.lastActivityAt);
        if (t) return { timestamp: t, kind: "completed" };
      }
      const t = validTs(meta.lastActivityAt);
      if (t) return { timestamp: t, kind: "activity" };
      const t2 = validTs(meta.retentionMigrationAt);
      if (t2) return { timestamp: t2, kind: "completed" };
      return { timestamp: null, kind: null };
    }
    case "savedPlayGames": {
      const t = validTs(record?.completedAt) || validTs(record?.retentionLifecycleAt) || validTs(record?.leftAt) || validTs(record?.updatedAt);
      if (t) return { timestamp: t, kind: record?.finished === true ? "completed" : "activity" };
      return { timestamp: null, kind: null };
    }
    case "studentAnnotations": {
      const t = validTs(record?.updatedAt);
      if (t) return { timestamp: t, kind: "activity" };
      return { timestamp: null, kind: null };
    }
    case "roomAnnotations": {
      const t = validTs(record?.updatedAt);
      if (t) return { timestamp: t, kind: "activity" };
      return { timestamp: null, kind: null };
    }
    case "roomHistory": {
      const t = validTs(record?.retiredAt);
      if (t) return { timestamp: t, kind: "retired" };
      return { timestamp: null, kind: null };
    }
    case "roomLifecycle": {
      const activity = roomLifecycleActivityAt(record);
      const created = validTs(record?.meta?.createdAt);
      const t = activity || created;
      if (t) return { timestamp: t, kind: activity ? "activity" : "created" };
      return { timestamp: null, kind: null };
    }
    case "roomLinks": {
      const t = validTs(record?.expiresAt);
      if (t) return { timestamp: t, kind: "expiry" };
      return { timestamp: null, kind: null };
    }
    case "tacticsReview": {
      const t = validTs(record?.retentionLifecycleAt) || validTs(record?.completedAt) || validTs(record?.updatedAt);
      if (t) return { timestamp: t, kind: "completed" };
      return { timestamp: null, kind: null };
    }
    default:
      return { timestamp: null, kind: null };
  }
}

/** Protection evaluation: returns { protected, reason } when a record must not be deleted. */
async function evaluateProtections({ database, category, record, ownerUid, identity, now, context }) {
  switch (category) {
    case "localGames": {
      const uid = ownerUid;
      const gameId = identity;
      const path = `users/${uid}/playTraining/localGames/${gameId}`;
      // Never delete an active local game on age alone.
      if (record?.meta?.status === "active") return { protected: true, reason: "active-local-game" };
      // Active sessions marker -> protected.
      const sessionsSnap = await database.ref(`${path}/activeSessions`).orderByKey().limitToFirst(1).get();
      if (sessionsSnap.exists()) return { protected: true, reason: "active-session-present" };
      // Current ownership pointer -> protected.
      const indexSnap = await database.ref(`users/${uid}/playTraining/index`).get();
      if (indexSnap.exists() && indexSnap.val()?.currentLocalGameId === gameId) {
        return { protected: true, reason: "current-ownership-pointer" };
      }
      // Fresh owner presence -> protected.
      const presence = (await database.ref(`presence/${uid}`).get()).val();
      const fresh = freshPresenceValue(presence, now);
      if (fresh) return { protected: true, reason: "owner-fresh-presence" };
      return { protected: false, reason: null };
    }
    case "savedPlayGames": {
      const uid = ownerUid;
      const gameId = identity;
      // Never delete an active saved play game on age alone (even if owner is offline).
      if (record?.status === "active" || (record?.finished !== true && record?.status !== "left")) {
        return { protected: true, reason: "active-saved-game" };
      }
      const snapshot = (await database.ref(`liveBoards/${uid}/savedPlay`).get()).val();
      if (snapshot && snapshot.gameId === gameId && ["active", "left"].includes(snapshot.status) && snapshot.finished !== true) {
        return { protected: true, reason: "matching-savedPlay-snapshot-present" };
      }
      const presence = (await database.ref(`presence/${uid}`).get()).val();
      if (freshPresenceValue(presence, now)) return { protected: true, reason: "owner-fresh-presence" };
      return { protected: false, reason: null };
    }
    case "roomLifecycle": {
      const roomId = identity;
      const room = record;
      if (room?.pendingEvent) return { protected: true, reason: "room-pending-event" };
      if (room?.status === "active" && await roomHasFreshParticipantConnection(database, room, now)) {
        return { protected: true, reason: "active-participant-online" };
      }
      return { protected: false, reason: null };
    }
    case "roomAnnotations": {
      const roomId = identity;
      const roomRetiredAt = context && context.roomRetiredAt;
      if (!validTs(roomRetiredAt)) return { protected: true, reason: "room-not-retired" };
      return { protected: false, reason: null };
    }
    case "roomHistory": {
      const roomId = identity;
      if (!ROOM_HISTORY_TERMINAL_STATES.has(record?.status)) return { protected: true, reason: "room-not-terminal" };
      return { protected: false, reason: null };
    }
    case "roomLinks": {
      // Only expired links eligible; freshness handled by timestamp check.
      return { protected: false, reason: null };
    }
    case "playInvites":
    case "challenges":
    case "studentAnnotations":
    case "tacticsReview":
      return { protected: false, reason: null };
    default:
      return { protected: true, reason: "category-not-allowlisted" };
  }
}

function freshPresenceValue(presence, now) {
  const connectionFresh = Object.values(presence?.connections || {}).some((connection) => {
    const lastActive = validTs(connection?.lastActive ?? connection?.lastActiveAt);
    return connection?.online !== false && lastActive !== null
      && lastActive <= now && now - lastActive <= 90_000;
  });
  if (connectionFresh) return true;
  const own = validTs(presence?.lastActive ?? presence?.lastActiveAt);
  return presence?.online === true && own !== null && own <= now && now - own <= 90_000;
}

async function roomHasFreshParticipantConnection(database, room, now) {
  const participantUids = Object.keys(room?.participants || {}).filter((uid) => UID_RE.test(uid));
  if (!participantUids.length) return false;
  const rows = await Promise.all(participantUids.map(async (uid) => {
    const presence = (await database.ref(`presence/${uid}`).get()).val();
    const connectionRows = Object.values(presence?.connections || {});
    return connectionRows.some((connection) => {
      const lastActive = Number(connection?.lastActive);
      return connection?.online !== false && Number.isSafeInteger(lastActive)
        && lastActive > 0 && lastActive <= now && now - lastActive <= 90_000;
    }) || (presence?.online === true && Number.isSafeInteger(Number(presence.lastActive))
      && now - Number(presence.lastActive) <= 90_000);
  }));
  return rows.some(Boolean);
}

/* ========================= bounded canonical discovery ========================= */

async function pageChildren(database, path, { cursorKey = null, pageSize = MANUAL_PREVIEW_PAGE_SIZE, startAtCursor = false } = {}) {
  let query = database.ref(path);
  if (typeof query.orderByKey === "function") query = query.orderByKey();
  if (cursorKey) {
    if (startAtCursor && typeof query.startAt === "function") query = query.startAt(cursorKey);
    else if (typeof query.startAfter === "function") query = query.startAfter(cursorKey);
  }
  if (typeof query.limitToFirst === "function") query = query.limitToFirst(pageSize);
  const snap = await query.get();
  const entries = [];
  if (snap && typeof snap.forEach === "function") {
    snap.forEach((child) => { entries.push([child.key, child.val()]); });
  } else {
    for (const [key, value] of Object.entries(snap?.val?.() || {})) entries.push([key, value]);
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (!cursorKey) return entries;
  return startAtCursor
    ? entries.filter(([key]) => key >= cursorKey)
    : entries.filter(([key]) => key > cursorKey);
}

function isTwoLevel(category) {
  return ["challenges", "localGames", "savedPlayGames", "tacticsReview"].includes(category);
}

function parentPath(category) {
  switch (category) {
    case "playInvites": return "playInvites";
    case "challenges": return "challenges";
    case "localGames": return "users";
    case "savedPlayGames": return "liveBoards";
    case "studentAnnotations": return "boardAnnotations/students";
    case "roomAnnotations": return "boardAnnotations/rooms";
    case "roomHistory": return "retentionFences/roomHistory";
    case "roomLifecycle": return "rooms";
    case "roomLinks": return "roomLinks";
    case "tacticsReview": return "users";
    default: return null;
  }
}

function childGetter(category) {
  switch (category) {
    case "challenges": return (v) => (v && typeof v === "object" ? v : {});
    case "localGames": return (v) => (v?.playTraining?.localGames || {});
    case "savedPlayGames": return (v) => (v?.savedPlayGames || {});
    case "tacticsReview": return (v) => (v?.tacticsReview || {});
    default: return () => ({});
  }
}

function ownerUidFor(category, ownerKey, childKeyOrRecord, recordArg) {
  switch (category) {
    case "challenges": return ownerKey;
    case "localGames": return ownerKey;
    case "savedPlayGames": return ownerKey;
    case "tacticsReview": return ownerKey;
    case "studentAnnotations": return childKeyOrRecord || null;
    default: return null;
  }
}

function identityFor(category, ownerKey, childKey, record) {
  switch (category) {
    case "challenges": return childKey;
    case "localGames": return childKey;
    case "savedPlayGames": return childKey;
    case "tacticsReview": return childKey;
    case "studentAnnotations": return childKey;
    case "roomAnnotations": return childKey;
    case "roomHistory": return childKey;
    case "roomLifecycle": return childKey;
    case "roomLinks": return childKey;
    case "playInvites": return childKey;
    default: return childKey;
  }
}

function dedupeKey(category, ownerUid, identity) {
  return `${category}:${ownerUid || ""}:${identity || ""}`;
}

/** Hybrid candidate discovery: expiry queue + bounded canonical record scan. */
export async function discoverManualCleanupCandidates({ database = db(), now = Date.now(), cutoff, selectedHours, maxPages = MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, excludeKeys = null } = {}) {
  const started = Date.now();
  const categories = {};
  let totalInspected = 0;
  let totalCandidates = 0;
  let truncated = false;
  let remainingBudget = MANUAL_PREVIEW_MAX_CANDIDATES;

  for (const category of MANUAL_CLEANUP_CATEGORIES) {
    const catResult = { inspected: 0, candidates: [], truncated: false, staleQueue: 0 };
    const seen = new Set(excludeKeys || []);

    // 1) Expiry queue entries (bounded, indexed by expiresAt) — hydrate from canonical path and dedupe.
    try {
      const queueRef = database.ref("expiryQueue").orderByChild("expiresAt").startAt(1).endAt(now).limitToFirst(MANUAL_PREVIEW_PAGE_SIZE * 2);
      const queueSnap = await queueRef.get();
      const queueRows = [];
      queueSnap.forEach((child) => {
        const value = child.val();
        if (!value || value.category !== category) return;
        queueRows.push([child.key, value]);
      });
      for (const [queueKey, value] of queueRows) {
        if (remainingBudget <= 0 || Date.now() - started >= MANUAL_PREVIEW_EXECUTION_BUDGET_MS) {
          catResult.truncated = true;
          truncated = true;
          break;
        }
        const identity = value.identity;
        const ownerUid = value.ownerUid || null;
        if (!SAFE_ID_RE.test(identity || "")) {
          catResult.staleQueue += 1;
          continue;
        }
        const dKey = dedupeKey(category, ownerUid, identity);
        if (seen.has(dKey)) continue;
        seen.add(dKey);
        remainingBudget -= 1;
        catResult.inspected += 1;
        totalInspected += 1;
        const cPath = canonicalPath(category, identity, ownerUid);
        const canonicalSnap = cPath ? await database.ref(cPath).get().catch(() => null) : null;
        if (!canonicalSnap || !canonicalSnap.exists()) {
          catResult.staleQueue += 1;
          continue;
        }
        const record = canonicalSnap.val();
        const context = await contextFor(database, category, record, identity, ownerUid).catch(() => ({}));
        catResult.candidates.push({ source: "queue", key: queueKey, category, identity, ownerUid, record, queueKey, context });
        totalCandidates += 1;
      }
    } catch { /* queue read failure: continue with canonical scan */ }

    // 2) Bounded canonical record discovery (handles missing / manual-threshold records).
    const pPath = parentPath(category);
    if (pPath && remainingBudget > 0 && Date.now() - started < MANUAL_PREVIEW_EXECUTION_BUDGET_MS) {
      let cursor = null;
      let pages = 0;
      let active = true;
      while (active && pages < maxPages && remainingBudget > 0 && Date.now() - started < MANUAL_PREVIEW_EXECUTION_BUDGET_MS) {
        pages += 1;
        let stopped = false;
        if (isTwoLevel(category)) {
          const owners = await pageChildren(database, pPath, { cursorKey: cursor, pageSize: 25, startAtCursor: false });
          const ownerExhausted = owners.length < 25;
          outer: for (const [ownerKey, ownerValue] of owners) {
            if (remainingBudget <= 0) { stopped = true; break; }
            if (Date.now() - started >= MANUAL_PREVIEW_EXECUTION_BUDGET_MS) { stopped = true; break; }
            const children = childGetter(category)(ownerValue);
            const childIds = Object.keys(children || {}).sort();
            for (const childId of childIds) {
              if (remainingBudget <= 0) { stopped = true; break outer; }
              if (Date.now() - started >= MANUAL_PREVIEW_EXECUTION_BUDGET_MS) { stopped = true; break outer; }
              const record = children[childId];
              const ownerUid = ownerUidFor(category, ownerKey, record);
              const identity = identityFor(category, ownerKey, childId, record);
              if (!SAFE_ID_RE.test(identity || "")) continue;
              const dKey = dedupeKey(category, ownerUid, identity);
              if (seen.has(dKey)) continue;
              seen.add(dKey);
              remainingBudget -= 1;
              catResult.inspected += 1;
              totalInspected += 1;
              const context = await contextFor(database, category, record, identity, ownerUid || null).catch(() => ({}));
              catResult.candidates.push({ source: "canonical", key: `${ownerKey}/${childId}`, category, identity, ownerUid: ownerUid || null, record, queueKey: null, context });
              totalCandidates += 1;
              if (catResult.candidates.length >= MANUAL_PREVIEW_MAX_CANDIDATES) { stopped = true; break outer; }
            }
          }
          cursor = owners.length ? owners.at(-1)[0] : null;
          active = !stopped && !ownerExhausted && owners.length > 0;
        } else {
          const entries = await pageChildren(database, pPath, { cursorKey: cursor, pageSize: MANUAL_PREVIEW_PAGE_SIZE, startAtCursor: false });
          for (const [childId, record] of entries) {
            if (remainingBudget <= 0) { stopped = true; break; }
            if (Date.now() - started >= MANUAL_PREVIEW_EXECUTION_BUDGET_MS) { stopped = true; break; }
            const ownerUid = ownerUidFor(category, null, childId, record);
            const identity = identityFor(category, null, childId, record);
            if (!SAFE_ID_RE.test(identity || "")) continue;
            const dKey = dedupeKey(category, ownerUid, identity);
            if (seen.has(dKey)) continue;
            seen.add(dKey);
            remainingBudget -= 1;
            catResult.inspected += 1;
            totalInspected += 1;
            const context = await contextFor(database, category, record, identity, ownerUid || null).catch(() => ({}));
            catResult.candidates.push({ source: "canonical", key: childId, category, identity, ownerUid: ownerUid || null, record, queueKey: null, context });
            totalCandidates += 1;
            if (catResult.candidates.length >= MANUAL_PREVIEW_MAX_CANDIDATES) { stopped = true; break; }
          }
          cursor = entries.length ? entries.at(-1)[0] : null;
          active = !stopped && entries.length === MANUAL_PREVIEW_PAGE_SIZE && entries.length > 0;
        }
        if (!active || cursor == null) break;
        catResult.truncated = stopped;
        if (stopped) truncated = true;
      }
      if (active && cursor != null) catResult.truncated = true;
      if (catResult.truncated) truncated = true;
    }

    categories[category] = catResult;
  }

  return { now, cutoff, selectedHours, inspected: totalInspected, candidates: Object.values(categories).flatMap((c) => c.candidates),
    candidateCount: Object.values(categories).reduce((s, c) => s + c.candidates.length, 0),
    byCategory: categories, durationMs: Date.now() - started, truncated, budgetExhausted: remainingBudget <= 0 };
}

/** Evaluate each discovered candidate for manual cleanup eligibility (read-only). */
export async function evaluateManualCleanupCandidates({ database = db(), now = Date.now(), cutoff, selectedHours, candidates } = {}) {
  const started = Date.now();
  const results = [];
  const counts = { inspected: 0, eligible: 0, protected: 0, missingTimestamp: 0, ambiguous: 0 };
  const byCategory = {};
  let estimatedBytes = 0;

  const categorySet = new Set(MANUAL_CLEANUP_CATEGORIES);

  for (const item of candidates) {
    const { category, record, identity, ownerUid, context = {} } = item;
    if (!categorySet.has(category)) continue;
    counts.inspected += 1;
    const catStats = byCategory[category] || (byCategory[category] = {
      inspected: 0, eligible: 0, protected: 0, missingTimestamp: 0, ambiguous: 0, estimatedBytes: 0,
    });
    catStats.inspected += 1;

    // Schema / bounded sanity check.
    let bounded = true;
    if (category === "savedPlayGames") bounded = isBoundedSavedPlayGame(record, identity);
    if (category === "tacticsReview") bounded = isBoundedTacticsReview(record, identity);
    if (category === "playInvites") bounded = isBoundedPlayInvitation(record, identity);
    if (category === "challenges") bounded = isBoundedChallenge(record, identity);
    if (category === "studentAnnotations" || category === "roomAnnotations") {
      const scope = category === "studentAnnotations" ? "student" : "room";
      bounded = isBoundedBoardAnnotation(record, scope, identity || ownerUid);
    }
    if (!bounded) {
      counts.ambiguous += 1;
      catStats.ambiguous += 1;
      results.push({ ...item, eligible: false, reason: "unbounded-or-malformed", protected: false, timestamp: null });
      continue;
    }

    const { timestamp, kind } = trustedTimestampFor(category, record, context);
    if (!timestamp) {
      counts.missingTimestamp += 1;
      catStats.missingTimestamp += 1;
      results.push({ ...item, eligible: false, reason: "missing-or-untrustworthy-timestamp", protected: false, timestamp: null });
      continue;
    }

    // Future timestamp -> ambiguous/protect.
    if (timestamp > now + 5 * 60 * 60 * 1000) {
      counts.ambiguous += 1;
      catStats.ambiguous += 1;
      results.push({ ...item, eligible: false, reason: "future-timestamp", protected: true, timestamp });
      continue;
    }

    // Age threshold: record must be older than cutoff.
    if (timestamp > cutoff) {
      counts.protected += 1;
      catStats.protected += 1;
      results.push({ ...item, eligible: false, reason: "not-old-enough", protected: true, timestamp, kind });
      continue;
    }

    // Protections (active game, presence, etc.).
    const protection = await evaluateProtections({ database, category, record, ownerUid, identity, now, context }).catch(() => ({ protected: true, reason: "protection-evaluation-failed" }));
    if (protection.protected) {
      counts.protected += 1;
      catStats.protected += 1;
      results.push({ ...item, eligible: false, reason: protection.reason || "protected", protected: true, timestamp, kind });
      continue;
    }

    counts.eligible += 1;
    catStats.eligible += 1;
    estimatedBytes += byteLen(record);
    catStats.estimatedBytes += byteLen(record);
    results.push({ ...item, eligible: true, reason: null, protected: false, timestamp, kind });
  }

  return { counts, results, byCategory, estimatedBytes, durationMs: Date.now() - started };
}

/** Read-only preview: discover + evaluate ALL candidates across bounded rounds for the selected cleanup age. */
export async function runManualCleanupPreview({ database = db(), selectedHours = MANUAL_CLEANUP_DEFAULT_HOURS, maxPages = MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, maxRounds = 100 } = {}) {
  validateManualCleanupHours(selectedHours);
  const started = Date.now();
  const now = getTrustedServerTime();
  const { cutoff } = computeManualCutoff(now, selectedHours);

  const byCategory = {};
  for (const category of MANUAL_CLEANUP_CATEGORIES) {
    byCategory[category] = {
      inspected: 0, eligible: 0, protected: 0, missingTimestamp: 0, ambiguous: 0,
      estimatedBytes: 0, discovered: 0, truncated: false,
    };
  }
  const excludeKeys = new Set();
  let totalInspected = 0;
  let totalEligible = 0;
  let totalProtected = 0;
  let totalMissingTimestamp = 0;
  let totalAmbiguous = 0;
  let totalEstimatedBytes = 0;
  let totalCandidateCount = 0;
  let anyTruncated = false;
  let anyBudgetExhausted = false;
  let rounds = 0;

  while (rounds < maxRounds && Date.now() - started < MANUAL_PREVIEW_EXECUTION_BUDGET_MS) {
    rounds += 1;
    const discovery = await discoverManualCleanupCandidates({ database, now, cutoff, selectedHours, maxPages, excludeKeys });
    if (discovery.candidateCount === 0 && !discovery.truncated && !discovery.budgetExhausted) break;

    // Exclude every discovered key so subsequent rounds scan strictly past prior slices.
    for (const item of discovery.candidates) {
      excludeKeys.add(dedupeKey(item.category, item.ownerUid, item.identity));
    }

    const evaluation = await evaluateManualCleanupCandidates({ database, now, cutoff, selectedHours, candidates: discovery.candidates });
    totalInspected += discovery.inspected;
    totalEligible += evaluation.counts.eligible;
    totalProtected += evaluation.counts.protected;
    totalMissingTimestamp += evaluation.counts.missingTimestamp;
    totalAmbiguous += evaluation.counts.ambiguous;
    totalEstimatedBytes += evaluation.estimatedBytes;
    totalCandidateCount += discovery.candidateCount;

    for (const category of MANUAL_CLEANUP_CATEGORIES) {
      const dCat = discovery.byCategory[category] || { inspected: 0, candidates: [], truncated: false };
      const eCat = evaluation.byCategory[category] || { eligible: 0, protected: 0, missingTimestamp: 0, ambiguous: 0, estimatedBytes: 0 };
      const row = byCategory[category];
      row.inspected += dCat.inspected;
      row.eligible += eCat.eligible;
      row.protected += eCat.protected;
      row.missingTimestamp += eCat.missingTimestamp;
      row.ambiguous += eCat.ambiguous;
      row.estimatedBytes += eCat.estimatedBytes;
      row.discovered += dCat.candidates.length;
    }

    if (!discovery.truncated && !discovery.budgetExhausted) {
      anyTruncated = false;
      anyBudgetExhausted = false;
      break;
    }
    if (discovery.candidateCount === 0) {
      anyTruncated = discovery.truncated;
      anyBudgetExhausted = discovery.budgetExhausted;
      break;
    }
    anyTruncated = true;
    anyBudgetExhausted = true;
  }

  for (const category of MANUAL_CLEANUP_CATEGORIES) {
    byCategory[category].truncated = anyTruncated;
  }

  return {
    mode: "preview",
    selectedHours: Number(selectedHours),
    serverNow: now,
    cutoff,
    inspected: totalInspected,
    eligible: totalEligible,
    protected: totalProtected,
    missingTimestamp: totalMissingTimestamp,
    ambiguous: totalAmbiguous,
    estimatedReclaimableBytes: totalEstimatedBytes,
    estimatedReclaimableBytesFormatted: formatBytes(totalEstimatedBytes),
    byCategory,
    candidateCount: totalCandidateCount,
    rounds,
    durationMs: Date.now() - started,
    truncated: anyTruncated,
    budgetExhausted: anyBudgetExhausted,
  };
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/* ========================= callable ========================= */

export const MANUAL_CLEANUP_PREVIEWS_PATH = "manualCleanupOperations/_previews";
export const MANUAL_CLEANUP_PREVIEW_TTL_MS = 15 * 60 * 1000;

function newPreviewId() {
  return `mcp_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

function toSafeHttpsError(err, fallbackMessage = "Manual cleanup request failed.") {
  if (err instanceof HttpsError) return err;
  const code = String(err?.code || "");
  const msg = String(err?.message || "");
  if (code === "unauthenticated" || msg === "unauthenticated") {
    return new HttpsError("unauthenticated", "Authentication required.");
  }
  if (code === "permission-denied" || /platformAdmin|not authorized|permission/i.test(msg)) {
    return new HttpsError("permission-denied", "Platform Admin access is required.");
  }
  if (/Invalid cleanup age|prohibited for manual cleanup|preview/i.test(msg)) {
    return new HttpsError("failed-precondition", msg.slice(0, 180));
  }
  console.error("[manual-cleanup] safe-error", { code: code || err?.name || "error", message: msg.slice(0, 160) });
  return new HttpsError("failed-precondition", fallbackMessage);
}

async function pruneExpiredManualPreviews(database, now, invalidateCallerUid = null) {
  try {
    const snap = await database.ref(MANUAL_CLEANUP_PREVIEWS_PATH).get();
    if (!snap.exists()) return;
    const updates = {};
    let removed = 0;
    snap.forEach((child) => {
      if (removed >= 200) return;
      const val = child.val();
      const expired = !val || !Number.isSafeInteger(val.expiresAt) || now > val.expiresAt;
      const staleCallerUnused = invalidateCallerUid && val.createdBy === invalidateCallerUid && !val.usedByOperationId;
      if (expired || staleCallerUnused) {
        updates[child.key] = null;
        removed += 1;
      }
    });
    if (Object.keys(updates).length) {
      await database.ref(MANUAL_CLEANUP_PREVIEWS_PATH).update(updates);
    }
  } catch { /* best-effort bounded pruning */ }
}

export const manualCleanupPreviewCallable = async (request) => {
  const callerUid = request.auth?.uid || null;
  try {
    if (!callerUid) throw new HttpsError("unauthenticated", "Authentication required.");
    await requireRole(callerUid, "platformAdmin", request.auth.token);
    rejectArbitraryClientPaths(request.data);
    const { selectedHours, maxPages } = request.data || {};
    const hours = selectedHours === undefined ? MANUAL_CLEANUP_DEFAULT_HOURS : Number(selectedHours);
    validateManualCleanupHours(hours);
    const safeMaxPages = Math.max(1, Math.min(MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, Number(maxPages || MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY)));
    const preview = await runManualCleanupPreview({ database: db(), selectedHours: hours, maxPages: safeMaxPages });
    await pruneExpiredManualPreviews(db(), preview.serverNow, callerUid);
    const previewId = newPreviewId();
    const previewExpiresAt = preview.serverNow + MANUAL_CLEANUP_PREVIEW_TTL_MS;
    await db().ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${previewId}`).set({
      previewId,
      createdBy: callerUid,
      selectedHours: preview.selectedHours,
      cutoff: preview.cutoff,
      serverNow: preview.serverNow,
      eligible: preview.eligible,
      truncated: preview.truncated === true,
      createdAt: Date.now(),
      expiresAt: previewExpiresAt,
      usedByOperationId: null,
    });
    return {
      ok: true,
      operationId: null,
      previewId,
      previewExpiresAt,
      deleteEnabled: isManualCleanupDeleteEnabled(),
      ...preview,
    };
  } catch (err) {
    // A failed replacement preview must invalidate any earlier unused preview owned by this caller.
    if (callerUid) await pruneExpiredManualPreviews(db(), Date.now(), callerUid);
    throw toSafeHttpsError(err, "Manual cleanup preview could not be completed. Please retry.");
  }
};

/* ========================= PHASE 3 — secure execution & recovery ========================= */

export const MANUAL_CLEANUP_OPERATION_PATH = "manualCleanupOperations";
export const MANUAL_CLEANUP_LEASE_PATH = "manualCleanupOperations/_lease";
export const MANUAL_CLEANUP_EXECUTION_BUDGET_MS = 240_000;
export const MANUAL_CLEANUP_BATCH_SIZE = 25;
export const MANUAL_CLEANUP_HISTORY_LIMIT = 30;
export const MANUAL_CLEANUP_DELETE_ENABLED_ENV = "MANUAL_CLEANUP_DELETE_ENABLED";

/** Fail-closed emergency kill switch for manual cleanup deletion. */
export function isManualCleanupDeleteEnabled(override = undefined) {
  if (typeof override === "boolean") return override;
  const raw = process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV];
  if (raw === undefined || raw === null || raw === "") return true;
  return String(raw).trim().toLowerCase() === "true";
}

function rejectArbitraryClientPaths(data) {
  if (!data || typeof data !== "object") return;
  for (const forbidden of ["path", "paths", "targetPath", "targetPaths", "rtdbPath", "rootPath", "deletePaths", "category", "categories"]) {
    if (Object.prototype.hasOwnProperty.call(data, forbidden) && data[forbidden] !== undefined) {
      throw new Error(`Client-supplied '${forbidden}' is prohibited for manual cleanup.`);
    }
  }
}

function newOperationId() {
  return `mco_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export async function createManualCleanupOperation({ database = db(), createdBy, selectedHours, serverNow = getTrustedServerTime(), overrideCutoff = null, previewId = null } = {}) {
  validateManualCleanupHours(selectedHours);
  const operationId = newOperationId();
  const computed = computeManualCutoff(serverNow, selectedHours);
  const cutoff = Number.isSafeInteger(overrideCutoff) && overrideCutoff > 0 ? overrideCutoff : computed.cutoff;
  const op = {
    operationId,
    previewId: previewId || null,
    createdBy: createdBy || null,
    createdAt: serverNow,
    selectedHours: Number(selectedHours),
    cutoff,
    serverNow,
    status: "pending",
    leaseUntil: 0,
    owner: null,
    progress: {
      totalEligible: 0, processed: 0, deleted: 0, protected: 0, skipped: 0, failed: 0,
      currentCategory: null, startedAt: null, completedAt: null,
    },
    byCategory: {},
    cursor: null,
    truncated: false,
    budgetExhausted: false,
    lastError: null,
    manualCutoff: cutoff,
  };
  await database.ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${operationId}`).set(op);
  return { operationId, op };
}

export async function getManualCleanupStatus({ database = db(), operationId } = {}) {
  if (!operationId || typeof operationId !== "string") return { ok: false, reason: "invalid-operation-id" };
  const snap = await database.ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${operationId}`).get();
  if (!snap.exists()) return { ok: false, reason: "operation-not-found" };
  return { ok: true, operation: snap.val() };
}

async function claimManualCleanupLease({ database, operationId, now }) {
  const leaseRef = database.ref(MANUAL_CLEANUP_LEASE_PATH);
  const owner = `${operationId}:${Math.random().toString(36).slice(2)}`;
  const tx = await leaseRef.transaction((current) => {
    const lease = current || { owner: null, leaseUntil: 0 };
    if (lease.owner && Number(lease.leaseUntil || 0) > now) return; // already running
    return { owner, operationId, leaseUntil: now + MANUAL_CLEANUP_EXECUTION_BUDGET_MS, claimedAt: now };
  }, undefined, false);
  if (!tx.committed) return { claimed: false, reason: "lease-held" };
  return { claimed: true, owner: tx.snapshot.val().owner };
}

async function releaseManualCleanupLease({ database, owner }) {
  const leaseRef = database.ref(MANUAL_CLEANUP_LEASE_PATH);
  await leaseRef.transaction((current) => (current && current.owner === owner ? null : current), undefined, false);
}

async function updateOperation({ database, operationId, patch }) {
  const ref = database.ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${operationId}`);
  await ref.update(patch);
}

async function deleteManualCandidate({ database, item, now, manualCutoff, deadlineAt }) {
  const { category, identity, ownerUid, record, context = {} } = item;
  const expectedGeneration = (record && (record.retentionGeneration || record.meta?.retentionGeneration)) || null;
  try {
    switch (category) {
      case "playInvites":
        return await permanentlyDeleteClosedInvitation({ database, inviteId: identity, now, deleteEnabled: true, allowLegacyRecord: true, expectedGeneration, manualCutoff });
      case "challenges":
        return await permanentlyDeleteClosedChallenge({ database, targetUid: ownerUid, fromUid: identity, now, deleteEnabled: true, allowLegacyRecord: true, expectedGeneration, manualCutoff });
      case "localGames":
        return await permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId: identity, now, deleteEnabled: true, allowLegacyRecord: true, expectedGeneration, deadlineAt, manualCutoff });
      case "savedPlayGames":
        return await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId: identity, now, deleteEnabled: true, allowLegacyRecord: true, expectedGeneration, deadlineAt, manualCutoff });
      case "studentAnnotations":
        return await permanentlyDeleteInactiveStudentAnnotation({ database, uid: ownerUid || identity, now, deleteEnabled: true, expectedGeneration, manualCutoff });
      case "roomAnnotations":
        return await permanentlyDeleteClosedRoomAnnotation({ database, roomId: identity, now, deleteEnabled: true, expectedGeneration, manualCutoff });
      case "roomHistory":
        return await permanentlyDeleteRetiredRoomHistory({ database, roomId: identity, now, deleteEnabled: true, expectedGeneration, manualCutoff, deadlineAt });
      case "roomLifecycle":
        return await permanentlyDeleteExpiredRoomActivity({ database, roomId: identity, now, deleteEnabled: true, expectedGeneration, manualCutoff, deadlineAt });
      case "roomLinks":
        return await permanentlyDeleteExpiredRoomLink({ database, linkId: identity, now, deleteEnabled: true, expectedGeneration, manualCutoff });
      case "tacticsReview":
        return await permanentlyDeleteTacticsReview({ database, uid: ownerUid, attemptId: identity, now, deleteEnabled: true, expectedGeneration, manualCutoff, deadlineAt });
      default:
        return { deleted: false, reason: "category-not-allowlisted" };
    }
  } catch (err) {
    return { deleted: false, reason: `error:${String(err?.code || err?.message || "unknown").slice(0, 64)}` };
  }
}

/** Execute bounded multi-round manual cleanup until all eligible records are drained or budget/switch stops it. */
export async function runManualCleanupExecution({ database = db(), operationId, now = getTrustedServerTime(), maxPages = MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, deadlineMs = MANUAL_CLEANUP_EXECUTION_BUDGET_MS, deleteEnabled = undefined, batchSize = MANUAL_CLEANUP_BATCH_SIZE, maxRounds = 100 } = {}) {
  if (!isManualCleanupDeleteEnabled(deleteEnabled)) {
    return { ok: false, operationId: operationId || null, reason: "manual-cleanup-disabled" };
  }
  if (await isRetentionEmergencyDisabled({ database })) {
    return { ok: false, operationId: operationId || null, reason: "emergency-deletion-disabled" };
  }
  if (!operationId || typeof operationId !== "string") return { ok: false, reason: "invalid-operation-id" };
  const opSnap = await database.ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${operationId}`).get();
  if (!opSnap.exists()) return { ok: false, reason: "operation-not-found" };
  const op = opSnap.val();
  if (op.status === "completed") return { ok: true, operation: op, reason: "already-completed" };
  if (op.status === "failed") return { ok: false, operation: op, reason: "operation-failed" };

  const lease = await claimManualCleanupLease({ database, operationId, now });
  if (!lease.claimed) return { ok: false, reason: "concurrent-cleanup-running", operation: op };

  const startedAt = Date.now();
  const deadlineAt = startedAt + deadlineMs;
  const manualCutoff = Number(op.cutoff);
  const selectedHours = Number(op.selectedHours);

  try {
    await updateOperation({ database, operationId, patch: { status: "running", "progress/startedAt": op.progress?.startedAt || now } });

    const progress = op.progress || {};
    const byCategory = op.byCategory || {};
    let totalEligibleSeen = Number(progress.totalEligible || 0);
    let processed = Number(progress.processed || 0);
    let deleted = Number(progress.deleted || 0);
    let protectedCount = Number(progress.protected || 0);
    let skipped = Number(progress.skipped || 0);
    let failed = Number(progress.failed || 0);
    let totalInspected = 0;
    let totalEstimatedBytes = 0;
    let batchCount = Number(progress.batches || 0);
    let roundCount = 0;
    let currentCategory = progress.currentCategory || null;
    let interrupted = false;
    let emergencyStopped = false;
    let emergencyReason = null;
    let lastTruncated = false;
    let stopReason = null;

    // Keys that already evaluated as protected/skipped/failed in earlier rounds are excluded so
    // forward progress always reaches remaining eligible records past any 2,000-record round cap.
    const excludeKeys = new Set();

    while (roundCount < maxRounds) {
      if (Date.now() >= deadlineAt) { interrupted = true; stopReason = "execution-deadline"; break; }
      if (!isManualCleanupDeleteEnabled(deleteEnabled)) {
        emergencyStopped = true; emergencyReason = "manual-cleanup-disabled"; stopReason = emergencyReason; break;
      }
      if (await isRetentionEmergencyDisabled({ database })) {
        emergencyStopped = true; emergencyReason = "emergency-deletion-disabled"; stopReason = emergencyReason; break;
      }

      roundCount += 1;
      const discovery = await discoverManualCleanupCandidates({ database, now, cutoff: manualCutoff, selectedHours, maxPages, excludeKeys });
      const evaluation = await evaluateManualCleanupCandidates({ database, now, cutoff: manualCutoff, selectedHours, candidates: discovery.candidates });
      totalInspected += discovery.inspected;
      totalEstimatedBytes += evaluation.estimatedBytes;
      lastTruncated = discovery.truncated;

      // Record non-eligible keys so subsequent rounds move past them instead of re-reading them.
      for (const r of evaluation.results) {
        if (!r.eligible) {
          excludeKeys.add(dedupeKey(r.category, r.ownerUid, r.identity));
        }
      }

      const eligibleItems = evaluation.results.filter((r) => r.eligible);
      if (!eligibleItems.length) {
        if (!discovery.truncated && !discovery.budgetExhausted) break;
        // Truncated with 0 eligible in this slice (e.g. >2000 protected skipped ahead): continue next round
        continue;
      }

      totalEligibleSeen += eligibleItems.length;
      for (const item of eligibleItems) {
        const cs = byCategory[item.category] || (byCategory[item.category] = { eligible: 0, deleted: 0, protected: 0, skipped: 0, failed: 0 });
        cs.eligible = (cs.eligible || 0) + 1;
      }

      let roundDeleted = 0;
      const effectiveBatchSize = Math.max(1, Math.min(100, Number(batchSize || MANUAL_CLEANUP_BATCH_SIZE)));
      for (let i = 0; i < eligibleItems.length; i += effectiveBatchSize) {
        if (Date.now() >= deadlineAt) { interrupted = true; stopReason = "execution-deadline"; break; }
        if (!isManualCleanupDeleteEnabled(deleteEnabled)) {
          emergencyStopped = true; emergencyReason = "manual-cleanup-disabled"; stopReason = emergencyReason; break;
        }
        if (await isRetentionEmergencyDisabled({ database })) {
          emergencyStopped = true; emergencyReason = "emergency-deletion-disabled"; stopReason = emergencyReason; break;
        }
        const batch = eligibleItems.slice(i, i + effectiveBatchSize);
        const outcomes = await Promise.allSettled(batch.map((item) => deleteManualCandidate({ database, item, now, manualCutoff, deadlineAt })));
        batch.forEach((item, idx) => {
          const category = item.category;
          const catStats = byCategory[category] || (byCategory[category] = { eligible: 0, deleted: 0, protected: 0, skipped: 0, failed: 0 });
          const outcome = outcomes[idx];
          const result = outcome.status === "fulfilled" ? outcome.value : null;
          processed += 1;
          currentCategory = category;
          const dKey = dedupeKey(category, item.ownerUid, item.identity);
          if (outcome.status === "rejected") {
            failed += 1; catStats.failed += 1; excludeKeys.add(dKey);
          } else if (result?.deleted || result?.alreadyAbsent) {
            deleted += 1; catStats.deleted += 1; roundDeleted += 1;
          } else if (result?.reason === "not-eligible" || result?.protected) {
            protectedCount += 1; catStats.protected += 1; excludeKeys.add(dKey);
          } else if (result?.reason && result.reason.startsWith("error:")) {
            failed += 1; catStats.failed += 1; excludeKeys.add(dKey);
          } else {
            skipped += 1; catStats.skipped += 1; excludeKeys.add(dKey);
          }
        });
        batchCount += 1;
        await updateOperation({ database, operationId, patch: {
          "progress/processed": processed,
          "progress/deleted": deleted,
          "progress/protected": protectedCount,
          "progress/skipped": skipped,
          "progress/failed": failed,
          "progress/batches": batchCount,
          "progress/rounds": roundCount,
          "progress/totalEligible": totalEligibleSeen,
          "progress/currentCategory": currentCategory,
          byCategory,
          truncated: discovery.truncated,
          budgetExhausted: discovery.budgetExhausted || interrupted || emergencyStopped,
        } });
      }

      if (interrupted || emergencyStopped) break;
      if (roundDeleted === 0 && !discovery.truncated && !discovery.budgetExhausted) break;
    }

    const finalStatus = emergencyStopped
      ? "paused"
      : interrupted
        ? "paused"
        : (failed > 0 || (lastTruncated && roundCount >= maxRounds))
          ? "partially_completed"
          : "completed";
    const completedAt = (finalStatus === "completed" || finalStatus === "partially_completed") ? Date.now() : null;
    await updateOperation({ database, operationId, patch: {
      status: finalStatus,
      "progress/completedAt": completedAt,
      "progress/totalEligible": totalEligibleSeen,
      "progress/batches": batchCount,
      "progress/rounds": roundCount,
      cursor: null,
      lastError: emergencyStopped ? emergencyReason : null,
    } });

    // Record in compact cleanup history (latest 30 summaries, no deleted student data).
    await recordCleanupHistory({ database, operationId, op: { ...op, selectedHours, cutoff: manualCutoff }, summary: {
      selectedHours, cutoff: manualCutoff, startedAt, completedAt: completedAt || Date.now(),
      inspected: totalInspected, eligible: totalEligibleSeen, deleted, protected: protectedCount,
      skipped, failed, truncated: interrupted || emergencyStopped || (lastTruncated && roundCount >= maxRounds), byCategory,
      estimatedReclaimableBytes: totalEstimatedBytes,
      status: finalStatus,
    } });

    return {
      ok: !emergencyStopped,
      ...(emergencyStopped ? { reason: emergencyReason } : {}),
      operationId,
      status: finalStatus,
      stopReason,
      selectedHours,
      cutoff: manualCutoff,
      startedAt,
      completedAt,
      elapsedMs: Date.now() - startedAt,
      estimatedReclaimableBytes: totalEstimatedBytes,
      rounds: roundCount,
      batches: batchCount,
      byCategory,
      progress: { totalEligible: totalEligibleSeen, processed, deleted, protected: protectedCount, skipped, failed, batches: batchCount, rounds: roundCount, currentCategory },
    };
  } catch (err) {
    await updateOperation({ database, operationId, patch: { status: "failed", lastError: String(err?.message || err).slice(0, 256) } }).catch(() => {});
    return { ok: false, operationId, reason: "execution-error", error: String(err?.message || err).slice(0, 256) };
  } finally {
    await releaseManualCleanupLease({ database, owner: lease.owner }).catch(() => {});
  }
}

async function recordCleanupHistory({ database, operationId, op, summary }) {
  const historyRef = database.ref("manualCleanupHistory");
  const entry = {
    operationId,
    selectedHours: summary.selectedHours,
    cutoff: summary.cutoff,
    startedAt: summary.startedAt,
    completedAt: summary.completedAt,
    inspected: summary.inspected,
    eligible: summary.eligible,
    deleted: summary.deleted,
    protected: summary.protected,
    skipped: summary.skipped,
    failed: summary.failed,
    truncated: summary.truncated,
    estimatedReclaimableBytes: summary.estimatedReclaimableBytes || 0,
    status: summary.status || "completed",
    byCategory: summary.byCategory,
    createdBy: op.createdBy || null,
    recordedAt: Date.now(),
  };
  // Bounded: keep latest MANUAL_CLEANUP_HISTORY_LIMIT entries.
  const snap = await historyRef.get();
  const rows = [];
  snap.forEach((c) => rows.push({ key: c.key, recordedAt: Number(c.val()?.recordedAt || 0) }));
  rows.sort((a, b) => a.recordedAt - b.recordedAt);
  // Remove oldest if over limit.
  if (rows.length >= MANUAL_CLEANUP_HISTORY_LIMIT) {
    const existingOther = rows.filter((r) => r.key !== operationId);
    const toRemove = existingOther.length - MANUAL_CLEANUP_HISTORY_LIMIT + 1;
    for (let i = 0; i < toRemove; i++) {
      await database.ref(`manualCleanupHistory/${existingOther[i].key}`).remove();
    }
  }
  await database.ref(`manualCleanupHistory/${operationId}`).set(entry);
}

export async function listManualCleanupHistory({ database = db(), limit = 30 } = {}) {
  const safeLimit = Math.max(1, Math.min(MANUAL_CLEANUP_HISTORY_LIMIT, Number(limit || 30)));
  const snap = await database.ref("manualCleanupHistory").get();
  const rows = [];
  snap.forEach((c) => {
    const val = c.val();
    if (val && typeof val === "object") rows.push(val);
  });
  rows.sort((a, b) => (b.recordedAt || 0) - (a.recordedAt || 0));
  return rows.slice(0, safeLimit);
}

/* ========================= callables ========================= */

export async function verifyAndConsumeManualPreview({ database = db(), previewId, callerUid, selectedHours, now = getTrustedServerTime(), claimForOperationId = null } = {}) {
  if (!previewId || typeof previewId !== "string" || !/^mcp_[A-Za-z0-9_]{8,128}$/.test(previewId)) {
    return { ok: false, reason: "preview-required", message: "A valid preview is required before cleanup can run." };
  }
  const ref = database.ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${previewId}`);
  const snap = await ref.get();
  if (!snap.exists()) {
    return { ok: false, reason: "preview-not-found", message: "Preview not found. Run a fresh preview first." };
  }
  const preview = snap.val();
  if (!preview || preview.createdBy !== callerUid) {
    return { ok: false, reason: "preview-owner-mismatch", message: "Preview does not belong to the current administrator." };
  }
  if (preview.usedByOperationId) {
    return { ok: false, reason: "preview-already-used", message: "Preview was already used. Run a fresh preview first." };
  }
  if (!Number.isSafeInteger(preview.expiresAt) || now > preview.expiresAt) {
    return { ok: false, reason: "preview-expired", message: "Preview has expired. Run a fresh preview first." };
  }
  if (Number(preview.selectedHours) !== Number(selectedHours)) {
    return { ok: false, reason: "preview-hours-mismatch", message: "Selected age threshold changed since preview. Run a fresh preview." };
  }
  if (preview.truncated === true) {
    return { ok: false, reason: "preview-truncated", message: "Preview is incomplete (truncated) and cannot authorize deletion." };
  }
  if (Number(preview.eligible || 0) <= 0) {
    return { ok: false, reason: "preview-zero-eligible", message: "Preview found zero eligible records to delete." };
  }
  if (claimForOperationId) {
    // Atomic single-use claim prevents concurrent requests from reusing one preview token.
    const tx = await ref.transaction((current) => {
      if (!current || current.createdBy !== callerUid) return;
      if (current.usedByOperationId) return;
      if (!Number.isSafeInteger(current.expiresAt) || now > current.expiresAt) return;
      if (Number(current.selectedHours) !== Number(selectedHours)) return;
      if (current.truncated === true || Number(current.eligible || 0) <= 0) return;
      return { ...current, usedByOperationId: claimForOperationId, usedAt: now };
    }, undefined, false);
    if (!tx.committed) {
      return { ok: false, reason: "preview-already-used", message: "Preview was already used by another request. Run a fresh preview." };
    }
    return { ok: true, preview: tx.snapshot.val() };
  }
  return { ok: true, preview };
}

export const manualCleanupRunCallable = async (request) => {
  try {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentication required.");
    await requireRole(request.auth.uid, "platformAdmin", request.auth.token);
    rejectArbitraryClientPaths(request.data);
    if (!isManualCleanupDeleteEnabled()) {
      return { ok: false, reason: "manual-cleanup-disabled" };
    }
    const database = db();
    const { selectedHours, maxPages, previewId } = request.data || {};
    const hours = selectedHours === undefined ? MANUAL_CLEANUP_DEFAULT_HOURS : Number(selectedHours);
    validateManualCleanupHours(hours);
    const leaseSnap = await database.ref(MANUAL_CLEANUP_LEASE_PATH).get();
    const leaseVal = leaseSnap.exists() ? leaseSnap.val() : null;
    if (leaseVal?.owner && Number(leaseVal.leaseUntil || 0) > getTrustedServerTime()) {
      return { ok: false, reason: "concurrent-cleanup-running", activeOperationId: leaseVal.operationId || null };
    }
    const reservedOperationId = newOperationId();
    const verified = await verifyAndConsumeManualPreview({
      database,
      previewId,
      callerUid: request.auth.uid,
      selectedHours: hours,
      now: getTrustedServerTime(),
      claimForOperationId: reservedOperationId,
    });
    if (!verified.ok) {
      throw new HttpsError("failed-precondition", verified.message);
    }
    const op = {
      operationId: reservedOperationId,
      previewId,
      createdBy: request.auth.uid,
      createdAt: getTrustedServerTime(),
      selectedHours: Number(hours),
      cutoff: verified.preview.cutoff,
      serverNow: verified.preview.serverNow || getTrustedServerTime(),
      status: "pending",
      leaseUntil: 0,
      owner: null,
      progress: {
        totalEligible: 0, processed: 0, deleted: 0, protected: 0, skipped: 0, failed: 0,
        currentCategory: null, startedAt: null, completedAt: null,
      },
      byCategory: {},
      cursor: null,
      truncated: false,
      budgetExhausted: false,
      lastError: null,
      manualCutoff: verified.preview.cutoff,
    };
    await database.ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${reservedOperationId}`).set(op);
    const result = await runManualCleanupExecution({ database, operationId: reservedOperationId, maxPages: Math.max(1, Math.min(MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, Number(maxPages || MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY))) });
    return { ...result, operationId: result.operationId || reservedOperationId };
  } catch (err) {
    throw toSafeHttpsError(err, "Manual cleanup run could not be completed. Check operation status before retrying.");
  }
};

export const manualCleanupStatusCallable = async (request) => {
  if (!request.auth?.uid) throw new Error("unauthenticated");
  await requireRole(request.auth.uid, "platformAdmin", request.auth.token);
  rejectArbitraryClientPaths(request.data);
  const { operationId } = request.data || {};
  return getManualCleanupStatus({ database: db(), operationId });
};

export const manualCleanupResumeCallable = async (request) => {
  try {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentication required.");
    await requireRole(request.auth.uid, "platformAdmin", request.auth.token);
    rejectArbitraryClientPaths(request.data);
    if (!isManualCleanupDeleteEnabled()) {
      return { ok: false, reason: "manual-cleanup-disabled" };
    }
    const { operationId, maxPages } = request.data || {};
    if (!operationId) return { ok: false, reason: "missing-operation-id" };
    const opSnap = await db().ref(`${MANUAL_CLEANUP_OPERATION_PATH}/${operationId}`).get();
    if (!opSnap.exists()) return { ok: false, reason: "operation-not-found" };
    if (!opSnap.val()?.previewId) {
      throw new HttpsError("failed-precondition", "Cannot resume an operation that was not authorized by a valid preview.");
    }
    const result = await runManualCleanupExecution({ database: db(), operationId, maxPages: Math.max(1, Math.min(MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY, Number(maxPages || MANUAL_PREVIEW_MAX_PAGES_PER_CATEGORY))) });
    return { ...result, operationId: result.operationId || operationId };
  } catch (err) {
    throw toSafeHttpsError(err, "Manual cleanup resume could not be completed.");
  }
};

export const manualCleanupHistoryCallable = async (request) => {
  if (!request.auth?.uid) throw new Error("unauthenticated");
  await requireRole(request.auth.uid, "platformAdmin", request.auth.token);
  const { limit } = request.data || {};
  const entries = await listManualCleanupHistory({ database: db(), limit });
  return { ok: true, entries };
};
