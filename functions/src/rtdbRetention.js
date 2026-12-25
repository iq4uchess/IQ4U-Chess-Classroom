import { createHash } from "node:crypto";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onValueWritten as databaseOnValueWritten } from "firebase-functions/v2/database";
import { db, databaseInstanceId, databaseTriggerRegion, RETENTION_MS, LEGACY_RETENTION_MS } from "./shared.js";
import { runManagementAuditRetention } from "./rtdbManagementAudit.js";
import {
  permanentlyDeleteClosedInvitation, permanentlyDeleteClosedChallenge,
  permanentlyDeleteClosedRoomAnnotation, permanentlyDeleteInactiveStudentAnnotation,
  permanentlyDeleteSavedGame, permanentlyDeleteLocalGame, permanentlyDeleteRetiredRoomHistory,
  permanentlyDeleteExpiredRoomActivity, permanentlyDeleteExpiredRoomLink,
  permanentlyDeleteExpiredVoiceCall, permanentlyDeleteTacticsReview
} from "./rtdbRetentionCleanup.js";
import {
  isBoundedBoardAnnotation, isBoundedChallenge, isBoundedPlayInvitation, isBoundedSavedPlayGame, isBoundedTacticsReview
} from "./retentionSchemas.js";
import {
  abandonedSavedQueueEntry, cleanupDanglingLocalGameIndexPointers, cleanupExpiredMutationLocks,
  cleanupStaleAdminWatchStudents, cleanupStaleLiveBoardState, cleanupStalePresenceConnections,
  cleanupStaleRoomReferences, enrollMissingRetentionCoverage, freshPresenceAt, shellSavedQueueEntry
} from "./retentionCoverage.js";
import { authoritativeSavedCompletionAt, computeRecordHash, countRoomLegalPlies, LEFT_RETENTION_MIN_PLIES } from "./retentionLifecycle.js";

// Schedule anchor: 2026-12-06 08:00 Asia/Kolkata. Cleanup runs daily at
// 08:00 Asia/Kolkata but only executes on anchor-aligned days (every second
// day from the anchor); slot ids remain monotonic epoch hours so they never
// collide with the small alternate-day slot ids stored before 2026-12-12.
export const RETENTION_ANCHOR_ISO = "2026-12-06T08:00:00+05:30";
export const RETENTION_ANCHOR_MS = Date.parse(RETENTION_ANCHOR_ISO);
// 48-hour retention (shared RETENTION_MS; env RTDB_RETENTION_MS overrides).
// Alias kept for importers.
export const RETENTION_DAYS_MS = RETENTION_MS;
export function retentionDiscoveryHorizonMs(retentionMs = RETENTION_MS) {
  return Math.max(0, LEGACY_RETENTION_MS - retentionMs);
}
// Each page limits selected children, not response bytes. RTDB returns the full
// value for each selected child; supported source bounds are checked before use.
export const RETENTION_PAGE_SIZE = 100;
export const RETENTION_MAX_PAGES = 100;
export const RETENTION_DELETE_BATCH_SIZE = 10_000;
export const RETENTION_PROCESSING_CONCURRENCY = 25;
export const RETENTION_EXECUTION_BUDGET_MS = 420_000;
export const RETENTION_DELETE_ENABLED = process.env.RTDB_RETENTION_DELETE_ENABLED === "true";

/**
 * Emergency retention switch. When true, both immediate lifecycle deletion and
 * scheduled cleanup stop; gameplay continues and existing records are kept.
 * The flag is read per operation so it can be set without redeploying Functions.
 */
export async function isRetentionEmergencyDisabled({ database = db() } = {}) {
  const snapshot = await database.ref("retentionConfig/emergencyDisableDeletion").get();
  return snapshot.val() === true;
}

// savedPlay is a singleton resume snapshot and is removed only with its matching
// savedPlayGames canonical generation after educational preservation is proven.
export const RETENTION_CATEGORIES = Object.freeze([
  "playInvites", "challenges", "localGames", "savedPlayGames",
  "studentAnnotations", "roomAnnotations", "roomHistory", "roomLifecycle", "roomLinks",
  "tacticsReview"
]);
const QUEUE_SCHEMA_VERSION = 1;
const QUEUE_PHASES = new Set(["pending-expiry", "retention"]);
const TERMINAL_INVITE_STATES = new Set(["cancelled", "declined", "expired"]);
const TERMINAL_CHALLENGE_STATES = new Set(["accepted", "cancelled", "declined", "expired", "rejected"]);
const RETIRED_ROOM_STATES = new Set(["cancelled", "expired", "rejected"]);
const ROOM_HISTORY_TERMINAL_STATES = new Set([...RETIRED_ROOM_STATES, "ended"]);
const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const INVITE_RE = /^i_[a-f0-9]{30}$/;
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");
const onValueWritten = (ref, handler) => databaseOnValueWritten({
  ref, instance: databaseInstanceId(), region: databaseTriggerRegion(), retry: true
}, handler);

function ownerRequired(category) {
  return ["challenges", "localGames", "savedPlayGames", "studentAnnotations", "tacticsReview"].includes(category);
}

function validTimestamp(value) {
  const timestamp = Number(value);
  return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null;
}

function safeGeneration(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 256 ? value : null;
}

export function scheduledSlot(scheduleTime, anchorMs = RETENTION_ANCHOR_MS) {
  const scheduledMs = Date.parse(scheduleTime);
  if (!Number.isFinite(scheduledMs) || scheduledMs < anchorMs) return null;
  return Math.floor(scheduledMs / (60 * 60 * 1000));
}

export function normalizeScheduleTimeToMinute(scheduleTime) {
  const scheduledMs = Date.parse(scheduleTime);
  return Number.isFinite(scheduledMs) ? Math.floor(scheduledMs / 60_000) * 60_000 : null;
}

export function isAnchorEligibleScheduleTime(scheduleTime, anchorMs = RETENTION_ANCHOR_MS) {
  const normalizedMs = normalizeScheduleTimeToMinute(scheduleTime);
  if (normalizedMs === null || !Number.isFinite(anchorMs)) return false;
  const normalizedAnchorMs = Math.floor(anchorMs / 60_000) * 60_000;
  if (normalizedMs < normalizedAnchorMs) return false;
  return (normalizedMs - normalizedAnchorMs) % (48 * 60 * 60 * 1000) === 0;
}

function logSkippedScheduledRetention({ reason, scheduleTime, slot }) {
  const normalizedMs = normalizeScheduleTimeToMinute(scheduleTime);
  console.info("[rtdb-retention] scheduled-run-skipped", {
    reason,
    scheduleTime: scheduleTime ?? null,
    normalizedScheduleTime: normalizedMs === null ? null : new Date(normalizedMs).toISOString(),
    scheduledSlot: slot ?? null
  });
}

export function eligibleAtFromVerifiedTimestamp(timestamp) {
  const value = validTimestamp(timestamp);
  return value ? value + RETENTION_MS : null;
}

export function roomLifecycleActivityAt(room) {
  const candidates = [room?.meta?.createdAt, room?.meta?.lastVerifiedActivityAt, room?.board?.updatedAt,
    ...Object.values(room?.participants || {}).map((value) => value?.joinedAt),
    ...Object.values(room?.meta?.matchSeats || {}).map((value) => value?.claimedAt)];
  const verified = candidates.map(validTimestamp).filter(Boolean);
  return verified.length ? Math.max(...verified) : null;
}

function cancelledRoomQualifiesForReviewRetention(room) {
  const replay = countRoomLegalPlies(room);
  // Corrupted/unverified histories stay protected until reconciled.
  if (replay.status !== "verified") return true;
  return replay.legalPlies >= LEFT_RETENTION_MIN_PLIES;
}

