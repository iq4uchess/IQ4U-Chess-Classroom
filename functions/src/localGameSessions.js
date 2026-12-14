import { onCall, HttpsError } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import { Chess } from "chess.js";
import { db, requireCaller } from "./shared.js";
import { withLocalGameMutationLock } from "./localGameMutationLock.js";
import { eligibleAtFromVerifiedTimestamp, refreshLocalGameExpiryQueue } from "./rtdbRetention.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const GAME_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const SESSION_RE = /^[A-Za-z0-9_:-]{8,128}$/;
const MAX_GAME_BYTES = 512 * 1024;
const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const ACTIVE_SESSION_SCHEMA = 1;
const SESSION_LEASE_MS = 2 * 60 * 1000;
const SAFE_ROOT_KEYS = new Set(["uid", "meta", "gameState", "training", "sync", "activeSessions"]);

function localRetentionGeneration(uid, gameId, now) {
  const digest = createHash("sha256").update(`${uid}\n${gameId}\n${now}`).digest("hex").slice(0, 24);
  return `lg_${now}_${digest}`;
}

function localGameHasVerifiedTerminalPosition(snapshot) {
  if (snapshot?.meta?.status !== "ended" || snapshot?.gameState?.gameEnded !== true
    || typeof snapshot?.gameState?.fen !== "string" || typeof snapshot?.meta?.startingFen !== "string"
    || !Array.isArray(snapshot?.gameState?.moveHistory) || snapshot.gameState.moveHistory.length > 500) return false;
  try {
    const chess = new Chess(snapshot.meta.startingFen || DEFAULT_FEN);
    for (const move of snapshot.gameState.moveHistory) {
      if (!move || typeof move.from !== "string" || typeof move.to !== "string"
        || !chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) })) return false;
    }
    return chess.fen() === snapshot.gameState.fen && chess.isGameOver();
  }
  catch { return false; }
}

function matchingCanonicalReviewGame(snapshot, gameId, reviewGame) {
  const expectedStatus = snapshot?.meta?.status === "ended" ? "finished" : "active";
  const localMoves = snapshot?.gameState?.moveHistory;
  if (!reviewGame || reviewGame.gameId !== gameId || reviewGame.status !== expectedStatus
    || reviewGame.finished !== (expectedStatus === "finished") || reviewGame.fen !== snapshot?.gameState?.fen
    || !Array.isArray(localMoves) || !Array.isArray(reviewGame.moveHistory)
    || reviewGame.moveHistory.length !== localMoves.length || reviewGame.moveHistory.length > 500) return false;
  if (localMoves.some((move, index) => move?.from !== reviewGame.moveHistory[index]?.from
    || move?.to !== reviewGame.moveHistory[index]?.to
    || (move?.promotion || null) !== (reviewGame.moveHistory[index]?.promotion || null))) return false;
  try {
    const chess = new Chess(reviewGame.startingFen || DEFAULT_FEN);
    for (const move of reviewGame.moveHistory) {
      if (!move || typeof move.from !== "string" || typeof move.to !== "string"
        || !chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) })) return false;
    }
    return chess.fen() === reviewGame.fen
      && (expectedStatus === "active" ? snapshot.gameState.gameEnded !== true : chess.isGameOver());
  } catch { return false; }
}

function localGameExpired(record, now) {
  if (!record?.meta?.retentionGeneration) return false;
  if (Object.keys(record.activeSessions || {}).length) return false;
  const migrationAt = record.meta.retentionMigrationVersion === 1
    && !Number.isSafeInteger(Number(record.meta.retentionMigrationSupersededAt))
    ? Number(record.meta.retentionMigrationAt) : 0;
  if (record.meta.status === "ended" && !Number.isSafeInteger(Number(record.meta.retentionCompletedAt)) && !migrationAt) return false;
  const lastActivityAt = migrationAt || Number(record.meta.retentionCompletedAt || record.meta.lastActivityAt);
  const expiresAt = eligibleAtFromVerifiedTimestamp(lastActivityAt);
  return !!expiresAt && expiresAt <= now;
}

// RTDB prunes nulls and empty nodes on write, so retention byte stamps must
// be computed over the stored shape or the deletion gate's exact-size check
// fails until scheduled coverage restamps the record (Wave 4 writer fix).
function pruneEmptyRtdbObjects(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    if (child === null || child === undefined) continue;
    if (Array.isArray(child) && child.length === 0) continue;
    const normalized = pruneEmptyRtdbObjects(child);
    if (normalized && typeof normalized === "object" && !Array.isArray(normalized) && !Object.keys(normalized).length) continue;
    next[key] = normalized;
  }
  return next;
}

