// Retention-only copies of the bounded RTDB record schemas. Keeping this
// module independent avoids deploying the unrelated RTDB Management API.
import { retentionRecordByteLength } from "./retentionLifecycle.js";

const MAX_PLAY_INVITE_BYTES = 4 * 1024;
const MAX_ANNOTATION_BYTES = 16 * 1024;
const MAX_SAVED_GAME_BYTES = 512 * 1024;
const PLAY_INVITE_TTL_MS = 5 * 60 * 1000;
const PLAY_INVITE_ID = /^i_[a-f0-9]{30}$/;
const ROOM_ID = /^p_[a-f0-9]{30}$/;
const SAVED_GAME_ID = /^[A-Za-z0-9_:-]{1,128}$/;
const HASH = /^[a-f0-9]{64}$/;
const UID = /^[A-Za-z0-9_:-]{1,128}$/;
const SAFE_KEY = /^[A-Za-z0-9_:-]{1,128}$/;
const BASE_INVITE_FIELDS = ["inviteId", "senderUid", "senderEmail", "targetUid", "targetEmail", "inviterColor",
  "gameConfig", "initialFen", "status", "createdAt", "expiresAt", "requestHash"];
const OPTIONAL_INVITE_FIELDS = ["acceptedBy", "acceptingOperationId", "roomId", "acceptingAt", "acceptedAt",
  "expiredAt", "cancelledAt", "cancelBy", "declinedAt", "declineBy", "retentionSchemaVersion", "retentionBytes"];
const GAME_CONFIG_FIELDS = ["whiteUid", "blackUid", "clockMode", "minutes", "ms", "configuredBy", "locked", "configuredAt"];

function byteLength(value) { return Buffer.byteLength(JSON.stringify(value), "utf8"); }
function isPlainObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function assertExactKeys(value, required, optional = []) {
  if (!isPlainObject(value)) return false;
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && Object.keys(value).every((key) => allowed.has(key));
}
function boundedString(value, maxBytes, maxCodePoints = maxBytes) {
  return typeof value === "string" && value.length > 0 && [...value].length <= maxCodePoints
    && Buffer.byteLength(value, "utf8") <= maxBytes && !/[\u0000-\u001f\u007f]/u.test(value);
}
function nullableBoundedString(value, maxBytes, maxCodePoints = maxBytes) {
  return value === null || boundedString(value, maxBytes, maxCodePoints);
}
function validTimestamp(value) { return Number.isSafeInteger(value) && value >= 0; }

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
  if (invite.acceptingOperationId !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(invite.acceptingOperationId)) return false;
  if (invite.roomId !== undefined && !ROOM_ID.test(invite.roomId)) return false;
  if (invite.retentionSchemaVersion !== undefined && invite.retentionSchemaVersion !== 1) return false;
  if (invite.retentionBytes !== undefined && (!Number.isSafeInteger(invite.retentionBytes)
    || invite.retentionBytes < 0 || invite.retentionBytes > MAX_PLAY_INVITE_BYTES)) return false;
  return OPTIONAL_INVITE_FIELDS.filter((key) => key.endsWith("At"))
    .every((key) => invite[key] === undefined || validTimestamp(invite[key]));
}