export function roomLifecycleExpiryAt(room) {
  const createdAt = validTimestamp(room?.meta?.createdAt);
  if (!createdAt || room?.pendingEvent || !["pending", "active", "expired"].includes(room.status)) return null;
  if (room.status === "expired") return validTimestamp(room.meta?.retentionExpiredAt);
  const unusedAdminMatch = room.roomType === "adminMatch" && !Object.keys(room.participants || {}).length
    && !Object.keys(room.meta?.matchSeats || {}).length;
  if (unusedAdminMatch) return validTimestamp(room.meta?.expiresAt) || createdAt + 24 * 60 * 60 * 1000;
  const activityAt = roomLifecycleActivityAt(room);
  if (!activityAt) return null;
  return eligibleAtFromVerifiedTimestamp(Math.max(activityAt,
    Number(room.meta?.retentionPresenceProtectedAt) || 0));
}

export function retentionCursorAfterRun({ deletionEnabled, discoveredCount, processedCount = 0, processingCursor, discoveryCursor, startCursor }) {
  if (!deletionEnabled) return discoveryCursor;
  // Wave 4: when every discovered candidate was processed and discovery
  // reached the horizon end (discoveryCursor null), wrap immediately instead
  // of parking the cursor mid-window. Parking starves due entries queued
  // behind the cursor until a later empty-window run resets it (observed in
  // production 2026-12-12: 79 due entries sat behind a far-future cursor).
  if (discoveredCount > 0 && processedCount >= discoveredCount && discoveryCursor === null) return null;
  if (processingCursor) return processingCursor;
  // If discovery succeeded but the execution budget expired before the first
  // batch, keep the original start position. Advancing to the end of discovery
  // would skip those due rows for the whole backlog cycle.
  if (discoveredCount > 0) return startCursor;
  return discoveryCursor;
}

export function lifecycleGenerationFor(category, identity, record) {
  if (category === "playInvites") {
    const createdAt = validTimestamp(record?.createdAt);
    if (record?.inviteId !== identity || !createdAt
      || typeof record?.requestHash !== "string" || !/^[a-f0-9]{64}$/.test(record.requestHash)) return null;
    return `${createdAt}:${record.requestHash}`;
  }
  if (category === "challenges") {
    const createdAt = validTimestamp(record?.createdAt);
    const revision = Number(record?.generation);
    if (record?.from !== identity || !createdAt) return null;
    if (Number.isSafeInteger(revision) && revision >= 1) return `${createdAt}:${revision}`;
    if (record.roomId && typeof record.roomId === "string") return `${createdAt}:${sha256(`${record.roomId}\n${record.fen || ""}`).slice(0, 24)}`;
    return null;
  }
  if (category === "localGames") {
    if (record?.meta?.kind !== "local" || record.meta.gameId !== identity
      || record.uid == null || !UID_RE.test(String(record.uid))) return null;
    return safeGeneration(record.meta.retentionGeneration);
  }
  if (category === "savedPlayGames") {
    if (record?.gameId !== identity) return null;
    const lifecycleAt = validTimestamp(record.retentionLifecycleAt);
    if (lifecycleAt) return `${identity}:${lifecycleAt}`;
    const migrationAt = record.retentionMigrationVersion === 1 ? validTimestamp(record.retentionMigrationAt) : null;
    if (migrationAt) return `${identity}:migration:${migrationAt}`;
    const startedAt = validTimestamp(record.startedAt);
    return startedAt ? `${identity}:started:${startedAt}` : null;
  }
  if (category === "studentAnnotations" || category === "roomAnnotations") {
    const updatedAt = validTimestamp(record?.updatedAt);
    if (!updatedAt) return null;
    return `${updatedAt}:${sha256(record).slice(0, 24)}`;
  }
  if (category === "roomHistory") {
    if (record?.roomId !== identity || record?.schemaVersion !== 1
      || !ROOM_HISTORY_TERMINAL_STATES.has(record.status) || !validTimestamp(record.retiredAt)) return null;
    return safeGeneration(record.retentionGeneration);
  }
  if (category === "roomLifecycle") {
    const createdAt = validTimestamp(record?.meta?.createdAt);
    if (!createdAt || !SAFE_ID_RE.test(identity) || record.status === "ended"
      || ["cancelled", "rejected"].includes(record.status)) return null;
    return `${identity}:${createdAt}`;
  }
  if (category === "roomLinks") {
    if (record?.roomId == null || !SAFE_ID_RE.test(String(record.roomId))) return null;
    const expiresAt = validTimestamp(record.expiresAt);
    return expiresAt ? `${identity}:${expiresAt}:${record.roomId}` : null;
  }
  if (category === "tacticsReview") {
    if (record?.attemptId !== identity || record?.uid == null || !UID_RE.test(String(record.uid))) return null;
    return safeGeneration(record.retentionGeneration);
  }
  return null;
}

export function expiryQueueKey(category, identity, generation, ownerUid = null) {
  if (!RETENTION_CATEGORIES.includes(category) || typeof identity !== "string" || !SAFE_ID_RE.test(identity)
    || identity.includes("/") || !safeGeneration(generation)) return null;
  if (ownerRequired(category) && !UID_RE.test(String(ownerUid || ""))) return null;
  if (!ownerRequired(category) && ownerUid !== null) return null;
  return `q_${sha256(`${category}\n${ownerUid || ""}\n${identity}\n${generation}`).slice(0, 40)}`;
}

function verifiedRoomMarker(marker, roomId) {
  return marker?.schemaVersion === 1 && marker.roomId === roomId
    && ROOM_HISTORY_TERMINAL_STATES.has(marker.status) && validTimestamp(marker.retiredAt)
    && safeGeneration(marker.retentionGeneration) ? marker : null;
}