function stampLocalRetentionBytes(record) {
  record.meta.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(record), "utf8");
    if (record.meta.retentionBytes === size) return size;
    record.meta.retentionBytes = size;
  }
  return Buffer.byteLength(JSON.stringify(record), "utf8");
}

function stampSavedRetentionBytes(record) {
  record.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(record), "utf8");
    if (record.retentionBytes === size) return size;
    record.retentionBytes = size;
  }
  return Buffer.byteLength(JSON.stringify(record), "utf8");
}

function requiredId(value, regex, label) {
  if (typeof value !== "string" || !regex.test(value)) throw new HttpsError("invalid-argument", `Invalid ${label}.`);
  return value;
}

function localGameRef(database, uid, gameId) {
  return database.ref(`users/${uid}/playTraining/localGames/${gameId}`);
}

function retentionFenceRef(database, uid, gameId) {
  return database.ref(`retentionFences/localGames/${uid}/${gameId}`);
}

function assertNotFenced(fence) {
  if (fence.exists()) throw new HttpsError("failed-precondition", "This saved game has been retired.");
}

function assertSessionIds(gameSessionId, trainingSessionId) {
  requiredId(gameSessionId, SESSION_RE, "game session");
  requiredId(trainingSessionId, SESSION_RE, "training session");
}

function sessionMarker(record, gameSessionId) {
  const marker = record?.activeSessions?.[gameSessionId];
  return marker?.schemaVersion === ACTIVE_SESSION_SCHEMA
    && marker.gameOwnerSessionId === gameSessionId
    && marker.trainingOwnerSessionId === record?.sync?.trainingOwnerSessionId
    && Number.isSafeInteger(Number(marker.lastActiveAt)) ? marker : null;
}

function requireOwner(record, gameSessionId, trainingSessionId, { allowExpired = true } = {}) {
  if (record?.sync?.gameOwnerSessionId !== gameSessionId
    || record?.sync?.trainingOwnerSessionId !== trainingSessionId
    || !sessionMarker(record, gameSessionId)) {
    throw new HttpsError("aborted", "This browser no longer owns the saved game. Take it over to continue.");
  }
  const marker = sessionMarker(record, gameSessionId);
  if (!allowExpired && Date.now() - Number(marker.lastActiveAt) > SESSION_LEASE_MS) {
    throw new HttpsError("deadline-exceeded", "The saved-game session expired. Take it over to continue.");
  }
  return marker;
}

function getCallerAndIds(request) {
  const uid = requireCaller(request);
  requiredId(uid, UID_RE, "student identity");
  const gameId = requiredId(request.data?.gameId, GAME_ID_RE, "game identity");
  const gameSessionId = requiredId(request.data?.gameSessionId, SESSION_RE, "game session");
  const trainingSessionId = requiredId(request.data?.trainingSessionId, SESSION_RE, "training session");
  return { uid, gameId, gameSessionId, trainingSessionId };
}

