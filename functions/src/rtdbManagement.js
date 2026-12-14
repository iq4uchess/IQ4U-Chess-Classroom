import { randomUUID } from "node:crypto";
import { Chess } from "chess.js";
import { HttpsError } from "firebase-functions/v2/https";
import { db, requireCaller, requireRole, sha256, RETENTION_MS } from "./shared.js";
import { acquireChallengeGate, releaseChallengeGate, verifyChallengeGate } from "./managementWriterGates.js";
import { refreshBoardAnnotationExpiryQueue, lifecycleGenerationFor, expiryQueueKey } from "./rtdbRetention.js";

const MAX_REQUEST_BYTES = 24 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 25;
const MAX_DIRECTORY_ENTRY_BYTES = 256;
const MAX_PLAY_INVITE_BYTES = 4 * 1024;
const MAX_ANNOTATION_BYTES = 16 * 1024;
const ANNOTATION_REOPEN_MAX_AGE_MS = 5 * 60 * 1000;
const ANNOTATION_REOPEN_FUTURE_SKEW_MS = 30 * 1000;
const MAX_PRESENCE_BYTES = 2 * 1024;
const MAX_PROFILE_BYTES = 8 * 1024;
const MAX_USER_ROOM_BYTES = 512;
const MAX_SAVED_GAME_BYTES = 512 * 1024;
const PLAY_INVITE_ID = /^i_[a-f0-9]{30}$/;
const ROOM_ID = /^p_[a-f0-9]{30}$/;
const KNOWN_ROOM_ID = /^[pm]_[a-f0-9]{30}$/;
// RTDB key validation is the durable identity boundary. Current writers use
// `play_*`, while older exports and manually migrated records used opaque keys.
const SAVED_GAME_ID = /^[A-Za-z0-9_:-]{1,128}$/;
const HASH = /^[a-f0-9]{64}$/;
const OPERATION_ID = /^[A-Za-z0-9_-]{16,128}$/;
const UID = /^[A-Za-z0-9_:-]{1,128}$/;
const SAFE_KEY = /^[A-Za-z0-9_:-]{1,128}$/;
const PLAY_INVITE_TTL_MS = 5 * 60 * 1000;
const ACTIVE_ANNOTATION_GATE_MS = 5 * 60 * 1000;
const OPERATION_LEASE_MS = 2 * 60 * 1000;
const MAX_BULK_ITEMS = 20;
const MAX_ROOM_HISTORY_ENTRY_BYTES = 4 * 1024;

const BASE_INVITE_FIELDS = [
  "inviteId", "senderUid", "senderEmail", "targetUid", "targetEmail",
  "inviterColor", "gameConfig", "initialFen", "status", "createdAt",
  "expiresAt", "requestHash"
];
const OPTIONAL_INVITE_FIELDS = [
  "acceptedBy", "acceptingOperationId", "roomId", "acceptingAt",
  "acceptedAt", "expiredAt", "cancelledAt", "cancelBy", "declinedAt", "declineBy",
  "retentionSchemaVersion", "retentionBytes"
];
const GAME_CONFIG_FIELDS = [
  "whiteUid", "blackUid", "clockMode", "minutes", "ms", "configuredBy",
  "locked", "configuredAt"
];
const ROOT_REGISTRY = Object.freeze([
  { id: "playInvites", label: "Play Invitations", capabilities: ["browse", "inspect", "edit", "delete", "cleanup"] },
  { id: "boardAnnotations", label: "Board Annotations", capabilities: ["browse", "inspect", "edit", "delete"] },
  { id: "presence", label: "Presence", capabilities: ["browse", "inspect"] },
  { id: "profiles", label: "Profiles (filtered)", capabilities: ["browse", "inspect"] },
  { id: "answerLocks", label: "Answer Locks", capabilities: ["browse", "inspect"] },
  { id: "undoLocks", label: "Undo Locks", capabilities: ["browse", "inspect"] },
  { id: "boardControlsLocks", label: "Board Controls Locks", capabilities: ["browse", "inspect"] },
  { id: "userRooms", label: "User Room Pointers", capabilities: ["browse", "inspect"] },
  { id: "liveBoards", label: "Live Board Summaries", capabilities: ["browse", "inspect"] },
  { id: "savedPlayGames", label: "Saved Play Games", capabilities: ["browse", "inspect", "delete", "cleanup"] },
  { id: "rooms", label: "Rooms (known ID)", capabilities: ["inspect", "cleanup"] },
  { id: "challenges", label: "Challenges (known target)", capabilities: ["browse", "inspect", "delete", "cleanup"] }
]);

const RATE_BUCKETS = Object.freeze({
  directory: { capacity: 20, refillEveryMs: 1_000 },
  record: { capacity: 10, refillEveryMs: 6_000 },
  mutation: { capacity: 5, refillEveryMs: 10_000 },
  cleanup: { capacity: 2, refillEveryMs: 30_000 }
});