export function expiryQueueEntryFor(category, identity, ownerUid, record, context = {}) {
  if (!RETENTION_CATEGORIES.includes(category) || typeof identity !== "string" || !SAFE_ID_RE.test(identity)) return null;
  // Queue entries for non-owner categories carry no ownerUid leaf, so callers
  // reading them back pass undefined; normalize to the canonical null.
  if (!ownerRequired(category)) ownerUid = null;
  let generation = lifecycleGenerationFor(category, identity, record);
  if (!generation) return null;
  let phase = "retention";
  let expiresAt = null;

  if (category === "playInvites") {
    if (!INVITE_RE.test(identity) || !isBoundedPlayInvitation(record, identity)) return null;
    if (record.status === "pending") {
      phase = "pending-expiry";
      expiresAt = validTimestamp(record.expiresAt);
    } else if (TERMINAL_INVITE_STATES.has(record.status)) {
      // Invitation state has no historical value once its operation is safe.
      // Keep accepted records only while their room is still live.
      expiresAt = validTimestamp(record[`${record.status}At`]);
    } else if (record.status === "accepted") {
      const acceptedAt = validTimestamp(record.acceptedAt);
      if (!acceptedAt || !context.roomCreated) return null;
      expiresAt = acceptedAt;
    } else return null;
  } else if (category === "challenges") {
    if (!UID_RE.test(identity) || !UID_RE.test(String(ownerUid || ""))
      || !isBoundedChallenge(record, identity)) return null;
    if (record.status === "pending") {
      phase = "pending-expiry";
      expiresAt = validTimestamp(record.expiresAt);
    } else if (TERMINAL_CHALLENGE_STATES.has(record.status)) {
      let terminalAt = validTimestamp(record[`${record.status}At`]);
      if (record.status === "accepted") terminalAt = validTimestamp(record.acceptedAt);
      if (!terminalAt) return null;
      if (record.roomId && record.status === "accepted" && !context.roomCreated) return null;
      expiresAt = terminalAt;
    } else return null;
  } else if (category === "localGames") {
    if (record?.uid !== ownerUid || record?.meta?.kind !== "local" || record.meta.gameId !== identity
      || record.meta.retentionSchemaVersion !== 1 || !safeGeneration(record.meta.retentionGeneration)
      || !["active", "ended", "abandoned"].includes(record.meta.status)
      || !Number.isSafeInteger(record.meta.retentionBytes) || record.meta.retentionBytes <= 0
      || record.meta.retentionBytes > 512 * 1024
      || Buffer.byteLength(JSON.stringify(record), "utf8") > 512 * 1024) return null;
    const migrationAt = record.meta.retentionMigrationVersion === 1 && !validTimestamp(record.meta.retentionMigrationSupersededAt)
      ? validTimestamp(record.meta.retentionMigrationAt) : null;
    const completionAt = Number.isSafeInteger(record.meta.retentionCompletedAt) ? record.meta.retentionCompletedAt : null;
    if (record.meta.status === "ended" && !completionAt && !migrationAt) return null;
    // Unfinished games expire from last verified activity (Decision 10). When
    // an active record carries an older activity stamp than its migration
    // grace stamp, activity governs; ended records keep migration/completion.
    const activityAt = validTimestamp(record.meta.lastActivityAt);
    const lifecycleAt = record.meta.status === "active" && activityAt && (!migrationAt || activityAt <= migrationAt)
      ? activityAt
      : migrationAt || completionAt || activityAt;
    expiresAt = eligibleAtFromVerifiedTimestamp(lifecycleAt);
  } else if (category === "savedPlayGames") {
    if (!UID_RE.test(String(ownerUid || "")) || ![1, 2].includes(record?.retentionSchemaVersion)
      || !((record.status === "finished" && record.finished === true)
        || ((record.status === "active" || record.status === "left") && record.finished === false))
      || (record.retentionBytes !== undefined && (!Number.isSafeInteger(record.retentionBytes)
        || record.retentionBytes <= 0 || record.retentionBytes > 400 * 1024))
      || !isBoundedSavedPlayGame(record, identity)) return null;
    if (record.retentionSchemaVersion === 2
      && (!record.retentionHash || computeRecordHash(record) !== record.retentionHash)) {
      return null;
    }
    if (record.status === "finished" && record.finished === true) {
      const authoritativeAt = authoritativeSavedCompletionAt(record, context.now);
      expiresAt = validTimestamp(record.expiresAt) || eligibleAtFromVerifiedTimestamp(authoritativeAt);
    } else if (record.status === "left" && record.finished === false && record.retentionSchemaVersion === 2 && validTimestamp(record.retentionLifecycleAt)) {
      expiresAt = validTimestamp(record.expiresAt) || eligibleAtFromVerifiedTimestamp(validTimestamp(record.leftAt) || validTimestamp(record.retentionLifecycleAt));
    } else if ((record.status === "active" || record.status === "left") && record.finished === false
      && !Number.isSafeInteger(record.retentionLifecycleAt)
      && record.retentionMigrationVersion !== 1) {
      const startedAt = validTimestamp(record.startedAt);
      if (!startedAt) return null;
      const activityAt = validTimestamp(record.updatedAt) && Number(record.updatedAt) >= startedAt
        ? Number(record.updatedAt) : startedAt;
      expiresAt = eligibleAtFromVerifiedTimestamp(activityAt);
    } else return null;
  } else if (category === "studentAnnotations" || category === "roomAnnotations") {
    const scope = category === "studentAnnotations" ? "student" : "room";
    if ((scope === "student" && (ownerUid !== identity || !UID_RE.test(identity)))
      || (scope === "room" && ownerUid !== null)
      || !isBoundedBoardAnnotation(record, scope, identity)) return null;
    if (scope === "student") expiresAt = eligibleAtFromVerifiedTimestamp(record.updatedAt);
    else {
      const retiredAt = validTimestamp(context.roomRetiredAt);
      if (!retiredAt) return null;
      // Room annotations are interaction-session state. Once the trusted room
      // lifecycle is terminal, the annotation no longer has a review purpose.
      expiresAt = retiredAt;
    }
  } else if (category === "roomHistory") {
    const marker = verifiedRoomMarker(record, identity);
    if (!marker || marker.historyDeletedAt || ownerUid !== null
      || validTimestamp(context.roomRetiredAt) !== Number(marker.retiredAt)) return null;
    // Wave 4 deployment fix: if the room is already gone (deleted by the
    // room-lifecycle path or an earlier run whose queue cleanup missed this
    // entry), there is nothing left to delete. Returning null makes scheduled
    // processing stale-remove the entry instead of re-attempting the gate
    // forever ("room-retirement-unverified" on a null status). The fence is
    // retained for anti-resurrection. contextFor always sets `room` for this
    // category; direct callers without the key keep legacy behavior.
    if ("room" in context && context.room == null) return null;
    generation = lifecycleGenerationFor(category, identity, marker);
    // The entire room remains reviewable for the configured retention period
    // after a completed game; cancellation/expiry without a completed game is deleted immediately.
    const activityAt = roomLifecycleActivityAt(context.room) || Number(marker.retiredAt);
    expiresAt = marker.status === "ended" || (marker.status === "cancelled" && cancelledRoomQualifiesForReviewRetention(context.room))
      ? eligibleAtFromVerifiedTimestamp(Math.max(Number(marker.retiredAt), activityAt))
      : Number(marker.retiredAt);
  } else if (category === "roomLifecycle") {
    if (ownerUid !== null) return null;
    expiresAt = roomLifecycleExpiryAt(record);
  } else if (category === "roomLinks") {
    if (ownerUid !== null || !record || !SAFE_ID_RE.test(identity)) return null;
    expiresAt = validTimestamp(record.expiresAt);
  } else if (category === "tacticsReview") {
    if (!UID_RE.test(String(ownerUid || "")) || record?.uid !== ownerUid || !isBoundedTacticsReview(record, identity)) return null;
    if (record.retentionHash && computeRecordHash(record) !== record.retentionHash) return null;
    expiresAt = validTimestamp(record.expiresAt) || eligibleAtFromVerifiedTimestamp(record.retentionLifecycleAt || record.completedAt);
  }

  if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) return null;
  const key = expiryQueueKey(category, identity, generation, ownerRequired(category) ? ownerUid : null);
  if (!key) return null;
  return { key, value: {
    schemaVersion: QUEUE_SCHEMA_VERSION,
    category,
    identity,
    ...(ownerRequired(category) ? { ownerUid } : {}),
    expiresAt,
    generation,
    phase
  } };
}

export function canonicalPath(category, identity, ownerUid) {
  switch (category) {
    case "playInvites": return `playInvites/${identity}`;
    case "challenges": return `challenges/${ownerUid}/${identity}`;
    case "localGames": return `users/${ownerUid}/playTraining/localGames/${identity}`;
    case "savedPlayGames": return `liveBoards/${ownerUid}/savedPlayGames/${identity}`;
    case "studentAnnotations": return `boardAnnotations/students/${ownerUid}`;
    case "roomAnnotations": return `boardAnnotations/rooms/${identity}`;
    case "roomHistory": return `retentionFences/roomHistory/${identity}`;
    case "roomLifecycle": return `rooms/${identity}`;
    case "roomLinks": return `roomLinks/${identity}`;
    case "tacticsReview": return `users/${ownerUid}/tacticsReview/${identity}`;
    default: return null;
  }
}

export async function roomRetirementAt(database, roomId) {
  if (!roomId || !SAFE_ID_RE.test(String(roomId))) return null;
  const [markerSnap, statusSnap, pendingSnap] = await Promise.all([
    database.ref(`retentionFences/roomHistory/${roomId}`).get(),
    database.ref(`rooms/${roomId}/status`).get(),
    database.ref(`rooms/${roomId}/pendingEvent`).get()
  ]);
  const marker = verifiedRoomMarker(markerSnap.val(), roomId);
  if (!marker) return null;
  if (!statusSnap.exists()) {
    // Room already deleted by retention: the verified fence is the surviving
    // retirement proof for annotation/invite cleanup that follows it.
    return marker.retiredAt;
  }
  if (statusSnap.val() !== marker.status || pendingSnap.exists()) return null;
  if (marker.status === "ended") {
    const [endedAtSnap, lockGenerationSnap] = await Promise.all([
      database.ref(`rooms/${roomId}/meta/retentionEndedAt`).get(),
      database.ref(`rooms/${roomId}/meta/retentionLockGeneration`).get()
    ]);
    if (validTimestamp(endedAtSnap.val()) !== Number(marker.retiredAt)
      || (lockGenerationSnap.exists() && lockGenerationSnap.val() !== marker.retentionGeneration)) return null;
  }
  return marker.retiredAt;
}