export async function claimLocalGameSession({ database = db(), uid, gameId, gameSessionId, trainingSessionId, takeover = false, now = Date.now() }) {
  return withLocalGameMutationLock({ database, uid, gameId, now }, async () => {
    assertNotFenced(await retentionFenceRef(database, uid, gameId).get());
    const ref = localGameRef(database, uid, gameId);
    let reason = null;
    let tooLarge = false;
    const tx = await ref.transaction((current) => {
      reason = null;
      tooLarge = false;
      const record = current || {
        uid,
        meta: { kind: "local", gameId, status: "active", createdAt: now, updatedAt: now, lastActivityAt: now },
        gameState: { fen: null, moveHistory: [] },
        training: {}, sync: {}, activeSessions: {}
      };
      if (record.uid !== uid || record.meta?.kind !== "local" || record.meta?.gameId !== gameId) {
        reason = "identity-mismatch";
        return;
      }
      if (localGameExpired(record, now)) {
        reason = "local-game-expired";
        return;
      }
      const owner = record.sync?.gameOwnerSessionId;
      const sameOwner = owner === gameSessionId && record.sync?.trainingOwnerSessionId === trainingSessionId;
      if (owner && !sameOwner && !takeover) {
        reason = "resume-requires-takeover";
        return;
      }
      const session = record.activeSessions?.[gameSessionId];
      const sessionStartedAt = Number(session?.startedAt) || now;
      const migrationActive = record.meta?.retentionMigrationVersion === 1
        && !Number.isSafeInteger(Number(record.meta?.retentionMigrationSupersededAt));
      const next = {
        ...record,
        meta: { ...(record.meta || {}), retentionGeneration: migrationActive
          ? localRetentionGeneration(uid, gameId, now)
          : record.meta?.retentionGeneration || localRetentionGeneration(uid, gameId, now),
          ...(migrationActive ? { retentionMigrationSupersededAt: now } : {}),
          retentionSchemaVersion: 1, lastActivityAt: now, updatedAt: now },
        training: {
          ...(record.training || {}),
          session: {
            ...(record.training?.session || {}),
            ownerSessionId: trainingSessionId,
            ownerUpdatedAt: now,
            revision: Number(record.training?.session?.revision || record.sync?.trainingRevision || 0) + (sameOwner ? 0 : 1)
          }
        },
        sync: {
          ...(record.sync || {}), gameOwnerSessionId: gameSessionId, trainingOwnerSessionId: trainingSessionId,
          gameOwnerUpdatedAt: now, trainingOwnerUpdatedAt: now, updatedAt: now,
          gameRevision: Number(record.sync?.gameRevision || 0) + (sameOwner ? 0 : 1),
          trainingRevision: Number(record.sync?.trainingRevision || 0) + (sameOwner ? 0 : 1)
        },
        activeSessions: {
          [gameSessionId]: { schemaVersion: ACTIVE_SESSION_SCHEMA, gameOwnerSessionId: gameSessionId,
            trainingOwnerSessionId: trainingSessionId, startedAt: sessionStartedAt, lastActiveAt: now }
        }
      };
      const storedShape = pruneEmptyRtdbObjects(next);
      const size = stampLocalRetentionBytes(storedShape);
      if (size > MAX_GAME_BYTES) { tooLarge = true; return; }
      return storedShape;
    }, undefined, false);
    if (!tx.committed) throw new HttpsError(tooLarge ? "resource-exhausted" : reason === "resume-requires-takeover" || reason === "local-game-expired" ? "failed-precondition" : "aborted",
      tooLarge ? "The saved-game record exceeds its verified size bound."
        : reason === "resume-requires-takeover" ? "Resume this saved game with the Take Over action."
        : reason === "local-game-expired" ? "This saved game has expired and can no longer be resumed."
          : "The saved game changed. Retry.");
    await database.ref(`users/${uid}/playTraining/index`).update({ currentLocalGameId: gameId, updatedAt: now });
    await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
    return { ok: true, gameId, gameSessionId, trainingSessionId, record: tx.snapshot.val() };
  });
}

export async function heartbeatLocalGameSession({ database = db(), uid, gameId, gameSessionId, trainingSessionId, now = Date.now() }) {
  // Kept as a temporary wire-compatibility shim for already-cached clients.
  // New clients use RTDB .info/connected and onDisconnect markers; an old
  // heartbeat must not fabricate gameplay activity or extend inactivity TTL.
  return { ok: true, deprecated: true };
}