export function isBoundedPlayInvitation(invite, expectedInviteId = invite?.inviteId) {
  if (isPlainObject(invite)) invite = {
    ...invite, senderEmail: invite.senderEmail ?? null, targetEmail: invite.targetEmail ?? null,
    gameConfig: isPlainObject(invite.gameConfig)
      ? { ...invite.gameConfig, minutes: invite.gameConfig.minutes ?? null, ms: invite.gameConfig.ms ?? null }
      : invite.gameConfig
  };
  if (!assertExactKeys(invite, BASE_INVITE_FIELDS, OPTIONAL_INVITE_FIELDS)) return false;
  if (typeof expectedInviteId !== "string" || !PLAY_INVITE_ID.test(expectedInviteId) || invite.inviteId !== expectedInviteId) return false;
  if (!boundedString(invite.senderUid, 384, 128) || !boundedString(invite.targetUid, 384, 128)
    || invite.senderUid === invite.targetUid) return false;
  if (!nullableBoundedString(invite.senderEmail, 320, 320) || !nullableBoundedString(invite.targetEmail, 320, 320)) return false;
  if (!(invite.inviterColor === "white" || invite.inviterColor === "black")
    || !boundedString(invite.initialFen, 128, 128) || !HASH.test(invite.requestHash)
    || !validTimestamp(invite.createdAt) || !validTimestamp(invite.expiresAt)
    || invite.expiresAt - invite.createdAt !== PLAY_INVITE_TTL_MS
    && invite.expiresAt - invite.createdAt !== PLAY_INVITE_TTL_MS * 2) return false;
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
  const allowed = ["gameId", "uid", "startingFen", "status", "finished", "completedAt", "leftAt", "expiresAt",
    "fen", "moves", "legalPlies", "drawings", "source", "page", "roomId", "lastMove", "lastSan", "lastUci",
    "moveHistory", "updatedAt", "scoresByPly", "email", "label", "result", "trainingColor",
    "retentionSchemaVersion", "retentionBytes", "retentionHash", "retentionLifecycleAt", "retentionMigrationAt",
    "retentionMigrationVersion", "startedAt"];
  if (!isPlainObject(value) || Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (value.gameId !== undefined && value.gameId !== expectedGameId) return false;
  if (value.uid !== undefined && !UID.test(String(value.uid))) return false;
  if (!SAVED_GAME_ID.test(expectedGameId || "") || expectedGameId === "." || expectedGameId === ".."
    || (!allowInvalidFen && !boundedString(value.fen, 200, 200))
    || (allowInvalidFen && value.fen != null && typeof value.fen !== "string")
    || !["active", "finished", "left"].includes(value.status)
    || typeof value.finished !== "boolean" || (value.status === "finished") !== value.finished
    || !validTimestamp(Number(value.updatedAt || 0))) return false;
  if (value.startingFen != null && !boundedString(value.startingFen, 200, 200)) return false;
  if (value.completedAt != null && !validTimestamp(Number(value.completedAt))) return false;
  if (value.leftAt != null && !validTimestamp(Number(value.leftAt))) return false;
  if (value.expiresAt != null && !validTimestamp(Number(value.expiresAt))) return false;
  if (value.retentionLifecycleAt !== undefined && !validTimestamp(Number(value.retentionLifecycleAt))) return false;
  if (value.startedAt !== undefined && !validTimestamp(Number(value.startedAt))) return false;
  if (value.retentionMigrationAt !== undefined && !validTimestamp(Number(value.retentionMigrationAt))) return false;
  if (value.retentionMigrationVersion !== undefined && value.retentionMigrationVersion !== 1) return false;
  if (value.retentionSchemaVersion !== undefined && ![1, 2].includes(value.retentionSchemaVersion)) return false;
  if (value.retentionHash !== undefined && !HASH.test(String(value.retentionHash))) return false;
  if (value.retentionBytes !== undefined && (!Number.isSafeInteger(value.retentionBytes)
    || value.retentionBytes < 0 || value.retentionBytes > 400 * 1024)) return false;
  if (value.legalPlies !== undefined && (!Number.isInteger(value.legalPlies) || value.legalPlies < 0 || value.legalPlies > 500)) return false;
  if (value.moves !== undefined) {
    if (typeof value.moves === "string") {
      if (Buffer.byteLength(value.moves, "utf8") > 8 * 1024 || /[\u0000-\u001f\u007f]/u.test(value.moves)) return false;
    } else if (Array.isArray(value.moves)) {
      if (value.moves.length > 500 || value.moves.some((token) => typeof token !== "string" || token.length > 16)) return false;
    } else return false;
  }
  if (value.roomId != null && !boundedString(value.roomId, 128, 128)) return false;
  if (value.source != null && !boundedString(value.source, 32, 32)) return false;
  if (value.page != null && !boundedString(value.page, 32, 32)) return false;
  if (value.trainingColor !== undefined && !["white", "black"].includes(value.trainingColor)) return false;
  if (value.lastSan != null && (typeof value.lastSan !== "string" || value.lastSan.length > 32)) return false;
  if (value.lastUci != null && (typeof value.lastUci !== "string" || value.lastUci.length > 16)) return false;
  if (value.email != null && !nullableBoundedString(value.email, 320, 320)) return false;
  if (value.label != null && !nullableBoundedString(value.label, 120, 120)) return false;
  if (value.drawings !== undefined && (!Array.isArray(value.drawings) || value.drawings.length > 64
    || !value.drawings.every((shape) => isPlainObject(shape) && byteLength(shape) <= 256))) return false;
  const history = value.moveHistory == null ? [] : Array.isArray(value.moveHistory) ? value.moveHistory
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
  return retentionRecordByteLength(value) <= MAX_SAVED_GAME_BYTES;
}

export function isShellSavedRecord(value) {
  const allowed = ["trainingColor", "gameId", "uid", "retentionSchemaVersion", "retentionBytes", "retentionHash",
    "retentionMigrationAt", "retentionMigrationVersion", "retentionLifecycleAt", "startedAt", "scoresByPly", "leftAt", "expiresAt"];
  return isPlainObject(value) && value.status === undefined && value.finished === undefined
    && value.fen === undefined && value.moves === undefined && Object.keys(value).every((key) => allowed.includes(key));
}

export function isBoundedTacticsReview(value, expectedAttemptId = value?.attemptId) {
  const allowed = ["attemptId", "uid", "puzzleId", "rating", "startingFen", "moves", "result", "score",
    "completedAt", "retentionLifecycleAt", "expiresAt", "retentionGeneration", "retentionSchemaVersion",
    "retentionHash", "retentionBytes"];
  if (!isPlainObject(value) || Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (!SAFE_KEY.test(String(expectedAttemptId || "")) || value.attemptId !== expectedAttemptId) return false;
  if (!UID.test(String(value.uid || "")) || !boundedString(value.puzzleId, 128, 128)) return false;
  if (value.rating !== undefined && !boundedString(String(value.rating), 32, 32)) return false;
  if (!boundedString(value.startingFen, 200, 200)) return false;
  if (value.moves !== undefined && (typeof value.moves !== "string" || Buffer.byteLength(value.moves, "utf8") > 2 * 1024)) return false;
  if (!["solved", "failed", "resigned"].includes(value.result)) return false;
  if (!isPlainObject(value.score) || Object.keys(value.score).some((k) => !["solvedDelta", "incorrectDelta", "incorrectAttempts", "accuracy"].includes(k))) return false;
  if (!validTimestamp(value.completedAt) || !validTimestamp(value.retentionLifecycleAt)) return false;
  if (value.expiresAt !== undefined && !validTimestamp(value.expiresAt)) return false;
  if (!SAFE_KEY.test(String(value.retentionGeneration || "")) || value.retentionSchemaVersion !== 1) return false;
  if (value.retentionHash !== undefined && !HASH.test(String(value.retentionHash))) return false;
  if (value.retentionBytes !== undefined && (!Number.isSafeInteger(value.retentionBytes)
    || value.retentionBytes < 0 || value.retentionBytes > 16 * 1024)) return false;
  return byteLength(value) <= 16 * 1024;
}

export function isBoundedChallenge(value, expectedSenderUid = value?.from) {
  const allowed = ["from", "fromEmail", "roomId", "fen", "createdAt", "status", "expiresAt", "gameConfig", "generation",
    "retentionSchemaVersion", "retentionBytes", "acceptedBy", "acceptedAt", "declinedBy", "declinedAt", "cancelledBy",
    "cancelledAt", "expiredBy", "expiredAt", "rejectedBy", "rejectedAt"];
  if (!isPlainObject(value) || byteLength(value) > 4 * 1024 || Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (typeof expectedSenderUid !== "string" || !UID.test(expectedSenderUid) || value.from !== expectedSenderUid
    || !["pending", "accepted", "declined", "cancelled", "expired", "rejected"].includes(value.status)) return false;
  if (value.fromEmail !== undefined && !nullableBoundedString(value.fromEmail, 320, 320)) return false;
  if (value.roomId !== undefined && value.roomId !== null && !SAFE_KEY.test(value.roomId)) return false;
  if (value.fen !== undefined && !boundedString(value.fen, 200, 200)) return false;
  if (value.createdAt !== undefined && !validTimestamp(Number(value.createdAt))) return false;
  if (value.generation !== undefined && (!Number.isSafeInteger(value.generation) || value.generation < 0)) return false;
  if (value.retentionSchemaVersion !== undefined && value.retentionSchemaVersion !== 1) return false;
  if (value.retentionBytes !== undefined && (!Number.isSafeInteger(value.retentionBytes)
    || value.retentionBytes < 0 || value.retentionBytes > 8 * 1024)) return false;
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