export async function contextFor(database, category, record, identity, ownerUid = null) {
  if (["playInvites", "challenges"].includes(category) && record?.roomId) {
    const [roomSnapshot, roomRetiredAt] = await Promise.all([
      database.ref(`rooms/${record.roomId}`).get(), roomRetirementAt(database, record.roomId)
    ]);
    const room = roomSnapshot.val();
    let roomCreated = category === "playInvites"
      ? room?.meta?.inviteId === identity
      : room?.meta?.challengeFromUid === identity && room?.meta?.challengeTargetUid === ownerUid;
    if (category === "playInvites" && !room && record.status === "accepted") {
      // Room already deleted by retention: a fence retiring at/after
      // acceptance proves the linked room existed past the acceptance.
      const fence = (await database.ref(`retentionFences/roomHistory/${record.roomId}`).get()).val();
      const acceptedAt = validTimestamp(record.acceptedAt);
      roomCreated = Boolean(fence?.schemaVersion === 1 && fence.roomId === record.roomId
        && validTimestamp(fence.retiredAt) && acceptedAt && Number(fence.retiredAt) >= acceptedAt);
    }
    return { roomRetiredAt, roomCreated: Boolean(roomCreated && !room?.pendingEvent) };
  }
  if (category === "roomAnnotations" || category === "roomHistory") {
    const [roomRetiredAt, roomSnapshot] = await Promise.all([
      roomRetirementAt(database, identity), database.ref(`rooms/${identity}`).get()
    ]);
    return { roomRetiredAt, room: roomSnapshot.val() };
  }
  return {};
}

async function refreshQueueEntry({ database, category, identity, ownerUid = null, recordOverride, hasRecordOverride = false, priorGeneration = null }) {
  if (!RETENTION_CATEGORIES.includes(category) || typeof identity !== "string" || !SAFE_ID_RE.test(identity)) return null;
  if ((ownerRequired(category) && !UID_RE.test(String(ownerUid || ""))) || (!ownerRequired(category) && ownerUid !== null)) return null;
  const path = canonicalPath(category, identity, ownerUid);
  if (!path) return null;
  const record = hasRecordOverride ? recordOverride : (await database.ref(path).get()).val();
  const context = await contextFor(database, category, record, identity, ownerUid);
  const entry = expiryQueueEntryFor(category, identity, ownerUid, record, context);
  const generation = lifecycleGenerationFor(category, identity, record);
  const ownerForKey = ownerRequired(category) ? ownerUid : null;
  const knownKey = generation && expiryQueueKey(category, identity, generation, ownerForKey);
  const staleKey = priorGeneration && priorGeneration !== generation
    ? expiryQueueKey(category, identity, priorGeneration, ownerForKey) : null;
  if (entry) {
    const queueRef = database.ref(`expiryQueue/${entry.key}`);
    const prior = (await queueRef.get()).val();
    if (JSON.stringify(prior) !== JSON.stringify(entry.value)) await queueRef.set(entry.value);
    if (staleKey && staleKey !== entry.key) await database.ref(`expiryQueue/${staleKey}`).remove();
  } else {
    if (knownKey) await database.ref(`expiryQueue/${knownKey}`).remove();
    if (staleKey && staleKey !== knownKey) await database.ref(`expiryQueue/${staleKey}`).remove();
  }
  return entry;
}

export const refreshInvitationExpiryQueue = (inviteId, database = db(), priorGeneration = null) =>
  refreshQueueEntry({ database, category: "playInvites", identity: inviteId, priorGeneration });
export const refreshChallengeExpiryQueue = (targetUid, challengeId, database = db(), priorGeneration = null) =>
  refreshQueueEntry({ database, category: "challenges", identity: challengeId, ownerUid: targetUid, priorGeneration });
export const refreshLocalGameExpiryQueue = (uid, gameId, record, database = db()) =>
  refreshQueueEntry({ database, category: "localGames", identity: gameId, ownerUid: uid, recordOverride: record, hasRecordOverride: true });
export const refreshSavedGameExpiryQueue = (uid, gameId, record, database = db(), priorGeneration = null) =>
  refreshQueueEntry({ database, category: "savedPlayGames", identity: gameId, ownerUid: uid, recordOverride: record, hasRecordOverride: true, priorGeneration });
export const refreshBoardAnnotationExpiryQueue = (scope, id, record, database = db()) =>
  refreshQueueEntry({ database, category: scope === "student" ? "studentAnnotations" : "roomAnnotations",
    identity: id, ownerUid: scope === "student" ? id : null, recordOverride: record, hasRecordOverride: true });
export const refreshRoomHistoryExpiryQueue = (roomId, database = db()) =>
  refreshQueueEntry({ database, category: "roomHistory", identity: roomId });
export const refreshRoomActivityExpiryQueue = (roomId, database = db()) =>
  refreshQueueEntry({ database, category: "roomLifecycle", identity: roomId });
export const refreshRoomLinkExpiryQueue = (linkId, database = db(), priorGeneration = null) =>
  refreshQueueEntry({ database, category: "roomLinks", identity: linkId, priorGeneration });
export const refreshTacticsReviewExpiryQueue = (uid, attemptId, record, database = db()) =>
  refreshQueueEntry({ database, category: "tacticsReview", identity: attemptId, ownerUid: uid, recordOverride: record, hasRecordOverride: true });

/** Refresh only records whose lifecycle is directly linked to a safely retired room. */
export async function refreshRoomLifecycleQueues(roomId, database = db()) {
  const retiredAt = await roomRetirementAt(database, roomId);
  if (!retiredAt) return { refreshed: false, reason: "room-retirement-unverified" };
  const [inviteId, challengeTargetUid, challengeFromUid] = await Promise.all([
    database.ref(`rooms/${roomId}/meta/inviteId`).get(),
    database.ref(`rooms/${roomId}/meta/challengeTargetUid`).get(),
    database.ref(`rooms/${roomId}/meta/challengeFromUid`).get()
  ]).then((rows) => rows.map((row) => row.val()));
  await refreshRoomHistoryExpiryQueue(roomId, database);
  await refreshBoardAnnotationExpiryQueue("room", roomId, (await database.ref(`boardAnnotations/rooms/${roomId}`).get()).val(), database);
  if (inviteId) await refreshInvitationExpiryQueue(inviteId, database);
  if (challengeTargetUid && challengeFromUid) await refreshChallengeExpiryQueue(challengeTargetUid, challengeFromUid, database);
  return { refreshed: true, retiredAt };
}

/** Remove an ended-room queue generation when an in-window rematch reuses the room. */
export async function clearResumedRoomLifecycleQueues(roomId, database = db()) {
  const room = (await database.ref(`rooms/${roomId}`).get()).val();
  if (room?.status !== "active" || room?.meta?.retentionLockGeneration) return { cleared: false };
  const markerRef = database.ref(`retentionFences/roomHistory/${roomId}`);
  const marker = (await markerRef.get()).val();
  if (marker?.status !== "ended" || !safeGeneration(marker.retentionGeneration)) return { cleared: false };
  const removed = await markerRef.transaction((current) => {
    if (current == null) return null;
    if (current?.status !== "ended" || current.retentionGeneration !== marker.retentionGeneration
      || current.historyDeletedAt) return;
    return null;
  }, undefined, false);
  if (!removed.committed) return { cleared: false };
  const historyKey = expiryQueueKey("roomHistory", roomId, marker.retentionGeneration);
  if (historyKey) await database.ref(`expiryQueue/${historyKey}`).remove();
  const [inviteId, challengeTargetUid, challengeFromUid, annotation] = await Promise.all([
    database.ref(`rooms/${roomId}/meta/inviteId`).get(),
    database.ref(`rooms/${roomId}/meta/challengeTargetUid`).get(),
    database.ref(`rooms/${roomId}/meta/challengeFromUid`).get(),
    database.ref(`boardAnnotations/rooms/${roomId}`).get()
  ]);
  if (inviteId.val()) await refreshInvitationExpiryQueue(inviteId.val(), database);
  if (challengeTargetUid.val() && challengeFromUid.val()) {
    await refreshChallengeExpiryQueue(challengeTargetUid.val(), challengeFromUid.val(), database);
  }
  await refreshBoardAnnotationExpiryQueue("room", roomId, annotation.val(), database);
  return { cleared: true };
}