export async function saveLocalGameSnapshot({ database = db(), uid, gameId, gameSessionId, trainingSessionId, snapshot, now = Date.now() }) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)
    || Buffer.byteLength(JSON.stringify(snapshot), "utf8") > MAX_GAME_BYTES
    || Object.keys(snapshot).some((key) => !SAFE_ROOT_KEYS.has(key))) {
    throw new HttpsError("invalid-argument", "The saved-game snapshot is invalid or exceeds its bound.");
  }
  if (snapshot.uid !== uid || snapshot.meta?.kind !== "local" || snapshot.meta?.gameId !== gameId
    || typeof snapshot.gameState?.fen !== "string" || !Array.isArray(snapshot.gameState?.moveHistory)
    || snapshot.sync?.gameOwnerSessionId !== gameSessionId
    || snapshot.sync?.trainingOwnerSessionId !== trainingSessionId) {
    throw new HttpsError("invalid-argument", "The saved-game identity or owner session does not match.");
  }
  return withLocalGameMutationLock({ database, uid, gameId, now }, async () => {
    assertNotFenced(await retentionFenceRef(database, uid, gameId).get());
    const ref = localGameRef(database, uid, gameId);
    // Once the Teacher-review record is independently verified, keep its move
    // list as the only full history copy. The local training record remains
    // canonical for scores, drafts, ownership and resume metadata.
    const reviewGame = ["active", "ended"].includes(snapshot.meta?.status)
      ? (await database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).get()).val() : null;
    const compactSnapshot = matchingCanonicalReviewGame(snapshot, gameId, reviewGame)
      ? { ...snapshot, gameState: { ...snapshot.gameState, moveHistory: [] },
        meta: { ...snapshot.meta, reviewGamePath: `liveBoards/${uid}/savedPlayGames/${gameId}` } } : snapshot;
    let stale = false;
    let tooLarge = false;
    const tx = await ref.transaction((current) => {
      stale = false;
      tooLarge = false;
      // A fresh RTDB connection can start a transaction with an empty local
      // cache even when the canonical row exists. Returning null lets RTDB
      // compare against the server and retry this callback with that row.
      if (current == null) { stale = true; return null; }
      if (!current || current.uid !== uid || current.meta?.gameId !== gameId || current.meta?.kind !== "local") {
        stale = true; return;
      }
      try { requireOwner(current, gameSessionId, trainingSessionId); } catch { stale = true; return; }
      if (localGameExpired(current, now)) { stale = true; return; }
      if (current.meta?.status === "ended" && snapshot.meta?.status !== "ended") { stale = true; return; }
      const verifiedCompletion = !current.meta?.retentionCompletedAt && localGameHasVerifiedTerminalPosition(snapshot);
      const retentionCompletedAt = Number(current.meta?.retentionCompletedAt)
        || (verifiedCompletion ? now : 0);
      const migrationActive = current.meta?.retentionMigrationVersion === 1
        && !Number.isSafeInteger(Number(current.meta?.retentionMigrationSupersededAt));
      const next = {
        ...compactSnapshot,
        activeSessions: current.activeSessions,
        meta: { ...compactSnapshot.meta,
          status: current.meta?.status === "ended" || verifiedCompletion ? "ended" : "active",
          completedAt: retentionCompletedAt || null,
          retentionCompletedAt: retentionCompletedAt || null,
          retentionGeneration: migrationActive ? localRetentionGeneration(uid, gameId, now)
            : current.meta?.retentionGeneration || localRetentionGeneration(uid, gameId, now),
          ...(current.meta?.retentionMigrationAt ? { retentionMigrationAt: current.meta.retentionMigrationAt,
            retentionMigrationVersion: current.meta.retentionMigrationVersion } : {}),
          ...(migrationActive ? { retentionMigrationSupersededAt: now } : current.meta?.retentionMigrationSupersededAt
            ? { retentionMigrationSupersededAt: current.meta.retentionMigrationSupersededAt } : {}),
          retentionSchemaVersion: 1, updatedAt: now, lastActivityAt: now, retentionBytes: 0 },
        sync: { ...snapshot.sync, updatedAt: now }
      };
      const storedShape = pruneEmptyRtdbObjects(next);
      const byteCount = stampLocalRetentionBytes(storedShape);
      if (byteCount > MAX_GAME_BYTES) { tooLarge = true; return; }
      return storedShape;
    }, undefined, false);
    if (!tx.committed || !tx.snapshot.exists()) {
      if (tooLarge) throw new HttpsError("resource-exhausted", "The saved-game snapshot exceeds its verified size bound.");
      throw new HttpsError(stale ? "aborted" : "not-found", "The saved-game owner changed. Refresh or take over the game.");
    }
    await database.ref(`users/${uid}/playTraining/index`).update({ currentLocalGameId: gameId, updatedAt: now });
    await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
    return { ok: true, record: tx.snapshot.val() };
  });
}

export async function discardLocalGameDraft({ database = db(), uid, gameId, gameSessionId, trainingSessionId, reason, at = Date.now() }) {
  return withLocalGameMutationLock({ database, uid, gameId, now: at }, async () => {
    assertNotFenced(await retentionFenceRef(database, uid, gameId).get());
    const ref = localGameRef(database, uid, gameId);
    let stale = false;
    const tx = await ref.transaction((record) => {
      stale = false;
      // See saveLocalGameSnapshot: a null optimistic value must reach the
      // server so RTDB can retry with a row missed by this worker's cache.
      if (record == null) { stale = true; return null; }
      if (!record) return;
      try { requireOwner(record, gameSessionId, trainingSessionId); } catch { stale = true; return; }
      const draft = record.training?.state?.draft;
      if (!draft || draft.searchStatus !== "in-progress") return record;
      const discardedDraft = { ...draft, searchStatus: "discarded", discardedAt: at,
        discardedReason: String(reason || "training-off").slice(0, 128), updatedAt: at,
        revision: Number(draft.revision || 0) + 1 };
      const next = { ...record,
        training: { ...record.training, state: { ...record.training.state, draft: null,
          discardedDraft, activeTurnKey: null, phase: "idle", updatedAt: at } },
        sync: { ...record.sync, trainingRevision: Number(record.sync?.trainingRevision || 0) + 1, updatedAt: at },
        meta: { ...record.meta, lastActivityAt: at }
      };
      // Wave 4: discard rewrites the record; keep retentionBytes exact over
      // the stored (RTDB-pruned) shape so the deletion gate passes.
      const storedShape = pruneEmptyRtdbObjects(next);
      if (storedShape.meta?.retentionGeneration) stampLocalRetentionBytes(storedShape);
      return storedShape;
    }, undefined, false);
    if ((!tx.committed || !tx.snapshot.exists()) && stale) throw new HttpsError("aborted", "This browser no longer owns the saved game.");
    if (tx.committed && tx.snapshot.exists()) await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
    return { ok: true, discarded: tx.committed && tx.snapshot.exists() };
  });
}