function byteLength(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function fail(code, message) {
  throw new HttpsError(code, message);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertExactKeys(value, required, optional = []) {
  if (!isPlainObject(value)) return false;
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && keys.every((key) => allowed.has(key));
}

function boundedString(value, maxBytes, maxCodePoints = maxBytes) {
  return typeof value === "string"
    && value.length > 0
    && [...value].length <= maxCodePoints
    && Buffer.byteLength(value, "utf8") <= maxBytes
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function nullableBoundedString(value, maxBytes, maxCodePoints = maxBytes) {
  return value === null || boundedString(value, maxBytes, maxCodePoints);
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function savedGameReviewExpired(value, now = Date.now()) {
  if (value?.status === "active") return false;
  const base = value?.status === "finished"
    ? Number(value.retentionLifecycleAt || value.completedAt || value.updatedAt)
    : value?.status === "left" ? Number(value.updatedAt) : 0;
  return Number.isSafeInteger(base) && base > 0 && now >= base + RETENTION_MS;
}

function failIfBadSegment(value, label = "path segment") {
  if (typeof value !== "string" || !SAFE_KEY.test(value) || value === "." || value === "..") {
    fail("invalid-argument", `The ${label} is invalid.`);
  }
  return value;
}

function inviteStateFieldsAreValid(invite) {
  const optional = Object.keys(invite).filter((key) => OPTIONAL_INVITE_FIELDS.includes(key)
    && !["retentionSchemaVersion", "retentionBytes"].includes(key));
  const hasExactly = (...fields) => optional.length === fields.length && fields.every((key) => optional.includes(key));
  const hasOnly = (...fields) => optional.every((key) => fields.includes(key));
  switch (invite.status) {
    case "pending": return hasExactly();
    case "accepting": return hasExactly("acceptedBy", "acceptingOperationId", "roomId", "acceptingAt");
    case "accepted": return hasExactly("acceptedBy", "roomId", "acceptedAt");
    case "cancelled": return hasExactly("cancelledAt", "cancelBy");
    case "declined": return hasExactly("declinedAt", "declineBy");
    case "expired": return Object.prototype.hasOwnProperty.call(invite, "expiredAt")
      && hasOnly("expiredAt", "cancelBy", "declineBy");
    default: return false;
  }
}

function validInviteOptionalFields(invite) {
  if (invite.acceptedBy !== undefined && invite.acceptedBy !== invite.targetUid) return false;
  if (invite.cancelBy !== undefined && invite.cancelBy !== invite.senderUid) return false;
  if (invite.declineBy !== undefined && invite.declineBy !== invite.targetUid) return false;
  if (invite.acceptingOperationId !== undefined && !OPERATION_ID.test(invite.acceptingOperationId)) return false;
  if (invite.roomId !== undefined && !ROOM_ID.test(invite.roomId)) return false;
  if (invite.retentionSchemaVersion !== undefined && invite.retentionSchemaVersion !== 1) return false;
  if (invite.retentionBytes !== undefined && (!Number.isSafeInteger(invite.retentionBytes) || invite.retentionBytes < 0 || invite.retentionBytes > 4 * 1024)) return false;
  return OPTIONAL_INVITE_FIELDS.filter((key) => key.endsWith("At"))
    .every((key) => invite[key] === undefined || validTimestamp(invite[key]));
}

/** Strict read boundary for the server-written playInvites path. */
export function isBoundedPlayInvitation(invite, expectedInviteId = invite?.inviteId) {
  // RTDB omits null-valued children. The canonical invite writer stores absent
  // email values as null before serialization, so accept those two fields as
  // nullable when RTDB has elided them.
  if (isPlainObject(invite)) invite = {
    ...invite,
    senderEmail: invite.senderEmail ?? null,
    targetEmail: invite.targetEmail ?? null,
    gameConfig: isPlainObject(invite.gameConfig) ? {
      ...invite.gameConfig, minutes: invite.gameConfig.minutes ?? null, ms: invite.gameConfig.ms ?? null
    } : invite.gameConfig
  };
  if (!assertExactKeys(invite, BASE_INVITE_FIELDS, OPTIONAL_INVITE_FIELDS)) return false;
  if (typeof expectedInviteId !== "string" || !PLAY_INVITE_ID.test(expectedInviteId)
    || invite.inviteId !== expectedInviteId) return false;
  if (!boundedString(invite.senderUid, 384, 128) || !boundedString(invite.targetUid, 384, 128)
    || invite.senderUid === invite.targetUid) return false;
  if (!nullableBoundedString(invite.senderEmail, 320, 320)
    || !nullableBoundedString(invite.targetEmail, 320, 320)) return false;
  if (!(invite.inviterColor === "white" || invite.inviterColor === "black")
    || !boundedString(invite.initialFen, 128, 128) || !HASH.test(invite.requestHash)
    || !validTimestamp(invite.createdAt) || !validTimestamp(invite.expiresAt)
    || invite.expiresAt - invite.createdAt !== PLAY_INVITE_TTL_MS) return false;
  if (!assertExactKeys(invite.gameConfig, GAME_CONFIG_FIELDS)) return false;
  const { gameConfig } = invite;
  const expectedWhite = invite.inviterColor === "white" ? invite.senderUid : invite.targetUid;
  const expectedBlack = invite.inviterColor === "white" ? invite.targetUid : invite.senderUid;
  if (!boundedString(gameConfig.whiteUid, 384, 128) || !boundedString(gameConfig.blackUid, 384, 128)
    || !boundedString(gameConfig.configuredBy, 384, 128) || gameConfig.whiteUid !== expectedWhite
    || gameConfig.blackUid !== expectedBlack || gameConfig.configuredBy !== invite.senderUid
    || gameConfig.locked !== true || !validTimestamp(gameConfig.configuredAt)) return false;
  if (gameConfig.clockMode === "minutes") {
    if (!Number.isInteger(gameConfig.minutes) || gameConfig.minutes < 1 || gameConfig.minutes > 180
      || gameConfig.ms !== gameConfig.minutes * 60_000) return false;
  } else if (gameConfig.clockMode === "unlimited") {
    if (gameConfig.minutes !== null || gameConfig.ms !== null) return false;
  } else return false;
  if (!inviteStateFieldsAreValid(invite) || !validInviteOptionalFields(invite)) return false;
  if (["accepting", "accepted"].includes(invite.status) && invite.acceptedBy !== invite.targetUid) return false;
  if (invite.status === "cancelled" && invite.cancelBy !== invite.senderUid) return false;
  if (invite.status === "declined" && invite.declineBy !== invite.targetUid) return false;
  if (invite.status === "expired" && invite.cancelBy !== undefined && invite.declineBy !== undefined) return false;
  return byteLength(invite) <= MAX_PLAY_INVITE_BYTES;
}

/** New entries reserve enough room for each supported invitation transition. */
export function isIndexablePlayInvitation(invite) {
  if (invite?.status !== "pending" || !isBoundedPlayInvitation(invite)) return false;
  const base = { ...invite };
  for (const key of OPTIONAL_INVITE_FIELDS) delete base[key];
  const futureTime = Number.MAX_SAFE_INTEGER;
  const roomId = `p_${"f".repeat(30)}`;
  const operationId = "x".repeat(128);
  const futureStates = [
    { ...base, status: "accepting", acceptedBy: invite.targetUid, acceptingOperationId: operationId, roomId, acceptingAt: futureTime },
    { ...base, status: "accepted", acceptedBy: invite.targetUid, roomId, acceptedAt: futureTime },
    { ...base, status: "cancelled", cancelledAt: futureTime, cancelBy: invite.senderUid },
    { ...base, status: "declined", declinedAt: futureTime, declineBy: invite.targetUid },
    { ...base, status: "expired", expiredAt: futureTime },
    { ...base, status: "expired", expiredAt: futureTime, cancelBy: invite.senderUid },
    { ...base, status: "expired", expiredAt: futureTime, declineBy: invite.targetUid }
  ];
  return futureStates.every((state) => isBoundedPlayInvitation(state, invite.inviteId));
}

export function assertBoundedPlayInvitation(invite) {
  if (!isBoundedPlayInvitation(invite)) fail("failed-precondition", "The invitation does not match the bounded management schema.");
  return invite;
}

export function buildPlayInvitationDirectoryEntry(invite) {
  if (!isIndexablePlayInvitation(invite)) fail("failed-precondition", "The invitation is not eligible for the bounded management directory.");
  const entry = { inviteId: invite.inviteId, createdAt: invite.createdAt };
  if (byteLength(entry) > MAX_DIRECTORY_ENTRY_BYTES) fail("failed-precondition", "The invitation directory entry exceeds its size limit.");
  return entry;
}

export function isBoundedBoardAnnotation(value, scope, id) {
  if (!assertExactKeys(value, ["updatedBy", "updatedAt"], ["shapes"])) return false;
  const shapes = value.shapes == null || isPlainObject(value.shapes) && Object.keys(value.shapes).length === 0
    ? [] : value.shapes;
  if (!Array.isArray(shapes) || shapes.length > 64) return false;
  if (!(value.updatedBy === null || (typeof value.updatedBy === "string" && UID.test(value.updatedBy)))) return false;
  if (value.updatedAt !== null && !validTimestamp(value.updatedAt)) return false;
  if (!shapes.every((shape) => isPlainObject(shape)
    && Object.keys(shape).every((key) => ["orig", "dest", "brush", "modifier", "brushColor", "destColor"].includes(key))
    && Object.values(shape).every((item) => item === null || (typeof item === "string" && item.length <= 32)))) return false;
  return ["room", "student"].includes(scope) && SAFE_KEY.test(id) && byteLength(value) <= MAX_ANNOTATION_BYTES;
}

export function isBoundedSavedPlayGame(value, expectedGameId, { allowInvalidFen = false } = {}) {
  const allowed = ["gameId", "startingFen", "status", "finished", "completedAt", "fen", "drawings", "source", "page", "roomId", "lastMove", "lastSan", "lastUci", "moveHistory", "updatedAt", "scoresByPly", "email", "label", "result", "retentionSchemaVersion", "retentionBytes", "retentionLifecycleAt", "retentionMigrationAt", "retentionMigrationVersion", "startedAt"];
  if (!isPlainObject(value) || Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (value.gameId !== undefined && value.gameId !== expectedGameId) return false;
  if (!SAVED_GAME_ID.test(expectedGameId || "") || expectedGameId === "." || expectedGameId === ".."
    || (!allowInvalidFen && !boundedString(value.fen, 200, 200))
    || (allowInvalidFen && value.fen != null && typeof value.fen !== "string")
    || !["active", "finished", "left"].includes(value.status)
    || typeof value.finished !== "boolean" || (value.status === "finished") !== value.finished
    || !validTimestamp(Number(value.updatedAt || 0))) return false;
  if (value.startingFen != null && !boundedString(value.startingFen, 200, 200)) return false;
  if (value.completedAt != null && !validTimestamp(Number(value.completedAt))) return false;
  if (value.retentionLifecycleAt !== undefined && !validTimestamp(Number(value.retentionLifecycleAt))) return false;
  if (value.startedAt !== undefined && !validTimestamp(Number(value.startedAt))) return false;
  if (value.retentionMigrationAt !== undefined && !validTimestamp(Number(value.retentionMigrationAt))) return false;
  if (value.retentionMigrationVersion !== undefined && value.retentionMigrationVersion !== 1) return false;
  if (value.retentionSchemaVersion !== undefined && value.retentionSchemaVersion !== 1) return false;
  if (value.retentionBytes !== undefined && (!Number.isSafeInteger(value.retentionBytes) || value.retentionBytes < 0 || value.retentionBytes > 400 * 1024)) return false;
  if (value.roomId != null && !boundedString(value.roomId, 128, 128)) return false;
  if (value.source != null && !boundedString(value.source, 32, 32)) return false;
  if (value.page != null && !boundedString(value.page, 32, 32)) return false;
  if (value.lastSan != null && (typeof value.lastSan !== "string" || value.lastSan.length > 32)) return false;
  if (value.lastUci != null && (typeof value.lastUci !== "string" || value.lastUci.length > 16)) return false;
  if (value.email != null && !nullableBoundedString(value.email, 320, 320)) return false;
  if (value.label != null && !nullableBoundedString(value.label, 120, 120)) return false;
  if (value.drawings !== undefined && (!Array.isArray(value.drawings) || value.drawings.length > 64
    || !value.drawings.every((shape) => isPlainObject(shape) && byteLength(shape) <= 256))) return false;
  const history = value.moveHistory == null ? []
    : Array.isArray(value.moveHistory) ? value.moveHistory
      : isPlainObject(value.moveHistory) ? Object.values(value.moveHistory) : null;
  if (!history || history.length > 500 || !history.every((entry) => isPlainObject(entry) && byteLength(entry) <= 1_024)) return false;
  if (value.scoresByPly !== undefined) {
    const scores = value.scoresByPly;
    const entries = Array.isArray(scores)
      ? Object.entries(scores).filter(([, score]) => score !== null)
      : isPlainObject(scores) ? Object.entries(scores) : null;
    if (!entries || entries.length > 500 || (Array.isArray(scores) && scores.length > 500)
      || entries.some(([key, score]) => !SAFE_KEY.test(key) || !isPlainObject(score) || byteLength(score) > 1_024)) return false;
  }
  return byteLength(value) <= MAX_SAVED_GAME_BYTES;
}

export function isBoundedChallenge(value, expectedSenderUid = value?.from) {
  const allowed = ["from", "fromEmail", "roomId", "fen", "createdAt", "status", "expiresAt", "gameConfig", "generation", "retentionSchemaVersion", "retentionBytes",
    "acceptedBy", "acceptedAt", "declinedBy", "declinedAt", "cancelledBy", "cancelledAt",
    "expiredBy", "expiredAt", "rejectedBy", "rejectedAt"];
  if (!isPlainObject(value) || byteLength(value) > 4 * 1024 || Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (typeof expectedSenderUid !== "string" || !UID.test(expectedSenderUid) || value.from !== expectedSenderUid
    || !["pending", "accepted", "declined", "cancelled", "expired", "rejected"].includes(value.status)) return false;
  if (value.fromEmail !== undefined && !nullableBoundedString(value.fromEmail, 320, 320)) return false;
  if (value.roomId !== undefined && value.roomId !== null && !SAFE_KEY.test(value.roomId)) return false;
  if (value.fen !== undefined && !boundedString(value.fen, 200, 200)) return false;
  if (value.createdAt !== undefined && !validTimestamp(Number(value.createdAt))) return false;
  if (value.generation !== undefined && (!Number.isSafeInteger(value.generation) || value.generation < 0)) return false;
  if (value.retentionSchemaVersion !== undefined && value.retentionSchemaVersion !== 1) return false;
  if (value.retentionBytes !== undefined && (!Number.isSafeInteger(value.retentionBytes) || value.retentionBytes < 0 || value.retentionBytes > 8 * 1024)) return false;
  if (value.expiresAt !== undefined && value.expiresAt !== null && !validTimestamp(Number(value.expiresAt))) return false;
  if (value.gameConfig !== undefined && (!assertExactKeys(value.gameConfig, [], ["inviterColor", "clockMode", "minutes"])
    || (value.gameConfig.inviterColor !== undefined && !["white", "black"].includes(value.gameConfig.inviterColor))
    || (value.gameConfig.clockMode !== undefined && !["minutes", "unlimited"].includes(value.gameConfig.clockMode))
    || (value.gameConfig.minutes !== undefined && value.gameConfig.minutes !== null
      && (!Number.isInteger(value.gameConfig.minutes) || value.gameConfig.minutes < 1 || value.gameConfig.minutes > 180)))) return false;
  for (const field of ["acceptedBy", "declinedBy", "cancelledBy", "expiredBy", "rejectedBy"]) {
    if (value[field] !== undefined && (typeof value[field] !== "string" || !UID.test(value[field]))) return false;
  }
  for (const field of ["acceptedAt", "declinedAt", "cancelledAt", "expiredAt", "rejectedAt"]) {
    if (value[field] !== undefined && !validTimestamp(Number(value[field]))) return false;
  }
  return true;
}

function isTerminalChallenge(value) {
  return isBoundedChallenge(value) && ["declined", "cancelled", "expired", "rejected"].includes(value.status);
}

function validateRequest(request, allowedKeys) {
  const data = request.data ?? {};
  if (!isPlainObject(data) || byteLength(data) > MAX_REQUEST_BYTES
    || Object.keys(data).some((key) => !allowedKeys.includes(key))) {
    fail("invalid-argument", "The management request is invalid or exceeds its size limit.");
  }
  return data;
}

async function authorize(request, allowedKeys, bucket) {
  const uid = requireCaller(request);
  await requireRole(uid, "platformAdmin", request.auth.token);
  const data = validateRequest(request, allowedKeys);
  if (bucket) await consumeManagementRateLimit(uid, bucket);
  return { uid, data };
}

function assertResponseSize(response) {
  if (byteLength(response) > MAX_RESPONSE_BYTES) fail("resource-exhausted", "The bounded management response exceeds its size limit.");
  return response;
}

function validRateBucket(bucket, config) {
  return isPlainObject(bucket) && Object.keys(bucket).length === 2
    && Number.isInteger(bucket.tokens) && bucket.tokens >= 0 && bucket.tokens <= config.capacity
    && validTimestamp(bucket.lastRefillMs);
}

function refillAndConsume(bucket, config, now) {
  const initial = bucket || { tokens: config.capacity, lastRefillMs: now };
  if (!validRateBucket(initial, config)) return null;
  const elapsed = Math.max(0, now - initial.lastRefillMs);
  const refillCount = Math.floor(elapsed / config.refillEveryMs);
  const tokens = Math.min(config.capacity, initial.tokens + refillCount);
  if (tokens < 1) return null;
  return { tokens: tokens - 1, lastRefillMs: refillCount > 0 ? initial.lastRefillMs + refillCount * config.refillEveryMs : initial.lastRefillMs };
}

/** Distributed per-UID token bucket shared by all Function instances. */
export async function consumeManagementRateLimit(uid, bucketName, now = Date.now()) {
  const config = RATE_BUCKETS[bucketName];
  if (!config) fail("invalid-argument", "Unknown management rate-limit bucket.");
  const rateRef = db().ref(`managementRateLimits/${sha256(uid)}`);
  let invalidState = false;
  let exhausted = false;
  const tx = await rateRef.transaction((current) => {
    invalidState = false;
    exhausted = false;
    if (current !== null && (!isPlainObject(current) || Object.keys(current).some((key) => !Object.keys(RATE_BUCKETS).includes(key)))) {
      invalidState = true;
      return;
    }
    const next = current ? { ...current } : {};
    const updatedBucket = refillAndConsume(next[bucketName], config, now);
    if (!updatedBucket) {
      if (next[bucketName] && !validRateBucket(next[bucketName], config)) invalidState = true;
      else exhausted = true;
      return;
    }
    next[bucketName] = updatedBucket;
    return next;
  }, undefined, false);
  if (invalidState || (!tx.committed && !exhausted)) fail("unavailable", "Management rate limiting could not be verified.");
  if (!tx.committed) fail("resource-exhausted", "Management request rate limit reached. Try again shortly.");
}

function validateDirectoryEntry(key, entry) {
  return PLAY_INVITE_ID.test(key) && assertExactKeys(entry, ["inviteId", "createdAt"])
    && entry.inviteId === key && validTimestamp(entry.createdAt) && byteLength(entry) <= MAX_DIRECTORY_ENTRY_BYTES;
}

function validateAnnotationDirectoryEntry(key, entry) {
  return SAFE_KEY.test(key) && assertExactKeys(entry, ["scope", "id", "updatedAt", "shapeCount"])
    && ["room", "student"].includes(entry.scope) && SAFE_KEY.test(entry.id)
    && key === `${entry.scope}_${entry.id}` && (entry.updatedAt === null || validTimestamp(entry.updatedAt))
    && Number.isInteger(entry.shapeCount) && entry.shapeCount >= 0 && entry.shapeCount <= 64
    && byteLength(entry) <= MAX_DIRECTORY_ENTRY_BYTES;
}

function pageLimit(value) {
  const limit = value === undefined ? DEFAULT_PAGE_SIZE : value;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) fail("invalid-argument", `Page size must be between 1 and ${MAX_PAGE_SIZE}.`);
  return limit;
}

function applyCursor(query, cursor) {
  if (cursor !== null && cursor !== undefined) {
    failIfBadSegment(cursor, "directory cursor");
    return query.startAfter(cursor);
  }
  return query;
}

async function pageCollection(path, cursor, limit, maxEntryBytes, mapEntry) {
  let query = db().ref(path).orderByKey();
  query = applyCursor(query, cursor || null);
  const snap = await query.limitToFirst(limit + 1).get();
  const all = [];
  snap.forEach((child) => { all.push({ key: child.key, value: child.val() }); });
  if (all.some(({ value }) => byteLength(value) > maxEntryBytes)) fail("failed-precondition", "This directory contains an entry outside its verified size boundary.");
  const hasMore = all.length > limit;
  const entries = all.slice(0, limit).map(({ key, value }) => mapEntry(key, value));
  return { entries, nextCursor: hasMore ? all[limit - 1]?.key || null : null, hasMore, countKind: "not-counted" };
}

function isSmallPresence(value) {
  return isPlainObject(value) && Object.keys(value).every((key) => ["email", "online", "lastActive", "page", "displayName"].includes(key))
    && (value.email === undefined || value.email === null || (typeof value.email === "string" && value.email.length <= 320))
    && (value.online === undefined || typeof value.online === "boolean")
    && (value.lastActive === undefined || validTimestamp(Number(value.lastActive)))
    && (value.page === undefined || typeof value.page === "string" && value.page.length <= 120)
    && (value.displayName === undefined || typeof value.displayName === "string" && value.displayName.length <= 80)
    && byteLength(value) <= MAX_PRESENCE_BYTES;
}

function profileProjection(value) {
  if (!isPlainObject(value) || byteLength(value) > MAX_PROFILE_BYTES) return null;
  const projection = {};
  for (const field of ["email", "displayName", "role", "createdAt", "updatedAt"]) {
    const item = value[field];
    if (typeof item === "string" && item.length <= 320) projection[field] = item;
    else if (Number.isSafeInteger(item) && item >= 0) projection[field] = item;
  }
  if (isPlainObject(value.puzzleStats)) {
    const stats = {};
    for (const key of ["solved", "incorrect", "rating", "balance"]) {
      const item = value.puzzleStats[key];
      if (Number.isFinite(item) && Math.abs(item) <= 1_000_000_000) stats[key] = item;
    }
    projection.puzzleStats = stats;
  }
  return projection;
}

function isSmallUserRoom(value) {
  return isPlainObject(value) && Object.keys(value).every((key) => ["roomId", "updatedAt", "inviteId"].includes(key))
    && typeof value.roomId === "string" && SAFE_KEY.test(value.roomId)
    && (value.updatedAt === undefined || validTimestamp(Number(value.updatedAt)))
    && (value.inviteId === undefined || value.inviteId === null || PLAY_INVITE_ID.test(value.inviteId))
    && byteLength(value) <= MAX_USER_ROOM_BYTES;
}

function annotationKey(scope, id) { return `${scope}_${id}`; }

function validateRootId(rootId) {
  if (!ROOT_REGISTRY.some((root) => root.id === rootId)) fail("permission-denied", "This RTDB root is not available for browsing.");
  return rootId;
}

export async function listRtdbManagementRoots(request) {
  await authorize(request, [], "directory");
  return assertResponseSize({ roots: ROOT_REGISTRY, pageLimit: MAX_PAGE_SIZE, responseLimitBytes: MAX_RESPONSE_BYTES });
}

export async function listRtdbManagementDirectory(request) {
  const { data } = await authorize(request, ["rootId", "cursor", "limit", "ownerUid", "roomId", "node", "targetUid"], "directory");
  validateRootId(data.rootId);
  const limit = pageLimit(data.limit);
  const cursor = data.cursor ?? null;
  let page;
  switch (data.rootId) {
    case "playInvites": {
      let query = db().ref("managementDirectory/playInvites").orderByKey();
      query = applyCursor(query, cursor);
      const snapshot = await query.limitToFirst(limit + 1).get();
      const rows = [];
      snapshot.forEach((child) => { rows.push({ key: child.key, value: child.val() }); });
      if (rows.some(({ key, value }) => !validateDirectoryEntry(key, value))) fail("failed-precondition", "The invitation directory contains an invalid entry.");
      const hasMore = rows.length > limit;
      const selected = rows.slice(0, limit);
      const entries = [];
      for (const { key, value } of selected) {
        const invite = (await db().ref(`playInvites/${key}`).get()).val();
        if (!isBoundedPlayInvitation(invite, key) || invite.createdAt !== value.createdAt) {
          await db().ref(`managementDirectory/playInvites/${key}`).remove();
          continue;
        }
        entries.push({
          ...value, recordKey: key, status: invite.status, versionHash: sha256(invite),
          canEdit: invite.status === "pending", canDelete: isTerminalInvite(invite)
        });
      }
      page = { entries, nextCursor: hasMore ? selected.at(-1)?.key || null : null, hasMore, countKind: "not-counted" };
      break;
    }
    case "boardAnnotations": {
      const effectiveLimit = Math.min(limit, 25);
      let query = db().ref("managementDirectory/boardAnnotations").orderByKey();
      query = applyCursor(query, cursor);
      const snapshot = await query.limitToFirst(effectiveLimit + 1).get();
      const rows = [];
      snapshot.forEach((child) => { rows.push({ key: child.key, value: child.val() }); });
      if (rows.some(({ key, value }) => !validateAnnotationDirectoryEntry(key, value))) fail("failed-precondition", "The annotation directory contains an invalid entry.");
      const hasMore = rows.length > effectiveLimit;
      const selected = rows.slice(0, effectiveLimit);
      const entries = [];
      for (const { key, value } of selected) {
        const record = (await db().ref(`boardAnnotations/${value.scope}s/${value.id}`).get()).val();
        if (!isBoundedBoardAnnotation(record, value.scope, value.id)) {
          await db().ref(`managementDirectory/boardAnnotations/${key}`).remove();
          continue;
        }
        entries.push({
          ...value, recordKey: key, versionHash: sha256(record),
          canEdit: value.scope === "room", canDelete: value.scope === "room"
        });
      }
      page = { entries, nextCursor: hasMore ? selected.at(-1)?.key || null : null, hasMore, countKind: "not-counted" };
      break;
    }
    case "presence":
      page = await pageCollection("presence", cursor, limit, MAX_PRESENCE_BYTES, (id, value) => ({ id, online: value.online === true, lastActive: Number(value.lastActive || 0), email: value.email || "" }));
      break;
    case "profiles":
      page = await pageCollection("profiles", cursor, Math.min(limit, 10), MAX_PROFILE_BYTES, (id, value) => {
        const projection = profileProjection(value);
        if (!projection) fail("failed-precondition", "A profile is outside its verified read boundary.");
        return { id, email: projection.email || "", displayName: projection.displayName || "" };
      });
      break;
    case "answerLocks":
    case "undoLocks":
    case "boardControlsLocks":
      page = await pageCollection(data.rootId, cursor, limit, 16, (id, value) => {
        if (typeof value !== "boolean") fail("failed-precondition", "A lock entry has an invalid schema.");
        return { id, locked: value };
      });
      break;
    case "userRooms":
      page = await pageCollection("userRooms", cursor, limit, MAX_USER_ROOM_BYTES, (id, value) => {
        if (!isSmallUserRoom(value)) fail("failed-precondition", "A room pointer has an invalid schema.");
        return { id, roomId: value.roomId, updatedAt: Number(value.updatedAt || 0) };
      });
      break;
    case "liveBoards":
      page = await pageCollection("adminWatchIndex/students", cursor, Math.min(limit, 25), 24 * 1024, (id, value) => {
        const summary = safeStudentSummary(value);
        return { id, email: summary.email || "", label: summary.label || "", updatedAt: summary.updatedAt || 0 };
      });
      break;
    case "savedPlayGames": {
      if (typeof data.ownerUid !== "string" || !UID.test(data.ownerUid)) fail("invalid-argument", "A valid owner UID is required to browse saved games.");
      page = await pageCollection(`managementDirectory/savedPlayGames/${data.ownerUid}`, cursor, Math.min(limit, 5), MAX_DIRECTORY_ENTRY_BYTES, (id, value) => {
        if (!isSavedGameDirectoryEntry(id, value)) fail("failed-precondition", "A saved-game directory entry is invalid.");
        return { ...value, id };
      });
      const entries = [];
      for (const entry of page.entries) {
        const [snapshot, markerSnapshot] = await Promise.all([
          db().ref(`liveBoards/${data.ownerUid}/savedPlayGames/${entry.id}`).get(),
          db().ref(`managementDeletedPlayGames/${data.ownerUid}/${entry.id}`).get()
        ]);
        const value = snapshot.val();
        if (!snapshot.exists() || markerSnapshot.val()?.status === "deleted" || !isBoundedSavedPlayGame(value, entry.id)) {
          await db().ref(`managementDirectory/savedPlayGames/${data.ownerUid}/${entry.id}`).remove();
          continue;
        }
        if (savedGameReviewExpired(value)) {
          await db().ref().update({
            [`managementDirectory/savedPlayGames/${data.ownerUid}/${entry.id}`]: null,
            [`adminWatchIndex/savedGames/${data.ownerUid}/${entry.id}`]: null
          });
          continue;
        }
        entries.push({ ...entry, versionHash: sha256(value), canDelete: value.finished === true && value.status === "finished" && !value.roomId });
      }
      page.entries = entries;
      page.ownerUid = data.ownerUid;
      break;
    }
    case "rooms":
      if (data.roomId && data.node) {
        if (!KNOWN_ROOM_ID.test(data.roomId) || !["history", "redoStack"].includes(data.node)) fail("invalid-argument", "Only a known room's history or redoStack can be paged.");
        const terminal = await isRoomTerminal(data.roomId);
        page = await pageCollection(`rooms/${data.roomId}/${data.node}`, cursor, Math.min(limit, 25), MAX_ROOM_HISTORY_ENTRY_BYTES,
          (id, value) => {
            if (!SAFE_KEY.test(id)) fail("failed-precondition", "A room history key is invalid.");
            return { id, value, versionHash: sha256(value), canDelete: terminal && id !== "initial" };
          });
        page.roomId = data.roomId;
        page.node = data.node;
        page.terminal = terminal;
        break;
      }
      page = { entries: [], nextCursor: null, hasMore: false, countKind: "not-counted", requiresKnownId: true };
      break;
    case "challenges":
      if (typeof data.targetUid !== "string" || !UID.test(data.targetUid)) fail("invalid-argument", "A known target UID is required to browse challenges.");
      page = await pageCollection(`challenges/${data.targetUid}`, cursor, Math.min(limit, 25), 4 * 1024, (id, value) => {
        if (!SAFE_KEY.test(id) || !isBoundedChallenge(value, id)) fail("failed-precondition", "A challenge is outside the verified 4 KiB schema.");
        return { id, status: value.status, roomId: value.roomId || "", createdAt: Number(value.createdAt || 0), expiresAt: Number(value.expiresAt || 0), versionHash: sha256(value), canDelete: isTerminalChallenge(value) };
      });
      page.targetUid = data.targetUid;
      break;
    default: fail("permission-denied", "This RTDB root is not available for browsing.");
  }
  return assertResponseSize({ rootId: data.rootId, ...page });
}

function safeStudentSummary(value) {
  if (!isPlainObject(value) || byteLength(value) > 24 * 1024) fail("failed-precondition", "A student summary is outside its verified size boundary.");
  const result = {};
  for (const key of ["uid", "fen", "page", "roomId", "source", "adminAction", "email", "label", "updatedAt", "puzzlesCount", "incorrectCount", "rating", "balance"]) {
    const item = value[key];
    if (typeof item === "string" && item.length <= 512) result[key] = item;
    else if (Number.isFinite(item)) result[key] = item;
  }
  return result;
}

function isSavedGameDirectoryEntry(key, value) {
  return SAVED_GAME_ID.test(key) && assertExactKeys(value, ["gameId", "finished", "status", "updatedAt", "moveCount"])
    && value.gameId === key && typeof value.finished === "boolean"
    && typeof value.status === "string" && value.status.length <= 24
    && validTimestamp(Number(value.updatedAt)) && Number.isInteger(value.moveCount) && value.moveCount >= 0
    && byteLength(value) <= MAX_DIRECTORY_ENTRY_BYTES;
}

function savedGamePreview(value) {
  const record = { ...value };
  const truncatedPaths = [];
  if (record.moveHistory == null) record.moveHistory = [];
  const history = Array.isArray(record.moveHistory) ? record.moveHistory : Object.values(record.moveHistory || {});
  if (history.length > 30) {
    record.moveHistory = history.slice(-30);
    truncatedPaths.push("moveHistory");
  }
  const scores = record.scoresByPly;
  if (isPlainObject(scores) && Object.keys(scores).length > 12) {
    const keys = Object.keys(scores).sort((a, b) => Number(a) - Number(b)).slice(-12);
    record.scoresByPly = Object.fromEntries(keys.map((key) => [key, scores[key]]));
    truncatedPaths.push("scoresByPly");
  }
  if (Array.isArray(record.drawings) && record.drawings.length > 32) {
    record.drawings = record.drawings.slice(-32);
    truncatedPaths.push("drawings");
  }
  if (byteLength(record) > 48 * 1024) {
    if (record.scoresByPly) { delete record.scoresByPly; truncatedPaths.push("scoresByPly"); }
    const reduced = Array.isArray(record.moveHistory) ? record.moveHistory : Object.values(record.moveHistory || {});
    record.moveHistory = reduced.slice(-10);
    if (!truncatedPaths.includes("moveHistory")) truncatedPaths.push("moveHistory");
  }
  if (byteLength(record) > 48 * 1024) fail("resource-exhausted", "This saved game needs deeper child navigation before it can be inspected.");
  return { record, truncated: truncatedPaths.length > 0, truncatedPaths: [...new Set(truncatedPaths)] };
}

function safeRecordProjection(rootId, id, value) {
  switch (rootId) {
    case "playInvites":
      if (!isBoundedPlayInvitation(value, id)) fail("failed-precondition", "This invitation is outside the verified read boundary.");
      return { record: value, versionHash: sha256(value), canEdit: value.status === "pending", canDelete: isTerminalInvite(value) };
    case "boardAnnotations":
      if (!isBoundedBoardAnnotation(value, id.scope, id.id)) fail("failed-precondition", "This annotation is outside the verified read boundary.");
      return { record: { ...value, shapes: Array.isArray(value.shapes) ? value.shapes : [] }, versionHash: sha256(value), canEdit: id.scope === "room", canDelete: id.scope === "room" };
    case "presence":
      if (!isSmallPresence(value)) fail("failed-precondition", "This presence record is outside the verified read boundary.");
      return { record: { email: value.email || "", online: value.online === true, lastActive: Number(value.lastActive || 0), page: value.page || "", displayName: value.displayName || "" } };
    case "profiles": {
      const record = profileProjection(value);
      if (!record) fail("failed-precondition", "This profile is outside the verified read boundary.");
      return { record };
    }
    case "answerLocks":
    case "undoLocks":
    case "boardControlsLocks":
      if (typeof value !== "boolean") fail("failed-precondition", "This lock has an invalid schema.");
      return { record: { locked: value } };
    case "userRooms":
      if (!isSmallUserRoom(value)) fail("failed-precondition", "This room pointer has an invalid schema.");
      return { record: value };
    case "liveBoards":
      return { record: safeStudentSummary(value) };
    case "challenges": {
      if (!isBoundedChallenge(value, id.split("/").at(-1))) fail("failed-precondition", "This challenge is outside the verified 4 KiB read schema.");
      return { record: value, canDelete: isTerminalChallenge(value), deleteReason: isTerminalChallenge(value) ? "terminal challenge" : "Pending and accepted challenges are protected." };
    }
    case "savedPlayGames": {
      if (!isBoundedSavedPlayGame(value, id)) fail("resource-exhausted", "This saved game is outside its verified schema or 512 KiB read limit.");
      const status = value.status;
      const eligible = value.finished === true && status === "finished" && !value.roomId;
      return { ...savedGamePreview(value), versionHash: sha256(value), canDelete: eligible, deleteReason: eligible ? "finished local game" : "Only finished local games can be permanently deleted." };
    }
    default: fail("permission-denied", "This RTDB record is not available for inspection.");
  }
}

export async function readRtdbManagementRecord(request) {
  const { data } = await authorize(request, ["rootId", "id", "scope", "ownerUid", "gameId", "targetUid", "challengeId"], "record");
  validateRootId(data.rootId);
  let path;
  let id;
  switch (data.rootId) {
    case "playInvites":
      if (typeof data.id !== "string" || !PLAY_INVITE_ID.test(data.id)) fail("permission-denied", "This invitation is not available for inspection.");
      {
        const indexed = (await db().ref(`managementDirectory/playInvites/${data.id}`).get()).val();
        if (!validateDirectoryEntry(data.id, indexed)) fail("not-found", "This invitation is not present in the bounded management directory.");
      }
      id = data.id; path = `playInvites/${id}`;
      break;
    case "boardAnnotations":
      if (!(["room", "student"].includes(data.scope)) || typeof data.id !== "string" || !SAFE_KEY.test(data.id)) fail("invalid-argument", "A valid annotation scope and ID are required.");
      id = { scope: data.scope, id: data.id }; path = `boardAnnotations/${data.scope}s/${data.id}`;
      break;
    case "presence": case "profiles": case "answerLocks": case "undoLocks": case "boardControlsLocks": case "userRooms":
    case "liveBoards":
      if (typeof data.id !== "string" || !UID.test(data.id)) fail("invalid-argument", "A valid record ID is required.");
      id = data.id;
      path = data.rootId === "liveBoards" ? `adminWatchIndex/students/${id}` : `${data.rootId}/${id}`;
      break;
    case "savedPlayGames":
      if (typeof data.ownerUid !== "string" || !UID.test(data.ownerUid) || typeof data.gameId !== "string" || !SAVED_GAME_ID.test(data.gameId)) fail("invalid-argument", "A valid saved-game owner and ID are required.");
      id = data.gameId; path = `liveBoards/${data.ownerUid}/savedPlayGames/${id}`;
      break;
    case "rooms": {
      if (typeof data.id !== "string" || !KNOWN_ROOM_ID.test(data.id)) fail("invalid-argument", "A known valid room ID is required.");
      const roomPath = `rooms/${data.id}`;
      const fields = ["roomType", "ownerUid", "status", "meta", "participants", "spectators", "board", "gameConfig", "clockState", "requests", "permissions"];
      const snapshots = await Promise.all(fields.map((field) => db().ref(`${roomPath}/${field}`).get()));
      if (!snapshots.some((snapshot) => snapshot.exists())) fail("not-found", "The room was not found.");
      const record = {};
      snapshots.forEach((snapshot, index) => {
        if (!snapshot.exists()) return;
        record[fields[index]] = byteLength(snapshot.val()) <= 4 * 1024
          ? snapshot.val()
          : { omitted: true, reason: "child exceeds the 4 KiB room preview limit" };
      });
      for (const branch of ["history", "redoStack"]) {
        const firstSnapshot = await db().ref(`${roomPath}/${branch}`).orderByKey().limitToFirst(1).get();
        const first = {};
        firstSnapshot.forEach((child) => {
          first[child.key] = byteLength(child.val()) <= MAX_ROOM_HISTORY_ENTRY_BYTES
            ? child.val()
            : { omitted: true, reason: "history record exceeds the 4 KiB preview limit" };
        });
        if (Object.keys(first).length) record[`${branch}Preview`] = first;
        record[`${branch}Navigation`] = "Use the bounded directory reader for pages; this preview contains at most one key.";
      }
      return assertResponseSize({ rootId: "rooms", id: data.id, record, readOnlyReason: "Mixed live-room writers have no shared deletion fence." });
    }
    case "challenges":
      if (typeof data.targetUid !== "string" || !UID.test(data.targetUid) || typeof data.challengeId !== "string" || !UID.test(data.challengeId)) fail("invalid-argument", "Known target and sender UIDs are required.");
      id = `${data.targetUid}/${data.challengeId}`; path = `challenges/${id}`;
      break;
    default: fail("permission-denied", "This RTDB record is not available for inspection.");
  }
  const snap = await db().ref(path).get();
  if (!snap.exists()) fail("not-found", "This RTDB record was not found.");
  const result = safeRecordProjection(data.rootId, id, snap.val());
  return assertResponseSize({ rootId: data.rootId, id: typeof id === "string" ? id : id.id, ...result });
}

function isTerminalInvite(invite) {
  return ["cancelled", "declined", "expired"].includes(invite?.status);
}

async function roomLifecycle(roomId) {
  if (!KNOWN_ROOM_ID.test(roomId || "")) return { exists: false, terminal: false, status: null };
  const path = `rooms/${roomId}`;
  const [roomType, status, createdAt, closedAt, closedBy, inviteExpiresAt, gameResult, clockStatus, boardFen, pendingEvent] = await Promise.all([
    db().ref(`${path}/roomType`).get(), db().ref(`${path}/status`).get(), db().ref(`${path}/meta/createdAt`).get(),
    db().ref(`${path}/meta/closedAt`).get(), db().ref(`${path}/meta/closedBy`).get(),
    db().ref(`${path}/meta/inviteExpiresAt`).get(), db().ref(`${path}/requests/gameResult`).get(),
    db().ref(`${path}/clockState/status`).get(), db().ref(`${path}/board/fen`).get(), db().ref(`${path}/pendingEvent`).get()
  ]);
  const exists = roomType.exists() || status.exists() || createdAt.exists() || boardFen.exists();
  const state = status.val();
  const hasMeta = createdAt.exists() && validTimestamp(createdAt.val());
  const result = gameResult.val();
  const validGameResult = isPlainObject(result) && byteLength(result) <= 2 * 1024
    && typeof result.type === "string" && result.type.length > 0 && result.type.length <= 32
    && validTimestamp(result.ts)
    && (result.winnerColor === undefined || result.winnerColor === null || ["white", "black"].includes(result.winnerColor))
    && (result.by === undefined || result.by === null || (typeof result.by === "string" && UID.test(result.by)));
  const conflictingEnded = state === "ended" && closedAt.exists();
  const conflictingCancelled = state === "cancelled" && gameResult.exists();
  const conflictingClosed = ["expired", "rejected"].includes(state) && closedAt.exists();
  const terminal = hasMeta && !pendingEvent.exists() && !conflictingEnded && !conflictingCancelled && !conflictingClosed && (
    state === "ended" && roomType.val() === "adminMatch" && (validGameResult || clockStatus.val() === "ended")
    || state === "cancelled" && validTimestamp(closedAt.val()) && closedBy.exists()
    || state === "expired" && validTimestamp(inviteExpiresAt.val())
    || state === "rejected" && roomType.val() === "playInvite"
  );
  return { exists, terminal, status: state };
}

async function isRoomTerminal(roomId) {
  return (await roomLifecycle(roomId)).terminal;
}

async function assertTerminalRoom(roomId) {
  const lifecycle = await roomLifecycle(roomId);
  if (!lifecycle.exists || !lifecycle.terminal) fail("failed-precondition", "Only a verified terminal room may have historical child records deleted.");
  return lifecycle;
}

function validFen(value) {
  if (typeof value !== "string" || value.length > 128) return false;
  try { new Chess(value); return true; } catch { return false; }
}

function operationKey(uid, operationId) { return sha256(`${uid}:${operationId}`); }
function operationProgressKey(itemKey) { return sha256(itemKey); }

async function appendAuditEvent(uid, operationId, key, eventType, eventSeq, payload = {}) {
  const event = {
    callerUid: uid,
    operationId,
    eventSeq,
    eventType,
    path: payload.path || "",
    ts: Date.now(),
    state: payload.state || eventType,
    ...(payload.affectedCount === undefined ? {} : { affectedCount: payload.affectedCount }),
    ...(payload.errorCode ? { errorCode: String(payload.errorCode).slice(0, 64) } : {}),
    ...(payload.selectionHash ? { selectionHash: payload.selectionHash } : {})
  };
  const eventRef = db().ref(`managementAudit/operations/${key}/events/${String(eventSeq).padStart(8, "0")}`);
  const tx = await eventRef.transaction((current) => current || event, undefined, false);
  const stored = tx.snapshot.val();
  if (stored?.operationId !== operationId || stored?.eventType !== eventType) fail("data-loss", "The immutable management audit event conflicts with this operation.");
}

function recentAuditKey(state, key) {
  return `${String(Number(state.startedAt || Date.now())).padStart(13, "0")}_${key}`;
}

async function repairCompletedAudit(state, key) {
  if (state.status !== "completed" || !state.finalEventType || !Number.isInteger(state.eventSeq)) return;
  await appendAuditEvent(state.callerUid, state.operationId, key, state.finalEventType, state.eventSeq, {
    path: state.path, affectedCount: state.result?.affectedCount, selectionHash: state.selectionHash
  });
  await db().ref(`managementAudit/recent/${recentAuditKey(state, key)}`).set({
    operationKey: key, callerUid: state.callerUid, operationId: state.operationId,
    opType: state.opType, path: state.path, state: "completed", updatedAt: state.completedAt || Date.now(),
    affectedCount: Number(state.result?.affectedCount || 0)
  });
}

async function claimOperation(uid, operationId, opType, requestHash, path, selectionHash = null, selection = null, intent = null) {
  const key = operationKey(uid, operationId);
  const stateRef = db().ref(`managementAudit/operationState/${key}`);
  const owner = randomUUID();
  const now = Date.now();
  let invalid = false;
  let busy = false;
  const tx = await stateRef.transaction((current) => {
    invalid = false; busy = false;
    if (current && (current.callerUid !== uid || current.operationId !== operationId || current.requestHash !== requestHash
      || current.opType !== opType || current.path !== path || (current.selectionHash || null) !== (selectionHash || null))) {
      invalid = true; return;
    }
    if (current?.status === "completed") return current;
    if (current?.leaseExpiresAt && current.leaseExpiresAt > now) { busy = true; return; }
    return {
      callerUid: uid, operationId, requestHash, opType, path,
      ...(selectionHash ? { selectionHash } : {}),
      ...(selection ? { selection } : {}),
      ...(current?.intent || intent ? { intent: current?.intent || intent } : {}),
      status: "started", leaseOwner: owner, leaseGeneration: Number(current?.leaseGeneration || 0) + 1,
      leaseExpiresAt: now + OPERATION_LEASE_MS, startedAt: current?.startedAt || now,
      eventSeq: Number(current?.eventSeq || 0) + 1,
      progress: current?.progress || {}
    };
  }, undefined, false);
  if (invalid) fail("already-exists", "This operation ID is already bound to a different request.");
  if (!tx.committed && busy) fail("aborted", "This management operation is already running. Retry after its lease expires.");
  if (!tx.snapshot.exists()) fail("unavailable", "The management operation state could not be established.");
  const state = tx.snapshot.val();
  if (state.status === "started" && (!tx.committed || state.leaseOwner !== owner
    || !Number.isSafeInteger(state.leaseGeneration) || state.leaseGeneration < 1)) {
    // Never return a claim merely because the transaction returned some state.
    // A started state must be the committed lease created by this invocation.
    if (busy) fail("aborted", "This management operation is already running. Retry after its lease expires.");
    fail("aborted", "The management operation claim was not committed to this worker.");
  }
  if (state.status === "completed") {
    await repairCompletedAudit(state, key);
  } else {
    await appendAuditEvent(uid, operationId, key, "started", state.eventSeq, { path, selectionHash: selectionHash || undefined });
    await db().ref(`managementAudit/recent/${recentAuditKey(state, key)}`).set({
      operationKey: key, callerUid: uid, operationId, opType, path, state: "started", updatedAt: now
    });
  }
  return { key, stateRef, state, owner, generation: state.leaseGeneration, completed: state.status === "completed" };
}

export async function verifyOperationLease(claim) {
  const now = Date.now();
  const tx = await claim.stateRef.transaction((current) => {
    // RTDB transaction callbacks can first observe null when the value is not
    // cached. Returning undefined would abort before the server compares that
    // local guess with the current remote value. Propose null as a non-creating
    // sentinel: if remote data exists, RTDB retries the updater with that value;
    // if it is genuinely absent, the result remains absent and ownership fails.
    if (current === null) return null;
    if (current.status !== "started" || current.leaseOwner !== claim.owner
      || current.leaseGeneration !== claim.generation || current.leaseExpiresAt <= now) return;
    return { ...current, leaseExpiresAt: now + OPERATION_LEASE_MS };
  });
  const actual = tx.snapshot.val();
  if (!tx.committed || actual?.status !== "started" || actual?.leaseOwner !== claim.owner
    || actual?.leaseGeneration !== claim.generation || actual?.leaseExpiresAt <= now) {
    fail("aborted", "This management operation no longer owns its execution lease.");
  }
  claim.state = actual;
}

async function finishOperation(claim, operationId, eventType, result, path) {
  const now = Date.now();
  const tx = await claim.stateRef.transaction((current) => {
    if (current === null) return null;
    if (current?.leaseOwner !== claim.owner || current?.leaseGeneration !== claim.generation || current.status !== "started" || current.leaseExpiresAt <= now) return;
    return { ...current, status: "completed", result, finalEventType: eventType, completedAt: now, leaseOwner: null, leaseExpiresAt: 0, eventSeq: Number(current.eventSeq || 0) + 1 };
  }, undefined, false);
  const completed = tx.snapshot.val();
  if (!tx.committed || completed?.status !== "completed" || completed?.leaseOwner != null
    || completed?.operationId !== operationId || sha256(completed?.result) !== sha256(result)) {
    fail("data-loss", "The operation ran but its completion state could not be verified.");
  }
  try {
    await appendAuditEvent(claim.state.callerUid, operationId, claim.key, eventType, completed.eventSeq, { path, affectedCount: result?.affectedCount, selectionHash: claim.state.selectionHash });
  } catch {
    // The persisted operation state contains the result; an auditor can recover
    // the missing event from this state without replaying the mutation.
    throw new HttpsError("data-loss", "The operation completed, but its final audit event is missing. Do not repeat it with a new operation ID.");
  }
  await db().ref(`managementAudit/recent/${recentAuditKey(completed, claim.key)}`).set({
    operationKey: claim.key, callerUid: claim.state.callerUid, operationId,
    opType: claim.state.opType, path, state: "completed", updatedAt: now,
    affectedCount: Number(result?.affectedCount || 0)
  });
  return result;
}

async function updateOperationProgress(claim, itemKey, status) {
  const now = Date.now();
  const progressKey = operationProgressKey(itemKey);
  const tx = await claim.stateRef.transaction((current) => {
    if (current === null) return null;
    if (current?.leaseOwner !== claim.owner || current?.leaseGeneration !== claim.generation || current.status !== "started" || current.leaseExpiresAt <= now) return;
    const progress = { ...(current.progress || {}), [progressKey]: status };
    return { ...current, progress, leaseExpiresAt: now + OPERATION_LEASE_MS, eventSeq: Number(current.eventSeq || 0) + 1 };
  }, undefined, false);
  const actual = tx.snapshot.val();
  if (!tx.committed || actual?.status !== "started" || actual?.leaseOwner !== claim.owner
    || actual?.leaseGeneration !== claim.generation || actual?.progress?.[progressKey] !== status
    || actual?.leaseExpiresAt <= now) fail("aborted", "The cleanup operation lost its execution lease.");
  claim.state = actual;
  return actual.eventSeq;
}

async function saveOperationItemMetadata(claim, itemKey, metadata) {
  const now = Date.now();
  const progressKey = operationProgressKey(itemKey);
  const tx = await claim.stateRef.transaction((current) => {
    if (current === null) return null;
    if (current?.leaseOwner !== claim.owner || current?.leaseGeneration !== claim.generation || current.status !== "started" || current.leaseExpiresAt <= now) return;
    const progress = { ...(current.progress || {}), [progressKey]: { state: "deleting", metadata } };
    return { ...current, progress, leaseExpiresAt: now + OPERATION_LEASE_MS };
  }, undefined, false);
  const actual = tx.snapshot.val();
  if (!tx.committed || actual?.status !== "started" || actual?.leaseOwner !== claim.owner
    || actual?.leaseGeneration !== claim.generation || actual?.progress?.[progressKey]?.state !== "deleting"
    || actual?.leaseExpiresAt <= now) fail("aborted", "The cleanup operation lost its execution lease.");
  claim.state = actual;
}

async function finalizePlayInviteIndexes(inviteId, senderUid, targetUid) {
  await db().ref().update({
    [`managementDirectory/playInvites/${inviteId}`]: null,
    [`playInviteAccounts/${senderUid}/${inviteId}`]: null,
    [`playInviteAccounts/${targetUid}/${inviteId}`]: null
  });
  await Promise.all([senderUid, targetUid].map(async (targetUidValue) => {
    const activeRef = db().ref(`activePlayInvites/${targetUidValue}`);
    await activeRef.transaction((active) => active?.inviteId === inviteId ? null : active, undefined, false);
  }));
}

async function finalizeSavedGameDeletion(ownerUid, gameId, claim) {
  await db().ref().update({
    [`managementDeletedPlayGames/${ownerUid}/${gameId}/status`]: "deleted",
    [`managementDeletedPlayGames/${ownerUid}/${gameId}/deletedAt`]: Date.now(),
    [`managementDirectory/savedPlayGames/${ownerUid}/${gameId}`]: null,
    [`adminWatchIndex/savedGames/${ownerUid}/${gameId}`]: null
  });
}

async function acquireAnnotationGate(scope, id, owner = randomUUID()) {
  const ref = db().ref(`managementGates/boardAnnotations/${scope}/${id}`);
  const now = Date.now();
  let busy = false;
  const tx = await ref.transaction((current) => {
    busy = false;
    if (current?.expiresAt > now) { busy = true; return; }
    return { owner, generation: Number(current?.generation || 0) + 1, acquiredAt: now, expiresAt: now + ACTIVE_ANNOTATION_GATE_MS };
  }, undefined, false);
  if (!tx.committed || tx.snapshot.val()?.owner !== owner) {
    fail(busy ? "aborted" : "unavailable", "This annotation is being changed by another operation. Retry shortly.");
  }
  return { ref, owner, generation: tx.snapshot.val().generation };
}

async function releaseAnnotationGate(gate) {
  await gate.ref.transaction((current) => current?.owner === gate.owner && current?.generation === gate.generation ? null : current, undefined, false);
}

function validateOperationId(value) {
  if (typeof value !== "string" || !OPERATION_ID.test(value)) fail("invalid-argument", "A valid operationId is required.");
  return value;
}

export async function editRtdbManagementRecord(request) {
  const { uid, data } = await authorize(request, ["rootId", "id", "scope", "field", "value", "expectedHash", "operationId"], "mutation");
  const operationId = validateOperationId(data.operationId);
  if (!HASH.test(data.expectedHash || "")) fail("invalid-argument", "A current record hash is required.");
  let path;
  let currentValue;
  let nextValue;
  if (data.rootId === "playInvites") {
    if (typeof data.id !== "string" || !PLAY_INVITE_ID.test(data.id) || data.field !== "initialFen" || !validFen(data.value)) fail("invalid-argument", "Only the starting FEN of a pending invitation can be edited.");
    path = `playInvites/${data.id}`;
    currentValue = (await db().ref(path).get()).val();
    if (!isBoundedPlayInvitation(currentValue, data.id) || currentValue.status !== "pending") fail("failed-precondition", "Only a verified pending invitation can be edited.");
    nextValue = { ...currentValue, initialFen: new Chess(data.value).fen() };
  } else if (data.rootId === "boardAnnotations") {
    if (data.scope !== "room" || typeof data.id !== "string" || !SAFE_KEY.test(data.id) || data.field !== "shapes" || !Array.isArray(data.value)) fail("invalid-argument", "Only room annotation shapes can be edited.");
    path = `boardAnnotations/rooms/${data.id}`;
    currentValue = (await db().ref(path).get()).val();
    if (!isBoundedBoardAnnotation(currentValue, "room", data.id)) fail("failed-precondition", "Only verified room annotations can be edited.");
    await guardAnnotationMutation("room", data.id);
    nextValue = { ...currentValue, shapes: data.value, updatedBy: uid, updatedAt: Date.now() };
    if (!isBoundedBoardAnnotation(nextValue, "room", data.id)) fail("invalid-argument", "The shapes exceed the verified annotation schema or size limit.");
  } else fail("permission-denied", "This RTDB record has no editable fields.");

  const afterHash = sha256(nextValue);
  const hash = sha256({ rootId: data.rootId, id: data.id, scope: data.scope || null, field: data.field, value: data.value, expectedHash: data.expectedHash });
  const claim = await claimOperation(uid, operationId, "edit", hash, path, null, null, { beforeHash: data.expectedHash, afterHash, afterValue: nextValue });
  if (claim.completed) return claim.state.result;
  const gate = data.rootId === "boardAnnotations" ? await acquireAnnotationGate("room", data.id, `${claim.owner}:${claim.generation}`) : null;
  try {
    await verifyOperationLease(claim);
    if (data.rootId === "boardAnnotations") await guardAnnotationMutation("room", data.id);
    const ref = db().ref(path);
    const currentSnapshot = await ref.get();
    const currentHash = currentSnapshot.exists() ? sha256(currentSnapshot.val()) : null;
    if (currentHash === claim.state.intent?.afterHash) {
      return await finishOperation(claim, operationId, "completed", { affectedCount: 1, newVersionHash: currentHash }, path);
    }
    if (currentHash !== data.expectedHash) fail("aborted", "The record changed during editing. Refresh it and review the current value.");
    const intendedValue = claim.state.intent?.afterValue || nextValue;
    const intendedHash = claim.state.intent?.afterHash || afterHash;
    const tx = await ref.transaction((current) => {
      if (current === null) return null;
      if (sha256(current) !== data.expectedHash) return;
      if (data.rootId === "playInvites" && current.status !== "pending") return;
      return intendedValue;
    }, undefined, false);
    if (!tx.committed) fail("aborted", "The record changed during editing. Refresh it and review the current value.");
    if (sha256(tx.snapshot.val()) !== intendedHash) fail("data-loss", "The edited record did not match the verified result.");
    return await finishOperation(claim, operationId, "completed", { affectedCount: 1, newVersionHash: intendedHash }, path);
  } finally {
    if (gate) await releaseAnnotationGate(gate);
  }
}

export async function resumeRtdbManagementOperation(request) {
  const { uid, data } = await authorize(request, ["operationId"], "mutation");
  const operationId = validateOperationId(data.operationId);
  const key = operationKey(uid, operationId);
  const prior = (await db().ref(`managementAudit/operationState/${key}`).get()).val();
  if (!prior || prior.callerUid !== uid || prior.operationId !== operationId) fail("not-found", "The management operation was not found.");
  if (prior.status === "completed") {
    await repairCompletedAudit(prior, key);
    return prior.result;
  }
  if (prior.opType === "delete") {
    return deleteRtdbManagementRecords({ ...request, data: { operationId } });
  }
  if (prior.opType !== "edit" || !prior.intent?.afterValue || !HASH.test(prior.intent.beforeHash || "")
    || !HASH.test(prior.intent.afterHash || "")) fail("failed-precondition", "This operation has no safe automatic recovery procedure.");
  const isInvite = /^playInvites\/(i_[a-f0-9]{30})$/.exec(prior.path);
  const isAnnotation = /^boardAnnotations\/rooms\/([A-Za-z0-9_:-]{1,128})$/.exec(prior.path);
  if (!isInvite && !isAnnotation) fail("permission-denied", "This operation path is outside the recovery allowlist.");
  const claim = await claimOperation(uid, operationId, "edit", prior.requestHash, prior.path, prior.selectionHash || null, prior.selection || null, prior.intent);
  if (claim.completed) return claim.state.result;
  const gate = isAnnotation ? await acquireAnnotationGate("room", isAnnotation[1], `${claim.owner}:${claim.generation}`) : null;
  try {
    await verifyOperationLease(claim);
    if (isAnnotation) await guardAnnotationMutation("room", isAnnotation[1]);
    const ref = db().ref(prior.path);
    const snap = await ref.get();
    const currentHash = snap.exists() ? sha256(snap.val()) : null;
    if (currentHash === claim.state.intent.afterHash) {
      return await finishOperation(claim, operationId, "completed", { affectedCount: 1, newVersionHash: currentHash }, prior.path);
    }
    if (currentHash !== claim.state.intent.beforeHash) fail("aborted", "The record no longer matches either side of the interrupted edit; it needs manual review.");
    const tx = await ref.transaction((current) => current === null ? null
      : sha256(current) === claim.state.intent.beforeHash ? claim.state.intent.afterValue : undefined, undefined, false);
    if (!tx.committed || sha256(tx.snapshot.val()) !== claim.state.intent.afterHash) fail("data-loss", "The interrupted edit could not be safely resumed.");
    return await finishOperation(claim, operationId, "completed", { affectedCount: 1, newVersionHash: claim.state.intent.afterHash }, prior.path);
  } finally {
    if (gate) await releaseAnnotationGate(gate);
  }
}

async function guardAnnotationMutation(scope, id) {
  if (scope !== "room") fail("failed-precondition", "Student annotations are read-only because their owner-scoped path is reused across sessions.");
  const retentionFence = (await db().ref(`retentionFences/boardAnnotations/rooms/${id}`).get()).val();
  if (retentionFence) fail("failed-precondition", "This closed room annotation has been permanently retired.");
  const lifecycle = await roomLifecycle(id);
  if (!lifecycle.exists) return; // Orphan annotation; fixed identity fields show no room at this path.
  if (!lifecycle.terminal) fail("failed-precondition", "Annotations on pending, active, incomplete, or unknown rooms are protected.");
}

function validateSelection(items, expectedRoot) {
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_BULK_ITEMS) fail("invalid-argument", `Select between 1 and ${MAX_BULK_ITEMS} records.`);
  const keys = new Set();
  const rows = items.map((item) => {
    if (!isPlainObject(item) || !HASH.test(item.expectedHash || "")) fail("invalid-argument", "Every selected record must include its displayed version hash.");
    let key;
    if (expectedRoot === "playInvites") {
      if (!assertExactKeys(item, ["id", "expectedHash"]) || typeof item.id !== "string" || !PLAY_INVITE_ID.test(item.id)) fail("invalid-argument", "A selected invitation ID is invalid.");
      key = item.id;
    } else if (expectedRoot === "boardAnnotations") {
      if (!assertExactKeys(item, ["scope", "id", "expectedHash"]) || item.scope !== "room" || typeof item.id !== "string" || !SAFE_KEY.test(item.id)) fail("invalid-argument", "A selected annotation ID is invalid.");
      key = `${item.scope}/${item.id}`;
    } else if (expectedRoot === "savedPlayGames") {
      if (!assertExactKeys(item, ["ownerUid", "gameId", "expectedHash"]) || typeof item.ownerUid !== "string" || !UID.test(item.ownerUid) || typeof item.gameId !== "string" || !SAVED_GAME_ID.test(item.gameId)) fail("invalid-argument", "A selected saved-game path is invalid.");
      key = `${item.ownerUid}/${item.gameId}`;
    } else if (expectedRoot === "challenges") {
      if (!assertExactKeys(item, ["targetUid", "challengeId", "expectedHash"]) || typeof item.targetUid !== "string" || !UID.test(item.targetUid)
        || typeof item.challengeId !== "string" || !UID.test(item.challengeId)) fail("invalid-argument", "A selected challenge path is invalid.");
      key = `${item.targetUid}/${item.challengeId}`;
    } else if (expectedRoot === "rooms") {
      if (!assertExactKeys(item, ["roomId", "node", "id", "expectedHash"]) || typeof item.roomId !== "string" || !KNOWN_ROOM_ID.test(item.roomId)
        || !["history", "redoStack"].includes(item.node) || typeof item.id !== "string" || !SAFE_KEY.test(item.id) || item.id === "initial") {
        fail("invalid-argument", "A selected room history path is invalid or protected.");
      }
      key = `${item.roomId}/${item.node}/${item.id}`;
    }
    if (keys.has(key)) fail("invalid-argument", "A selected record appears more than once.");
    keys.add(key);
    return { ...item, key };
  });
  if (["challenges", "rooms"].includes(expectedRoot)) {
    const dimensionKeys = expectedRoot === "challenges" ? ["targetUid"] : ["roomId", "node"];
    for (const field of dimensionKeys) {
      if (new Set(rows.map((row) => row[field])).size !== 1) fail("invalid-argument", "A bulk operation must stay within one bounded directory page.");
    }
  }
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

async function markSavedGameDeleted(ownerUid, gameId, claim, expectedHash) {
  const markerRef = db().ref(`managementDeletedPlayGames/${ownerUid}/${gameId}`);
  const marker = { operationKey: claim.key, expectedHash, startedAt: Date.now(), status: "pending" };
  let conflict = false;
  const markerTx = await markerRef.transaction((current) => {
    conflict = false;
    if (current?.status === "deleted" && current.operationKey === claim.key) return current;
    if (current && current.operationKey !== claim.key) { conflict = true; return; }
    return marker;
  }, undefined, false);
  if (conflict || !markerTx.committed) fail("failed-precondition", "This saved game is already being deleted or has been permanently deleted.");
}

async function markChallengeDeleted(targetUid, senderUid, claim, expectedHash) {
  const markerRef = db().ref(`managementDeletedChallenges/${targetUid}/${senderUid}`);
  let conflict = false;
  const tx = await markerRef.transaction((current) => {
    conflict = false;
    if (current?.status === "deleted" && current.operationKey === claim.key) return current;
    if (current && current.operationKey !== claim.key) { conflict = true; return; }
    return { operationKey: claim.key, expectedHash, startedAt: Date.now(), status: "pending" };
  }, undefined, false);
  if (conflict || !tx.committed) fail("failed-precondition", "This challenge is already being deleted or was deleted by another operation.");
}

async function finalizeChallengeDeletion(targetUid, senderUid, claim) {
  const markerRef = db().ref(`managementDeletedChallenges/${targetUid}/${senderUid}`);
  const tx = await markerRef.transaction((current) => current?.operationKey === claim.key
    ? { ...current, status: "deleted", deletedAt: Date.now() }
    : current, undefined, false);
  if (tx.snapshot.val()?.operationKey !== claim.key || tx.snapshot.val()?.status !== "deleted") {
    fail("data-loss", "The challenge was removed, but its anti-resurrection marker could not be finalized.");
  }
}

async function markRoomHistoryDeleted(roomId, node, entryId, claim, expectedHash) {
  const markerRef = db().ref(`managementDeletedRoomHistory/${roomId}/${node}/${entryId}`);
  let conflict = false;
  const tx = await markerRef.transaction((current) => {
    conflict = false;
    if (current?.status === "deleted" && current.operationKey === claim.key) return current;
    if (current && current.operationKey !== claim.key) { conflict = true; return; }
    return { operationKey: claim.key, expectedHash, startedAt: Date.now(), status: "pending" };
  }, undefined, false);
  if (conflict || !tx.committed) fail("failed-precondition", "This room history item is already being deleted or was deleted by another operation.");
}

async function finalizeRoomHistoryDeletion(roomId, node, entryId, claim) {
  const markerRef = db().ref(`managementDeletedRoomHistory/${roomId}/${node}/${entryId}`);
  const tx = await markerRef.transaction((current) => current?.operationKey === claim.key
    ? { ...current, status: "deleted", deletedAt: Date.now() }
    : current, undefined, false);
  if (tx.snapshot.val()?.operationKey !== claim.key || tx.snapshot.val()?.status !== "deleted") {
    fail("data-loss", "The room history item was removed, but its anti-resurrection marker could not be finalized.");
  }
}

function deletionCategory(rootId) {
  if (rootId === "playInvites") return "PLAY INVITATIONS";
  if (rootId === "savedPlayGames") return "FINISHED GAMES";
  if (rootId === "boardAnnotations") return "ROOM ANNOTATIONS";
  if (rootId === "challenges") return "TERMINAL CHALLENGES";
  if (rootId === "rooms") return "ROOM HISTORY RECORDS";
  return "RECORDS";
}

async function removeSelectedRecord(item, rootId, claim) {
  await verifyOperationLease(claim);
  if (rootId === "playInvites") {
    const path = `playInvites/${item.id}`;
    const ref = db().ref(path);
    const current = (await ref.get()).val();
    if (!current) {
      const prior = claim.state.progress?.[operationProgressKey(item.key)];
      const metadata = prior?.metadata || (isPlainObject(prior) ? prior.metadata : null);
      if (metadata?.senderUid && metadata?.targetUid) {
        await finalizePlayInviteIndexes(item.id, metadata.senderUid, metadata.targetUid);
        return "deleted";
      }
      return "alreadyAbsent";
    }
    if (!isBoundedPlayInvitation(current, item.id) || !isTerminalInvite(current)) return "protected";
    if (sha256(current) !== item.expectedHash) return "changed";
    await saveOperationItemMetadata(claim, item.key, { senderUid: current.senderUid, targetUid: current.targetUid });
    await verifyOperationLease(claim);
    const tx = await ref.transaction((value) => {
      if (value === null) return null;
      if (sha256(value) !== item.expectedHash || !isBoundedPlayInvitation(value, item.id) || !isTerminalInvite(value)) return;
      return null;
    }, undefined, false);
    if (!tx.committed && tx.snapshot.exists()) return "changed";
    await finalizePlayInviteIndexes(item.id, current.senderUid, current.targetUid);
    return "deleted";
  }
  if (rootId === "boardAnnotations") {
    const gate = await acquireAnnotationGate("room", item.id, `${claim.owner}:${claim.generation}`);
    try {
      await guardAnnotationMutation(item.scope, item.id);
      const path = `boardAnnotations/rooms/${item.id}`;
      const ref = db().ref(path);
      const current = (await ref.get()).val();
      if (!current) return "alreadyAbsent";
      if (!isBoundedBoardAnnotation(current, "room", item.id)) return "protected";
      if (sha256(current) !== item.expectedHash) return "changed";
      await saveOperationItemMetadata(claim, item.key, { scope: "room", id: item.id, expectedHash: item.expectedHash });
      await verifyOperationLease(claim);
      await guardAnnotationMutation("room", item.id);
      const tx = await ref.transaction((value) => {
        if (value === null) return null;
        if (sha256(value) !== item.expectedHash || !isBoundedBoardAnnotation(value, "room", item.id)) return;
        return null;
      }, undefined, false);
      if (!tx.committed && tx.snapshot.exists()) return "changed";
      await db().ref(`managementDirectory/boardAnnotations/${annotationKey("room", item.id)}`).remove();
      return "deleted";
    } finally {
      await releaseAnnotationGate(gate);
    }
  }
  if (rootId === "savedPlayGames") {
    const path = `liveBoards/${item.ownerUid}/savedPlayGames/${item.gameId}`;
    const ref = db().ref(path);
    const current = (await ref.get()).val();
    if (!current) {
      const marker = (await db().ref(`managementDeletedPlayGames/${item.ownerUid}/${item.gameId}`).get()).val();
      if (marker?.operationKey === claim.key && marker?.status === "deleted") {
        await finalizeSavedGameDeletion(item.ownerUid, item.gameId, claim);
        return "deleted";
      }
      return "alreadyAbsent";
    }
    if (!isBoundedSavedPlayGame(current, item.gameId)) return "protected";
    const status = current.status;
    if (current.finished !== true || status !== "finished" || current.roomId) return "protected";
    if (sha256(current) !== item.expectedHash) return "changed";
    await saveOperationItemMetadata(claim, item.key, { ownerUid: item.ownerUid, gameId: item.gameId, expectedHash: item.expectedHash });
    await verifyOperationLease(claim);
    await markSavedGameDeleted(item.ownerUid, item.gameId, claim, item.expectedHash);
    await verifyOperationLease(claim);
    const scoreQuery = db().ref(`${path}/scoresByPly`).orderByKey().limitToFirst(501);
    const scoreSnapshot = await scoreQuery.get();
    const scoreRows = [];
    scoreSnapshot.forEach((child) => { scoreRows.push([child.key, child.val()]); });
    if (scoreRows.length > 500) {
      await db().ref(`managementDeletedPlayGames/${item.ownerUid}/${item.gameId}`).transaction((marker) =>
        marker?.operationKey === claim.key && marker?.status === "pending" ? null : marker, undefined, false);
      return "protected";
    }
    const tx = await ref.transaction((value) => {
      if (value === null) return null;
      if (sha256(value) !== item.expectedHash || value.finished !== true
        || String(value.status || "") !== "finished" || value.roomId) return;
      return null;
    }, undefined, false);
    if (!tx.committed && tx.snapshot.exists()) {
      await db().ref(`managementDeletedPlayGames/${item.ownerUid}/${item.gameId}`).transaction((marker) =>
        marker?.operationKey === claim.key && marker?.status === "pending" ? null : marker, undefined, false);
      return "changed";
    }
    await finalizeSavedGameDeletion(item.ownerUid, item.gameId, claim);
    return "deleted";
  }
  if (rootId === "challenges") {
    const path = `challenges/${item.targetUid}/${item.challengeId}`;
    const markerRef = db().ref(`managementDeletedChallenges/${item.targetUid}/${item.challengeId}`);
    const gate = await acquireChallengeGate(item.targetUid, item.challengeId, `${claim.owner}:${claim.generation}`);
    try {
      await verifyOperationLease(claim);
      await verifyChallengeGate(gate);
      const current = (await db().ref(path).get()).val();
      if (!current) {
        const marker = (await markerRef.get()).val();
        if (marker?.operationKey === claim.key) {
          await finalizeChallengeDeletion(item.targetUid, item.challengeId, claim);
          return "deleted";
        }
        const prior = claim.state.progress?.[operationProgressKey(item.key)];
        if (prior?.metadata?.targetUid === item.targetUid && prior.metadata.challengeId === item.challengeId) {
          await finalizeChallengeDeletion(item.targetUid, item.challengeId, claim);
          return "deleted";
        }
        return "alreadyAbsent";
      }
      if (!isTerminalChallenge(current)) return "protected";
      if (current.roomId) {
        const room = await roomLifecycle(current.roomId);
        if (!room.exists || !room.terminal) return "protected";
      }
      if (sha256(current) !== item.expectedHash) return "changed";
      await saveOperationItemMetadata(claim, item.key, { targetUid: item.targetUid, challengeId: item.challengeId, expectedHash: item.expectedHash });
      await verifyOperationLease(claim);
      await verifyChallengeGate(gate);
      await markChallengeDeleted(item.targetUid, item.challengeId, claim, item.expectedHash);
      await verifyChallengeGate(gate);
      const latestRoom = current.roomId ? await roomLifecycle(current.roomId) : null;
      if (current.roomId && (!latestRoom?.exists || !latestRoom.terminal)) {
        await markerRef.transaction((marker) => marker?.operationKey === claim.key && marker?.status === "pending" ? null : marker, undefined, false);
        return "protected";
      }
      const ref = db().ref(path);
      const tx = await ref.transaction((value) => value === null ? null
        : sha256(value) === item.expectedHash && isTerminalChallenge(value) ? null : undefined, undefined, false);
      if (!tx.committed && tx.snapshot.exists()) {
        await markerRef.transaction((marker) => marker?.operationKey === claim.key && marker?.status === "pending" ? null : marker, undefined, false);
        return "changed";
      }
      await finalizeChallengeDeletion(item.targetUid, item.challengeId, claim);
      return "deleted";
    } finally {
      await releaseChallengeGate(gate);
    }
  }
  if (rootId === "rooms") {
    const path = `rooms/${item.roomId}/${item.node}/${item.id}`;
    const markerRef = db().ref(`managementDeletedRoomHistory/${item.roomId}/${item.node}/${item.id}`);
    await verifyOperationLease(claim);
    await assertTerminalRoom(item.roomId);
    const current = (await db().ref(path).get()).val();
    if (!current) {
      const marker = (await markerRef.get()).val();
      if (marker?.operationKey === claim.key) {
        await finalizeRoomHistoryDeletion(item.roomId, item.node, item.id, claim);
        return "deleted";
      }
      const prior = claim.state.progress?.[operationProgressKey(item.key)];
      if (prior?.metadata?.roomId === item.roomId && prior.metadata.id === item.id) {
        await finalizeRoomHistoryDeletion(item.roomId, item.node, item.id, claim);
        return "deleted";
      }
      return "alreadyAbsent";
    }
    if (byteLength(current) > MAX_ROOM_HISTORY_ENTRY_BYTES || sha256(current) !== item.expectedHash) return "changed";
    await saveOperationItemMetadata(claim, item.key, { roomId: item.roomId, node: item.node, id: item.id, expectedHash: item.expectedHash });
    await verifyOperationLease(claim);
    await assertTerminalRoom(item.roomId);
    await markRoomHistoryDeleted(item.roomId, item.node, item.id, claim, item.expectedHash);
    await assertTerminalRoom(item.roomId);
    const ref = db().ref(path);
    const tx = await ref.transaction((value) => value === null ? null
      : byteLength(value) <= MAX_ROOM_HISTORY_ENTRY_BYTES && sha256(value) === item.expectedHash ? null : undefined, undefined, false);
    if (!tx.committed && tx.snapshot.exists()) {
      await markerRef.transaction((marker) => marker?.operationKey === claim.key && marker?.status === "pending" ? null : marker, undefined, false);
      return "changed";
    }
    await finalizeRoomHistoryDeletion(item.roomId, item.node, item.id, claim);
    return "deleted";
  }
  fail("permission-denied", "This path cannot be permanently deleted through management.");
}

export async function deleteRtdbManagementRecords(request) {
  const { uid, data } = await authorize(request, ["rootId", "items", "confirmToken", "operationId"], "cleanup");
  const operationId = validateOperationId(data.operationId);
  let rootId = data.rootId;
  let requestedItems = data.items;
  let confirmToken = data.confirmToken;
  if (requestedItems === undefined || rootId === undefined) {
    const prior = (await db().ref(`managementAudit/operationState/${operationKey(uid, operationId)}`).get()).val();
    if (!prior || prior.callerUid !== uid || prior.operationId !== operationId || prior.opType !== "delete" || !Array.isArray(prior.selection)) {
      fail("not-found", "No resumable management deletion exists for this operation ID.");
    }
    const inferredRoot = prior.path === "playInvites/*" ? "playInvites"
      : prior.path === "boardAnnotations/rooms/*" ? "boardAnnotations"
        : prior.path === "liveBoards/*/savedPlayGames/*" ? "savedPlayGames"
          : prior.path === "challenges/*/*" ? "challenges"
            : /^rooms\/[pm]_[a-f0-9]{30}\/(history|redoStack)\/\*$/.test(prior.path) ? "rooms" : null;
    if (!inferredRoot || (rootId && rootId !== inferredRoot)) fail("failed-precondition", "The saved operation path is invalid.");
    rootId = inferredRoot;
    requestedItems = prior.selection;
    confirmToken = `DELETE ${requestedItems.length} ${deletionCategory(rootId)}`;
  }
  if (!["playInvites", "boardAnnotations", "savedPlayGames", "challenges", "rooms"].includes(rootId)) fail("permission-denied", "This RTDB root does not support permanent deletion.");
  const items = validateSelection(requestedItems, rootId);
  const requiredConfirmation = `DELETE ${items.length} ${deletionCategory(rootId)}`;
  if (confirmToken !== requiredConfirmation) fail("failed-precondition", "The typed confirmation does not match this exact selection.");
  const selectionHash = sha256(items.map(({ key, expectedHash }) => ({ key, expectedHash })));
  const path = rootId === "savedPlayGames" ? `liveBoards/*/savedPlayGames/*`
    : rootId === "boardAnnotations" ? "boardAnnotations/rooms/*"
      : rootId === "challenges" ? "challenges/*/*"
        : rootId === "rooms" ? `rooms/${items[0].roomId}/${items[0].node}/*` : "playInvites/*";
  const requestHash = sha256({ rootId, selectionHash, confirmToken: requiredConfirmation });
  const claim = await claimOperation(uid, operationId, "delete", requestHash, path, selectionHash, items);
  if (claim.completed) return claim.state.result;
  const counts = { deleted: 0, alreadyAbsent: 0, changed: 0, protected: 0 };
  for (const item of items) {
    const prior = claim.state.progress?.[operationProgressKey(item.key)];
    if (prior === "deleted") { counts.deleted += 1; continue; }
    if (prior === "alreadyAbsent") { counts.alreadyAbsent += 1; continue; }
    const result = await removeSelectedRecord(item, rootId, claim);
    counts[result] += 1;
    const eventSeq = await updateOperationProgress(claim, item.key, result);
    await appendAuditEvent(uid, operationId, claim.key, "record-result", eventSeq, {
      path: rootId, state: result
    });
  }
  return finishOperation(claim, operationId, "completed", { affectedCount: counts.deleted, ...counts }, path);
}

export async function writeBoardAnnotation(request) {
  const callerUid = requireCaller(request);
  const data = validateRequest(request, ["scope", "id", "shapes", "clientAt"]);
  if (!(["room", "student"].includes(data.scope)) || typeof data.id !== "string" || !SAFE_KEY.test(data.id)
    || !Array.isArray(data.shapes) || data.shapes.length > 64) fail("invalid-argument", "The board annotation request is invalid.");
  if (data.scope === "student" && callerUid !== data.id) fail("permission-denied", "A student may write only their own annotations.");
  const gate = await acquireAnnotationGate(data.scope, data.id, randomUUID());
  try {
    const retentionFencePath = `retentionFences/boardAnnotations/${data.scope === "room" ? "rooms" : "students"}/${data.id}`;
    const retentionFenceRef = db().ref(retentionFencePath);
    let retentionFence = (await retentionFenceRef.get()).val();
    if (retentionFence) {
      const clientAt = Number(data.clientAt);
      const now = Date.now();
      const editHash = sha256({ clientAt, shapes: data.shapes });
      const freshStudentEdit = data.scope === "student" && Number.isSafeInteger(clientAt)
        && clientAt > Number(retentionFence.deletedAt || 0)
        && clientAt <= now + ANNOTATION_REOPEN_FUTURE_SKEW_MS
        && now - clientAt <= ANNOTATION_REOPEN_MAX_AGE_MS;
      if (!freshStudentEdit || !["permanent", "deleted", "reopened"].includes(retentionFence.status)) {
        fail("failed-precondition", "This annotation generation was retired; submit a fresh student edit to reopen it.");
      }
      if (retentionFence.status === "reopened") {
        const lastAcceptedAt = Number(retentionFence.lastAcceptedClientAt || retentionFence.deletedAt || 0);
        if (clientAt < lastAcceptedAt || (clientAt === lastAcceptedAt && retentionFence.lastAcceptedEditHash !== editHash)) {
          fail("failed-precondition", "This annotation edit is older than a newer accepted student edit.");
        }
      }
      if (["permanent", "deleted", "reopened"].includes(retentionFence.status)) {
        const priorDeletedAt = Number(retentionFence.deletedAt);
        const wasReopened = retentionFence.status === "reopened";
        const nextFence = { ...retentionFence, status: "reopened", reopenedAt: retentionFence.reopenedAt || now,
          lastAcceptedClientAt: clientAt, lastAcceptedEditHash: editHash,
          generation: Number(retentionFence.generation || 0) + (wasReopened ? 0 : 1) };
        // The shared per-annotation writer gate serializes this update with
        // cleanup. Rules deny clients direct writes to both fence locations.
        await retentionFenceRef.set(nextFence);
        const reopened = (await retentionFenceRef.get()).val();
        if (reopened?.status !== "reopened" || Number(reopened.deletedAt) !== priorDeletedAt
          || Number(reopened.generation) !== nextFence.generation) {
          fail("aborted", "The annotation retention fence changed. Retry the fresh edit.");
        }
        retentionFence = reopened;
      }
    }
    if (data.scope === "room") {
      const roomPath = `rooms/${data.id}`;
      const [status, closedAt] = await Promise.all([
        db().ref(`${roomPath}/status`).get(), db().ref(`${roomPath}/meta/closedAt`).get(),
      ]);
      if (!status.exists() || !["pending", "active"].includes(status.val()) || closedAt.exists()) fail("failed-precondition", "The room is not accepting annotation changes.");
    }
  const record = { shapes: data.shapes, updatedBy: callerUid, updatedAt: Date.now() };
  if (!isBoundedBoardAnnotation(record, data.scope, data.id)) fail("invalid-argument", "The annotation exceeds its schema or 16 KiB size limit.");
  const path = `boardAnnotations/${data.scope}s/${data.id}`;
  const previousAnnotation = (await db().ref(path).get()).val();
  await db().ref().update({
    [path]: record,
    [`managementDirectory/boardAnnotations/${annotationKey(data.scope, data.id)}`]: {
      scope: data.scope, id: data.id, updatedAt: record.updatedAt, shapeCount: record.shapes.length
    }
  });
    await refreshBoardAnnotationExpiryQueue(data.scope, data.id, record, db());
    const previousGeneration = lifecycleGenerationFor(data.scope === "student" ? "studentAnnotations" : "roomAnnotations",
      data.id, previousAnnotation);
    const currentGeneration = lifecycleGenerationFor(data.scope === "student" ? "studentAnnotations" : "roomAnnotations",
      data.id, record);
    if (previousGeneration && previousGeneration !== currentGeneration) {
      const oldQueueKey = expiryQueueKey(data.scope === "student" ? "studentAnnotations" : "roomAnnotations",
        data.id, previousGeneration, data.scope === "student" ? data.id : null);
      if (oldQueueKey) await db().ref(`expiryQueue/${oldQueueKey}`).remove();
    }
    return { written: true, updatedAt: record.updatedAt };
  } finally {
    await releaseAnnotationGate(gate);
  }
}

export async function listSavedPlayGames(request) {
  const { data } = await authorize(request, ["ownerUid", "cursor", "limit"], "directory");
  if (typeof data.ownerUid !== "string" || !UID.test(data.ownerUid)) fail("invalid-argument", "A valid owner UID is required.");
  const limit = pageLimit(data.limit);
  const cursor = data.cursor ?? null;
  const page = await pageCollection(`managementDirectory/savedPlayGames/${data.ownerUid}`, cursor, Math.min(limit, 5), MAX_DIRECTORY_ENTRY_BYTES, (id, value) => {
    if (!isSavedGameDirectoryEntry(id, value)) fail("failed-precondition", "A saved-game directory entry is invalid.");
    return { ...value, id };
  });
  const entries = [];
  for (const entry of page.entries) {
    const [snapshot, markerSnapshot] = await Promise.all([
      db().ref(`liveBoards/${data.ownerUid}/savedPlayGames/${entry.id}`).get(),
      db().ref(`managementDeletedPlayGames/${data.ownerUid}/${entry.id}`).get()
    ]);
    const value = snapshot.val();
    if (!snapshot.exists() || markerSnapshot.val()?.status === "deleted" || !isBoundedSavedPlayGame(value, entry.id)) {
      await db().ref(`managementDirectory/savedPlayGames/${data.ownerUid}/${entry.id}`).remove();
      continue;
    }
    if (savedGameReviewExpired(value)) {
      await db().ref().update({
        [`managementDirectory/savedPlayGames/${data.ownerUid}/${entry.id}`]: null,
        [`adminWatchIndex/savedGames/${data.ownerUid}/${entry.id}`]: null
      });
      continue;
    }
    entries.push({ ...entry, versionHash: sha256(value), canDelete: value.finished === true && value.status === "finished" && !value.roomId });
  }
  return assertResponseSize({ rootId: "savedPlayGames", ownerUid: data.ownerUid, ...page, entries });
}

export async function listRtdbManagementAudit(request) {
  const { data } = await authorize(request, ["cursor", "limit"], "directory");
  const limit = Math.min(pageLimit(data.limit), 20);
  const cursor = data.cursor ?? null;
  let query = db().ref("managementAudit/recent").orderByKey();
  if (cursor !== null) {
    if (typeof cursor !== "string" || !/^\d{13}_[a-f0-9]{64}$/.test(cursor)) fail("invalid-argument", "The audit cursor is invalid.");
    query = query.endBefore(cursor);
  }
  const snapshot = await query.limitToLast(limit + 1).get();
  const rows = [];
  snapshot.forEach((child) => { rows.push({ key: child.key, value: child.val() }); });
  const hasMore = rows.length > limit;
  const recentRows = (hasMore ? rows.slice(1) : rows).reverse();
  const entries = await Promise.all(recentRows.map(async ({ key, value }) => {
    const operationKeyValue = value.operationKey;
    if (typeof operationKeyValue !== "string" || !/^[a-f0-9]{64}$/.test(operationKeyValue)) return { key, ...value };
    const [stateSnapshot, eventSnapshot] = await Promise.all([
      db().ref(`managementAudit/operationState/${operationKeyValue}`).get(),
      db().ref(`managementAudit/operations/${operationKeyValue}/events`).orderByKey().limitToLast(5).get()
    ]);
    const state = stateSnapshot.val();
    const lastEvents = [];
    eventSnapshot.forEach((child) => {
      const event = child.val() || {};
      lastEvents.push({
        eventSeq: event.eventSeq, eventType: event.eventType, ts: event.ts,
        state: event.state, affectedCount: event.affectedCount, errorCode: event.errorCode
      });
    });
    const progress = Object.values(state?.progress || {}).reduce((counts, item) => {
      const status = typeof item === "string" ? item : item?.state || "pending";
      counts[status] = (counts[status] || 0) + 1;
      return counts;
    }, {});
    return { key, ...value, operationStatus: state?.status || "unknown", progress, lastEvents };
  }));
  const nextCursor = hasMore ? entries.at(-1)?.key || null : null;
  return assertResponseSize({ entries, nextCursor, hasMore, countKind: "not-counted" });
}

export const RTDB_MANAGEMENT_LIMITS = Object.freeze({
  maxRequestBytes: MAX_REQUEST_BYTES,
  maxResponseBytes: MAX_RESPONSE_BYTES,
  maxPageSize: MAX_PAGE_SIZE,
  defaultPageSize: DEFAULT_PAGE_SIZE,
  maxDirectoryEntryBytes: MAX_DIRECTORY_ENTRY_BYTES,
  maxPlayInviteBytes: MAX_PLAY_INVITE_BYTES,
  maxAnnotationBytes: MAX_ANNOTATION_BYTES,
  maxPresenceBytes: MAX_PRESENCE_BYTES,
  maxProfileBytes: MAX_PROFILE_BYTES,
  maxUserRoomBytes: MAX_USER_ROOM_BYTES,
  maxSavedGameBytes: MAX_SAVED_GAME_BYTES,
  maxBulkItems: MAX_BULK_ITEMS,
  maxRoomHistoryEntryBytes: MAX_ROOM_HISTORY_ENTRY_BYTES,
  maxActiveAnnotationGateMs: ACTIVE_ANNOTATION_GATE_MS,
  operationLeaseMs: OPERATION_LEASE_MS
});