export const queueInvitationLifecycle = onValueWritten("/playInvites/{inviteId}", async (event) => {
  const prior = event?.data?.before?.val ? event.data.before.val() : null;
  const priorGen = prior ? lifecycleGenerationFor("playInvites", event.params.inviteId, prior) : null;
  await refreshInvitationExpiryQueue(event.params.inviteId, db(), priorGen);
});
export const queueChallengeLifecycle = onValueWritten("/challenges/{targetUid}/{challengeId}", async (event) => {
  const prior = event?.data?.before?.val ? event.data.before.val() : null;
  const priorGen = prior ? lifecycleGenerationFor("challenges", event.params.challengeId, prior) : null;
  await refreshChallengeExpiryQueue(event.params.targetUid, event.params.challengeId, db(), priorGen);
});
// The generation path changes once when a local game is first claimed. Indexing
// here repairs an interrupted claim without a trigger or queue write per move.
export const queueLocalGameLifecycle = onValueWritten(
  "/users/{uid}/playTraining/localGames/{gameId}/meta/retentionGeneration", async (event) => {
    const { uid, gameId } = event.params;
    const record = (await db().ref(`users/${uid}/playTraining/localGames/${gameId}`).get()).val();
    await refreshLocalGameExpiryQueue(uid, gameId, record);
  });