export async function endLocalGameSession({ database = db(), uid, gameId, gameSessionId, trainingSessionId, now = Date.now() }) {
  return withLocalGameMutationLock({ database, uid, gameId, now }, async () => {
    const path = `users/${uid}/playTraining/localGames/${gameId}`;
    const ref = database.ref(path);
    const tx = await ref.transaction((record) => {
      if (record == null) return null;
      if (!record || record.sync?.gameOwnerSessionId !== gameSessionId
        || record.sync?.trainingOwnerSessionId !== trainingSessionId) return;
      const activeSessions = { ...(record.activeSessions || {}) };
      delete activeSessions[gameSessionId];
      const next = { ...record, activeSessions };
      // Wave 4: removing the session shrinks the record; restamp bytes over
      // the stored (RTDB-pruned) shape so retention deletion passes.
      const storedShape = pruneEmptyRtdbObjects(next);
      if (storedShape.meta?.retentionGeneration) stampLocalRetentionBytes(storedShape);
      return storedShape;
    }, undefined, false);
    if (tx.committed && tx.snapshot.exists()) {
      await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
      const current = tx.snapshot.val();
      const remainingSessions = (await database.ref(`${path}/activeSessions`).get()).val() || {};
      if (current.meta?.status === "active" && !Object.keys(remainingSessions).length) {
        const reviewRef = database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`);
        const review = (await reviewRef.get()).val();
        if (review?.gameId === gameId && review.status === "active" && review.finished !== true) {
          await reviewRef.transaction((currentReview) => {
            if (currentReview === null) return null;
            if (currentReview.gameId !== gameId || currentReview.status !== "active" || currentReview.finished === true) return currentReview;
            const nextReview = { ...currentReview, status: "left", finished: false,
              updatedAt: Number(current.meta.lastActivityAt) || Number(currentReview.updatedAt) };
            // Wave 4: re-marking the review copy must keep its byte stamp exact.
            if (nextReview.retentionSchemaVersion === 1) stampSavedRetentionBytes(nextReview);
            return nextReview;
          }, undefined, false);
        }
      }
    }
    return { ok: !!tx.committed && tx.snapshot.exists() };
  });
}

function callable(handler) {
  return onCall({ region: "asia-southeast1", timeoutSeconds: 30 }, async (request) => {
    const ids = getCallerAndIds(request);
    if (handler === claimLocalGameSessionCallableHandler) {
      return claimLocalGameSession({ ...ids, takeover: request.data?.takeover === true });
    }
    if (handler === heartbeatLocalGameSessionCallableHandler) return heartbeatLocalGameSession(ids);
    if (handler === saveLocalGameSnapshotCallableHandler) return saveLocalGameSnapshot({ ...ids, snapshot: request.data?.snapshot });
    if (handler === discardLocalGameDraftCallableHandler) return discardLocalGameDraft({ ...ids, reason: request.data?.reason });
    return endLocalGameSession(ids);
  });
}

function claimLocalGameSessionCallableHandler() {}
function heartbeatLocalGameSessionCallableHandler() {}
function saveLocalGameSnapshotCallableHandler() {}
function discardLocalGameDraftCallableHandler() {}
function endLocalGameSessionCallableHandler() {}

export const claimLocalGameSessionCallable = callable(claimLocalGameSessionCallableHandler);
export const heartbeatLocalGameSessionCallable = callable(heartbeatLocalGameSessionCallableHandler);
export const saveLocalGameSnapshotCallable = callable(saveLocalGameSnapshotCallableHandler);
export const discardLocalGameDraftCallable = callable(discardLocalGameDraftCallableHandler);
export const endLocalGameSessionCallable = callable(endLocalGameSessionCallableHandler);