// Finished saved games are immutable after this server-stamped field is set.
// A lifecycle-path trigger therefore repairs queue indexing once per completion.
export const queueSavedGameLifecycle = onValueWritten(
  "/liveBoards/{studentUid}/savedPlayGames/{gameId}/retentionLifecycleAt", async (event) => {
    const { studentUid, gameId } = event.params;
    const record = (await db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`).get()).val();
    const priorStartedAt = record?.startedAt ? `${gameId}:started:${record.startedAt}` : null;
    await refreshSavedGameExpiryQueue(studentUid, gameId, record, db(), priorStartedAt);
  });
// Retirement fences are written only by trusted room lifecycle handlers.
// This trigger recovers queue/index work if a callable stops after the durable
// marker was written; it runs once per retired room, never per move.
export const queueRoomRetirementLifecycle = onValueWritten("/retentionFences/roomHistory/{roomId}", async (event) => {
  if (event.data.after.exists()) await refreshRoomLifecycleQueues(event.params.roomId);
});
// Creation installs one long-lived room expiry entry. Activity is rechecked at
// the due boundary, so normal moves do not invoke this trigger or write a queue
// row; the scheduler shifts the deadline only when a room actually needs it.
export const queueRoomActivityLifecycle = onValueWritten("/rooms/{roomId}/meta/createdAt", async (event) => {
  if (event.data.after.exists()) await refreshRoomActivityExpiryQueue(event.params.roomId);
});
export const queueRoomLinkExpiry = onValueWritten("/roomLinks/{linkId}", async (event) => {
  await refreshRoomLinkExpiryQueue(event.params.linkId);
});
export const expireUnansweredVoiceCall = databaseOnValueWritten({
  ref: "/rooms/{roomId}/voiceCall/createdAt",
  instance: databaseInstanceId(),
  region: databaseTriggerRegion(),
  timeoutSeconds: 120,
  retry: true
}, async (event) => {
  const createdAt = validTimestamp(event.data.after.val());
  if (!createdAt || event.data.before.exists()) return;
  const { roomId } = event.params;
  const initial = (await db().ref(`rooms/${roomId}/voiceCall`).get()).val();
  if (!initial?.callId || Number(initial.createdAt) !== createdAt) return;
  const waitMs = Math.max(0, createdAt + 60_000 - Date.now());
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  return permanentlyDeleteExpiredVoiceCall({ roomId, expectedGeneration: `${roomId}:${initial.callId}:${createdAt}` });
});
export async function removeExpiredRoomGameRequest({ database = db(), roomId, requestType, requestAt,
  requesterUid, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (!SAFE_ID_RE.test(String(roomId || "")) || !["undo", "redo", "draw", "rematch"].includes(requestType)
    || !validTimestamp(requestAt) || !requesterUid || now < requestAt + 60_000) {
    return { deleted: false, reason: "request-not-expired-or-unverified" };
  }
  const requestRef = database.ref(`rooms/${roomId}/requests/${requestType}`);
  const result = await requestRef.transaction((current) => {
    if (current == null) return null;
    if (!current || current.processing || Number(current.ts) !== requestAt || current.by !== requesterUid
      || now < requestAt + 60_000) return;
    return null;
  }, undefined, false);
  if (!result.committed) return { deleted: false, reason: "request-changed-or-processing" };
  if (requestType === "undo") {
    const clockRef = database.ref(`rooms/${roomId}/clockState`);
    await clockRef.transaction((current) => {
      if (current == null) return null;
      if (!current || current.status !== "paused" || current.pauseReason !== "undo") return;
      return { ...current, status: "running", pauseReason: null, startedAt: now, pausedAt: null,
        revision: Number(current.revision || 0) + 1 };
    }, undefined, false);
  }
  return { deleted: true, reason: "unanswered-room-request-expired" };
}

export const expireUnansweredRoomRequest = databaseOnValueWritten({
  ref: "/rooms/{roomId}/requests/{requestType}/ts",
  instance: databaseInstanceId(),
  region: databaseTriggerRegion(),
  timeoutSeconds: 120,
  retry: true
}, async (event) => {
  const requestType = event.params.requestType;
  const requestAt = validTimestamp(event.data.after.val());
  if (event.data.before.exists() || !requestAt || !["undo", "redo", "draw", "rematch"].includes(requestType)) return;
  const roomId = event.params.roomId;
  const request = (await db().ref(`rooms/${roomId}/requests/${requestType}`).get()).val();
  if (!request || Number(request.ts) !== requestAt || !request.by) return;
  const waitMs = Math.max(0, requestAt + 60_000 - Date.now());
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  return removeExpiredRoomGameRequest({ roomId, requestType, requestAt, requesterUid: request.by });
});

function validQueueEntry(key, value) {
  if (!value || value.schemaVersion !== QUEUE_SCHEMA_VERSION || !RETENTION_CATEGORIES.includes(value.category)
    || typeof value.identity !== "string" || !SAFE_ID_RE.test(value.identity) || !QUEUE_PHASES.has(value.phase)
    || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= 0
    || !safeGeneration(value.generation) || Buffer.byteLength(JSON.stringify(value), "utf8") > 1_024
    || expiryQueueKey(value.category, value.identity, value.generation,
      ownerRequired(value.category) ? value.ownerUid : null) !== key) return false;
  if (ownerRequired(value.category) && (typeof value.ownerUid !== "string" || !UID_RE.test(value.ownerUid))) return false;
  if (!ownerRequired(value.category) && Object.hasOwn(value, "ownerUid")) return false;
  if (value.category === "playInvites" && !INVITE_RE.test(value.identity)) return false;
  if (value.category === "challenges" && !UID_RE.test(value.identity)) return false;
  if (value.category === "studentAnnotations" && value.identity !== value.ownerUid) return false;
  return true;
}

export async function listDryRunCandidates({ database = db(), now = Date.now(), maxPages = RETENTION_MAX_PAGES, cursor = null } = {}) {
  const candidates = [];
  let inspected = 0;
  let nextCursor = cursor && Number.isSafeInteger(Number(cursor.expiresAt)) && typeof cursor.key === "string"
    ? { expiresAt: Number(cursor.expiresAt), key: cursor.key } : null;
  let currentCursor = nextCursor;
  const pageLimit = Math.max(1, Math.min(RETENTION_MAX_PAGES, Number(maxPages) || RETENTION_MAX_PAGES));
  for (let page = 0; page < pageLimit; page += 1) {
    // Transition discovery: queue entries written under the previous 48-hour
    // policy carry expiresAt up to LEGACY_RETENTION_MS ahead of their
    // lifecycle timestamp. Scan that far ahead so those entries are
    // discovered now; processQueueEntry recalculates eligibility from the
    // authoritative source record under the current retention policy and
    // corrects the stored entry. With 48-hour retention restored the
    // horizon is zero and discovery is exactly as before.
    const horizonAt = now + retentionDiscoveryHorizonMs();
    let query = database.ref("expiryQueue").orderByChild("expiresAt").startAt(1).endAt(horizonAt).limitToFirst(RETENTION_PAGE_SIZE);
    if (currentCursor) query = database.ref("expiryQueue").orderByChild("expiresAt")
      .startAfter(currentCursor.expiresAt, currentCursor.key).endAt(horizonAt).limitToFirst(RETENTION_PAGE_SIZE);
    const snapshot = await query.get();
    const rows = [];
    snapshot.forEach((child) => { rows.push({ key: child.key, value: child.val() }); });
    if (!rows.length) {
      nextCursor = null;
      break;
    }
    inspected += rows.length;
    for (const row of rows) candidates.push({ ...row, valid: validQueueEntry(row.key, row.value) });
    const last = rows.at(-1);
    const expiresAt = Number(last.value?.expiresAt);
    if (!Number.isSafeInteger(expiresAt)) {
      currentCursor = null;
      nextCursor = null;
      break;
    }
    nextCursor = { expiresAt, key: last.key };
    currentCursor = nextCursor;
    if (rows.length < RETENTION_PAGE_SIZE) {
      nextCursor = null;
      break;
    }
  }
  return { inspected, candidates, candidateCount: candidates.length, nextCursor,
    pageLimit, capacityLimitHit: inspected === pageLimit * RETENTION_PAGE_SIZE };
}

export async function runRtdbRetentionDryRun({ database = db(), now = Date.now(), maxPages, cursor = null } = {}) {
  const started = Date.now();
  const queue = await listDryRunCandidates({ database, now, maxPages, cursor });
  const counts = Object.fromEntries(RETENTION_CATEGORIES.map((category) => [category,
    queue.candidates.filter((item) => item.valid && item.value.category === category).length]));
  const result = { mode: "dry-run", deletionEnabled: false, inspected: queue.inspected, counts,
    invalidQueueEntries: queue.candidates.filter((item) => !item.valid).length,
    capacityLimitHit: queue.capacityLimitHit, durationMs: Date.now() - started };
  console.info("[rtdb-retention] candidate-discovery", result);
  return { ...result, queue };
}

async function removeMalformedQueueEntry(database, item) {
  const ref = database.ref(`expiryQueue/${item.key}`);
  const observed = JSON.stringify(item.value);
  await ref.transaction((current) => JSON.stringify(current) === observed ? null : current, undefined, false);
}

async function processQueueEntry(database, item, now, deadlineAt) {
  if (!item.valid) {
    await removeMalformedQueueEntry(database, item);
    return { removedMalformed: true };
  }
  const entry = item.value;
  const record = (await database.ref(canonicalPath(entry.category, entry.identity, entry.ownerUid)).get()).val();

  // Source record is gone - remove orphaned queue entry.
  if (!record) {
    await removeMalformedQueueEntry(database, item);
    return { stale: true };
  }

  const context = await contextFor(database, entry.category, record, entry.identity, entry.ownerUid || null);
  let expectedEntry = expiryQueueEntryFor(entry.category, entry.identity, entry.ownerUid, record, context);
  if (!expectedEntry && entry.category === "savedPlayGames") {
    expectedEntry = abandonedSavedQueueEntry(entry.ownerUid, entry.identity, record)
      || shellSavedQueueEntry(entry.ownerUid, entry.identity, record);
  }

  // Record no longer meets criteria for a queue entry - remove orphaned queue entry.
  if (!expectedEntry) {
    await removeMalformedQueueEntry(database, item);
    return { stale: true };
  }

  // Queue entry is out of sync with the source record (generation or metadata mismatch).
  // Update the queue entry to reflect the current source state before attempting deletion.
  let effectiveEntry = entry;
  let effectiveKey = item.key;
  if (expectedEntry.key !== item.key || JSON.stringify(expectedEntry.value) !== JSON.stringify(entry)) {
    // Remove old entry if the key changed (generation changed).
    if (expectedEntry.key !== item.key) {
      await removeMalformedQueueEntry(database, item);
    }
    // Set the corrected queue entry.
    await database.ref(`expiryQueue/${expectedEntry.key}`).set(expectedEntry.value);
    effectiveEntry = expectedEntry.value;
    effectiveKey = expectedEntry.key;
  }

  // Not yet eligible - record hasn't reached its expiry time.
  if (effectiveEntry.expiresAt > now) return { notDue: true };

  // Proceed to deletion with the corrected generation and entry.
  const args = { database, now, deadlineAt, deleteEnabled: RETENTION_DELETE_ENABLED, expectedGeneration: effectiveEntry.generation,
    allowLegacyRecord: ["playInvites", "challenges"].includes(effectiveEntry.category)
      && record.retentionSchemaVersion === undefined };
  if (effectiveEntry.category === "roomLifecycle") {
    return permanentlyDeleteExpiredRoomActivity({ database, roomId: effectiveEntry.identity, now,
      deleteEnabled: RETENTION_DELETE_ENABLED, expectedGeneration: effectiveEntry.generation, deadlineAt });
  }
  switch (effectiveEntry.category) {
    case "playInvites": return permanentlyDeleteClosedInvitation({ ...args, inviteId: effectiveEntry.identity });
    case "challenges": return permanentlyDeleteClosedChallenge({ ...args, targetUid: effectiveEntry.ownerUid, fromUid: effectiveEntry.identity });
    case "localGames": return permanentlyDeleteLocalGame({ ...args, uid: effectiveEntry.ownerUid, gameId: effectiveEntry.identity });
    case "savedPlayGames": return permanentlyDeleteSavedGame({ ...args, uid: effectiveEntry.ownerUid, gameId: effectiveEntry.identity });
    case "studentAnnotations": return permanentlyDeleteInactiveStudentAnnotation({ ...args, uid: effectiveEntry.ownerUid, expectedGeneration: effectiveEntry.generation });
    case "roomAnnotations": return permanentlyDeleteClosedRoomAnnotation({ ...args, roomId: effectiveEntry.identity, expectedGeneration: effectiveEntry.generation });
    case "roomHistory": return permanentlyDeleteRetiredRoomHistory({ ...args, roomId: effectiveEntry.identity });
    case "roomLinks": return permanentlyDeleteExpiredRoomLink({ ...args, linkId: effectiveEntry.identity });
    case "tacticsReview": return permanentlyDeleteTacticsReview({ ...args, uid: effectiveEntry.ownerUid, attemptId: effectiveEntry.identity });
    default: return { deleted: false, reason: "category-not-allowlisted" };
  }
}

export async function cleanupOrphanTeachingLocks({ database = db(), now = Date.now(), deleteEnabled = false } = {}) {
  if (!deleteEnabled) return { scanned: 0, removed: 0, kept: 0, errors: 0 };
  const lockPaths = ["undoLocks", "answerLocks", "boardControlsLocks"];
  let scanned = 0;
  let removed = 0;
  let kept = 0;
  let errors = 0;
  const staleCutoff = now - RETENTION_MS;
  for (const lockPath of lockPaths) {
    try {
      const snapshot = await database.ref(lockPath).get();
      const locks = snapshot.val() || {};
      for (const [studentUid, value] of Object.entries(locks)) {
        scanned += 1;
        if (value === false) {
          try {
            await database.ref(`${lockPath}/${studentUid}`).transaction((current) => (current === false ? null : current), undefined, false);
            removed += 1;
          } catch {
            errors += 1;
          }
          continue;
        }
        // Clean stale locks: boardControlsLocks without active session/valid lease,
        // or undoLocks/answerLocks older than 48h without an active session or fresh presence.
        const session = (await database.ref(`studentTeachingControl/${studentUid}`).get()).val();
        const sessionActive = session?.status === "active" && Boolean(session?.activeSessionId);
        if (lockPath === "boardControlsLocks") {
          const isObj = value && typeof value === "object";
          const sessionMatches = isObj && sessionActive && value.sessionId === session.activeSessionId
            && (!value.adminUid || session.members?.[value.adminUid] || session.primaryTeacherUid === value.adminUid);
          if (!sessionActive || !sessionMatches) {
            let expiredOrOffline = !sessionActive;
            if (!expiredOrOffline && isObj && value.adminUid) {
              const pair = (await database.ref(`authorization/teacherStudentPairs/${value.adminUid}/${studentUid}`).get()).val();
              const adminPresence = (await database.ref(`presence/${value.adminUid}`).get()).val();
              if (!pair?.watch?.enabled || Number(pair?.watch?.leaseUntil || 0) <= now || !freshPresenceAt(adminPresence, now)) {
                expiredOrOffline = true;
              }
            }
            if (expiredOrOffline) {
              try {
                await database.ref(`${lockPath}/${studentUid}`).transaction((curr) => (
                  JSON.stringify(curr) === JSON.stringify(value) ? null : curr
                ), undefined, false);
                removed += 1;
                continue;
              } catch { errors += 1; continue; }
            }
          }
          kept += 1;
          continue;
        }
        // undoLocks / answerLocks: clean stale >48h locks only after verifying inactivity and no active session
        if (!sessionActive && UID_RE.test(studentUid)) {
          const lockTs = typeof value === "object" ? validTimestamp(value?.timestamp ?? value?.updatedAt) : null;
          const [studentPresence, liveBoard] = await Promise.all([
            database.ref(`presence/${studentUid}`).get(),
            database.ref(`liveBoards/${studentUid}/updatedAt`).get()
          ]);
          const boardUpdated = validTimestamp(liveBoard.val());
          const studentFresh = freshPresenceAt(studentPresence.val(), now);
          const inactiveOver48h = (lockTs && lockTs <= staleCutoff)
            || (value === true && boardUpdated !== null && boardUpdated <= staleCutoff);
          if (!studentFresh && inactiveOver48h) {
            let adminFresh = false;
            if (typeof value === "object" && value?.adminUid && UID_RE.test(String(value.adminUid))) {
              const ap = (await database.ref(`presence/${value.adminUid}`).get()).val();
              adminFresh = freshPresenceAt(ap, now);
            }
            if (!adminFresh) {
              try {
                await database.ref(`${lockPath}/${studentUid}`).transaction((curr) => (
                  JSON.stringify(curr) === JSON.stringify(value) ? null : curr
                ), undefined, false);
                removed += 1;
                continue;
              } catch { errors += 1; continue; }
            }
          }
        }
        kept += 1;
      }
    } catch {
      errors += 1;
    }
  }
  return { scanned, removed, kept, errors };
}

export async function cleanupExpiredManagementGates({ database = db(), now = Date.now(), deleteEnabled = false } = {}) {
  if (!deleteEnabled) return { scanned: 0, removed: 0, kept: 0, errors: 0 };
  const gatePaths = ["managementGates/challenges", "managementGates/boardAnnotations", "managementGates/roomLifecycle"];
  let scanned = 0;
  let removed = 0;
  let kept = 0;
  let errors = 0;
  for (const gatePath of gatePaths) {
    try {
      const snapshot = await database.ref(gatePath).get();
      const level1 = snapshot.val() || {};
      for (const [key1, level2] of Object.entries(level1)) {
        if (!level2 || typeof level2 !== "object") continue;
        // roomLifecycle gates may be 1-level ({ expiresAt }) or 2-level maps
        if (Object.hasOwn(level2, "expiresAt") || Object.hasOwn(level2, "leaseUntil")) {
          scanned += 1;
          const expiresAt = Number(level2.expiresAt ?? level2.leaseUntil);
          if (Number.isSafeInteger(expiresAt) && expiresAt <= now) {
            try {
              await database.ref(`${gatePath}/${key1}`).transaction((current) => {
                if (!current || typeof current !== "object") return current;
                const ea = Number(current.expiresAt ?? current.leaseUntil);
                if (Number.isSafeInteger(ea) && ea <= now) return null;
                return current;
              }, undefined, false);
              removed += 1;
            } catch { errors += 1; }
          } else kept += 1;
          continue;
        }
        for (const [key2, gate] of Object.entries(level2)) {
          scanned += 1;
          if (!gate || typeof gate !== "object") { kept += 1; continue; }
          const expiresAt = Number(gate.expiresAt ?? gate.leaseUntil);
          if (Number.isSafeInteger(expiresAt) && expiresAt <= now) {
            try {
              await database.ref(`${gatePath}/${key1}/${key2}`).transaction((current) => {
                if (!current || typeof current !== "object") return current;
                const ea = Number(current.expiresAt ?? current.leaseUntil);
                if (Number.isSafeInteger(ea) && ea <= now) return null;
                return current;
              }, undefined, false);
              removed += 1;
            } catch {
              errors += 1;
            }
          } else {
            kept += 1;
          }
        }
      }
    } catch {
      errors += 1;
    }
  }
  return { scanned, removed, kept, errors };
}

export async function runScheduledRetention({ event, database = db(), now = Date.now() } = {}) {
  const slot = scheduledSlot(event?.scheduleTime);
  if (slot === null || !isAnchorEligibleScheduleTime(event?.scheduleTime)) {
    logSkippedScheduledRetention({ reason: "off-anchor-day", scheduleTime: event?.scheduleTime, slot });
    return { skipped: "off-anchor-day" };
  }
  const stateRef = database.ref("retentionRuns/control");
  const owner = `${event.scheduleTime}:${Math.random().toString(36).slice(2)}`;
  const claim = await stateRef.transaction((current) => {
    const state = current || { lastCompletedSlot: -1, generation: 0 };
    if (state.owner && Number(state.leaseUntil || 0) > now) return;
    if (Number(state.lastCompletedSlot ?? -1) >= slot || Number(state.lastAttemptedSlot ?? -1) >= slot) return;
    return { ...state, owner, scheduledSlot: slot, lastAttemptedSlot: slot,
      generation: Number(state.generation || 0) + 1, leaseUntil: now + 10 * 60 * 1000 };
  }, undefined, false);
  if (!claim.committed) {
    const state = claim.snapshot.val() || {};
    const reason = state.owner && Number(state.leaseUntil || 0) > now ? "already-running"
      : Number(state.lastCompletedSlot ?? -1) >= slot ? "already-completed-slot" : "already-attempted-slot";
    logSkippedScheduledRetention({ reason, scheduleTime: event.scheduleTime, slot });
    return { skipped: reason };
  }
  const generation = claim.snapshot.val().generation;
  const startedAt = Date.now();
  const deadline = startedAt + RETENTION_EXECUTION_BUDGET_MS;
  const coverageDeadline = startedAt + Math.floor(RETENTION_EXECUTION_BUDGET_MS * 0.30);
  let deletionEnabled = RETENTION_DELETE_ENABLED;
  try {
    if (deletionEnabled) {
      deletionEnabled = !(await isRetentionEmergencyDisabled({ database }));
    }
    // Requirement 5 & 6: Reconcile missing/legacy coverage BEFORE queue discovery and processing
    // (capped at 30% of execution budget) so newly enrolled overdue records are deleted in this run.
    let coverage = null;
    if (deletionEnabled) {
      const coverageCursors = (await database.ref("retentionRuns/coverageCursors").get()).val() || {};
      coverage = await enrollMissingRetentionCoverage({ database, now, deadlineAt: coverageDeadline, cursors: coverageCursors });
      const enrolledNow = Object.values(coverage?.counts || {})
        .reduce((sum, counts) => sum + (counts?.enrolled || 0), 0);
      if (enrolledNow > 0) {
        await database.ref("retentionRuns/scanCursor").remove();
      }
    }
    const cursor = (await database.ref("retentionRuns/scanCursor").get()).val() || null;
    const result = await runRtdbRetentionDryRun({ database, now, maxPages: RETENTION_MAX_PAGES, cursor });
    const cleanup = { inspected: 0, attempted: 0, deleted: 0, transitioned: 0, stale: 0,
      protected: 0, notDue: 0, malformed: 0, errors: 0, categories: {}, categoryStats: {} };
    let processingCursor = null;
    if (deletionEnabled) {
      const candidates = result.queue.candidates.slice(0, RETENTION_DELETE_BATCH_SIZE);
      for (let offset = 0; offset < candidates.length; offset += RETENTION_PROCESSING_CONCURRENCY) {
        if (Date.now() >= deadline) break;
        const batch = candidates.slice(offset, offset + RETENTION_PROCESSING_CONCURRENCY);
        const outcomes = await Promise.allSettled(batch.map((item) => processQueueEntry(database, item, now, deadline)));
        cleanup.attempted += batch.length;
        cleanup.inspected += batch.length;
        batch.forEach((item, index) => {
          const category = item.value?.category || "invalid";
          const catStats = cleanup.categoryStats[category] || (cleanup.categoryStats[category] = {
            discovered: 0, deleted: 0, protected: 0, notDue: 0, rejected: 0, stale: 0, errors: 0, rejectionReasons: {}
          });
          catStats.discovered += 1;
          const outcome = outcomes[index];
          if (outcome.status === "rejected") {
            cleanup.errors += 1;
            catStats.errors += 1;
            console.warn("[rtdb-retention] queue-item-failed", {
              category, code: String(outcome.reason?.code || outcome.reason?.name || "unknown").slice(0, 48)
            });
          } else if (outcome.value?.alreadyAbsent || outcome.value?.stale) {
            cleanup.stale += 1;
            catStats.stale += 1;
          } else if (outcome.value?.deleted) {
            cleanup.deleted += 1;
            catStats.deleted += 1;
            cleanup.categories[category] = Number(cleanup.categories[category] || 0) + 1;
          } else if (outcome.value?.removedMalformed) {
            cleanup.malformed += 1;
            catStats.stale += 1;
          } else if (outcome.value?.reason === "pending-expiry-transitioned") {
            cleanup.transitioned += 1;
          } else if (outcome.value?.notDue || outcome.value?.reason === "not-eligible" || outcome.value?.reason === "pending-or-not-expired") {
            cleanup.notDue += 1;
            catStats.notDue += 1;
          } else {
            cleanup.protected += 1;
            catStats.protected += 1;
            const reason = String(outcome.value?.reason || "unknown").slice(0, 64);
            if (!reason.includes("not-eligible")) {
              catStats.rejected += 1;
              catStats.rejectionReasons[reason] = Number(catStats.rejectionReasons[reason] || 0) + 1;
            }
          }
        });
        const last = batch.at(-1);
        const lastExpiry = Number(last.value?.expiresAt);
        if (Number.isSafeInteger(lastExpiry) && lastExpiry > 0) processingCursor = { expiresAt: lastExpiry, key: last.key };
      }
    }
    let nextCursor = retentionCursorAfterRun({ deletionEnabled,
      discoveredCount: result.queue.candidateCount, processedCount: cleanup.attempted,
      processingCursor, discoveryCursor: result.queue.nextCursor, startCursor: cursor });
    if (nextCursor) await database.ref("retentionRuns/scanCursor").set(nextCursor);
    else await database.ref("retentionRuns/scanCursor").remove();
    const capacityLimitHit = result.queue.capacityLimitHit
      || (deletionEnabled && cleanup.attempted < result.queue.candidateCount
        && cleanup.attempted >= RETENTION_DELETE_BATCH_SIZE)
      || Date.now() >= deadline;
    const mode = deletionEnabled ? "delete-enabled" : "dry-run";
    const managementAudit = deletionEnabled
      ? await runManagementAuditRetention({ now, database, maxPages: RETENTION_MAX_PAGES })
      : null;
    const orphanLocks = deletionEnabled
      ? await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true })
      : null;
    const expiredGates = deletionEnabled
      ? await cleanupExpiredManagementGates({ database, now, deleteEnabled: true })
      : null;
    let mutationLocks = null;
    let localGameIndexes = null;
    let presenceConnections = null;
    let staleRoomReferences = null;
    let liveBoardState = null;
    let adminWatchStudents = null;
    if (deletionEnabled) {
      const coverageCursors = (await database.ref("retentionRuns/coverageCursors").get()).val() || {};
      mutationLocks = await cleanupExpiredMutationLocks({ database, now,
        deadlineAt: deadline, cursor: coverageCursors.mutationLocks ?? null });
      localGameIndexes = await cleanupDanglingLocalGameIndexPointers({ database, now,
        deadlineAt: deadline, cursor: coverageCursors.localGameIndex ?? null });
      presenceConnections = await cleanupStalePresenceConnections({ database, now,
        deadlineAt: deadline, cursor: coverageCursors.presenceConnections ?? null });
      staleRoomReferences = await cleanupStaleRoomReferences({ database, now,
        deadlineAt: deadline, cursors: coverageCursors });
      liveBoardState = await cleanupStaleLiveBoardState({ database, now,
        deadlineAt: deadline, cursor: coverageCursors.liveBoardState ?? null });
      adminWatchStudents = await cleanupStaleAdminWatchStudents({ database, now,
        deadlineAt: deadline, cursor: coverageCursors.adminWatchStudents ?? null });
    }
    const summary = { mode, scheduledSlot: slot, retentionMs: RETENTION_MS, deletionEnabled,
      discovered: result.inspected, dueByCategory: result.counts, invalidQueueEntries: result.invalidQueueEntries,
      cleanup: deletionEnabled ? cleanup : null, managementAudit, orphanLocks, expiredGates, coverage, mutationLocks, localGameIndexes, presenceConnections, staleRoomReferences, liveBoardState, adminWatchStudents, capacityLimitHit,
      cursor: nextCursor, durationMs: Date.now() - startedAt };
    console.info("[rtdb-retention] scheduled-run", summary);
    await stateRef.set({ ...(claim.snapshot.val() || {}), owner: null, leaseUntil: 0,
      lastCompletedSlot: slot, lastCompletedAt: now, lastAttemptedSlot: slot, generation, lastMode: mode,
      lastCapacityLimitHit: capacityLimitHit, lastAttemptedCount: cleanup.attempted || 0 });
    return { ...result, mode, deletionEnabled, cleanup: deletionEnabled ? cleanup : null, coverage, mutationLocks, localGameIndexes, presenceConnections, staleRoomReferences, liveBoardState, adminWatchStudents, capacityLimitHit };
  } catch (error) {
    console.error("[rtdb-retention] scheduled-run-failed", {
      scheduledSlot: slot, deletionEnabled: RETENTION_DELETE_ENABLED,
      errorCode: String(error?.code || error?.name || "unknown").slice(0, 48)
    });
    await stateRef.set({ ...(claim.snapshot.val() || {}), owner: null, leaseUntil: 0,
      lastCompletedSlot: claim.snapshot.val()?.lastCompletedSlot ?? -1, lastAttemptedSlot: slot,
      generation, lastFailedSlot: slot, lastErrorAt: now });
    throw error;
  }
}

export const cleanupRtdbRetentionScheduled = onSchedule({
  schedule: "0 8 * * *",
  timeZone: "Asia/Kolkata",
  region: "asia-southeast1",
  maxInstances: 1,
  timeoutSeconds: 540
}, async (event) => runScheduledRetention({ event }));
