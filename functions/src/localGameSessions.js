import { onCall, HttpsError } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import { Chess } from "chess.js";
import { db, requireCaller } from "./shared.js";
import { withLocalGameIndexMutationLock, withLocalGameMutationLock } from "./localGameMutationLock.js";
import { eligibleAtFromVerifiedTimestamp, expiryQueueKey, isRetentionEmergencyDisabled, lifecycleGenerationFor,
  refreshLocalGameExpiryQueue, refreshSavedGameExpiryQueue } from "./rtdbRetention.js";
import { DEFAULT_FEN, FINAL_SCORE_GRACE_MS, compactSavedGameToReview, compactScoresByPly, computeRecordHash,
  countRecordedLegalPlies, normalizeScoresByPly, pruneEmptyRtdbObjects, resolveSavedGameLifecycle,
  stampByteLength } from "./retentionLifecycle.js";
import { summarizeAdminSavedGame } from "./adminWatchIndex.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const GAME_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const SESSION_RE = /^[A-Za-z0-9_:-]{8,128}$/;
const MAX_GAME_BYTES = 512 * 1024;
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
    || !Array.isArray(localMoves) || localMoves.length > 500) return false;
  const replay = countRecordedLegalPlies(reviewGame);
  if (replay.status !== "verified" || replay.ucis.length !== localMoves.length) return false;
  const localMatch = localMoves.every((move, index) => (
    `${move?.from || ""}${move?.to || ""}${move?.promotion || ""}`.toLowerCase() === replay.ucis[index]
  ));
  if (!localMatch) return false;
  return replay.finalFen === reviewGame.fen
    && (expectedStatus === "active" ? snapshot.gameState.gameEnded !== true : replay.isGameOver);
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

// RTDB prunes nulls and empty nodes on write, so retention byte stamps use
// the shared pruneEmptyRtdbObjects helper from retentionLifecycle.js.

function stampLocalRetentionBytes(record) {
  return stampByteLength(record, record.meta);
}

function stampSavedRetentionBytes(record) {
  return stampByteLength(record, record);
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

function reviewOnlyGame(record) {
  return record?.finished === true || record?.status === "finished" || record?.status === "left"
    || record?.retentionSchemaVersion === 2 && ["finished", "left"].includes(record.status);
}

async function fenceReviewOnlyGame({ database, uid, gameId, savedRecord, now }) {
  const fenceRef = retentionFenceRef(database, uid, gameId);
  await fenceRef.transaction((current) => current || {
    status: "deleted",
    deletedAt: now,
    reason: "review-only-game-id",
    sourceRetentionGeneration: lifecycleGenerationFor("savedPlayGames", gameId, savedRecord) || null
  }, undefined, false);
}

async function claimLocalGameRecord({ database, uid, gameId, gameSessionId, trainingSessionId,
  takeover = false, intent = "resume", createdFromGameId = null, now = Date.now(),
  allowActiveLocalOverReview = false }) {
  return withLocalGameMutationLock({ database, uid, gameId, now,
    waitForReleaseMs: takeover ? 2_500 : 0 }, async () => {
    assertNotFenced(await retentionFenceRef(database, uid, gameId).get());
    const savedFence = await database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).get();
    if (savedFence.exists()) throw new HttpsError("failed-precondition", "This saved game has been retired.");
    const savedGame = (await database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).get()).val();
    // A legitimate current local game that is still active and un-fenced must be
    // resumable/takeable even when a stale review-only/left saved record exists
    // for the same id. A genuinely finished/ended game must NEVER be resurrected
    // merely because localGames still says active.
    const savedIsFinished = savedGame?.finished === true || savedGame?.status === "finished";
    if (reviewOnlyGame(savedGame) && (!allowActiveLocalOverReview || savedIsFinished)) {
      await fenceReviewOnlyGame({ database, uid, gameId, savedRecord: savedGame, now });
      throw new HttpsError("failed-precondition", "This saved game is review-only and cannot be resumed.");
    }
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
      // New Game is a creation operation. It must never attach to an older
      // record even if the client generated a colliding or replayed ID.
      if (intent === "new-game" && current) {
        reason = "new-game-id-already-exists";
        return;
      }
      if (localGameExpired(record, now)) {
        reason = "local-game-expired";
        return;
      }
      const owner = record.sync?.gameOwnerSessionId;
      const sameOwner = owner === gameSessionId && record.sync?.trainingOwnerSessionId === trainingSessionId;
      const ownerMarker = owner ? sessionMarker(record, owner) : null;
      const ownerLeaseActive = ownerMarker && now - Number(ownerMarker.lastActiveAt) <= SESSION_LEASE_MS;
      if (owner && !sameOwner && !takeover && ownerLeaseActive) {
        reason = "resume-requires-takeover";
        return;
      }
      const session = record.activeSessions?.[gameSessionId];
      const sessionStartedAt = Number(session?.startedAt) || now;
      const migrationActive = record.meta?.retentionMigrationVersion === 1
        && !Number.isSafeInteger(Number(record.meta?.retentionMigrationSupersededAt));
      const next = {
        ...record,
        meta: { ...(record.meta || {}),
          ...(intent === "new-game" ? { creationIntent: "explicit-new-game", createdFromGameId } : {}),
          retentionGeneration: migrationActive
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
      const storedShape = pruneEmptyRtdbObjects(next) || next;
      const size = stampLocalRetentionBytes(storedShape);
      if (size > MAX_GAME_BYTES) { tooLarge = true; return; }
      return storedShape;
    }, undefined, false);
    if (!tx.committed) throw new HttpsError(tooLarge ? "resource-exhausted" : reason === "resume-requires-takeover" || reason === "local-game-expired" || reason === "new-game-id-already-exists" ? "failed-precondition" : "aborted",
      tooLarge ? "The saved-game record exceeds its verified size bound."
        : reason === "resume-requires-takeover" ? "Resume this saved game with the Take Over action."
          : reason === "local-game-expired" ? "This saved game has expired and can no longer be resumed."
            : reason === "new-game-id-already-exists" ? "A new game must use a fresh game identity."
          : "The saved game changed. Retry.");
    await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
    return { ok: true, gameId, gameSessionId, trainingSessionId, record: tx.snapshot.val() };
  });
}

async function setCurrentLocalGame({ database, uid, expectedGameId, gameId, generation, now }) {
  const indexRef = database.ref(`users/${uid}/playTraining/index`);
  let mismatch = false;
  const tx = await indexRef.transaction((current) => {
    mismatch = false;
    // A newly initialized Admin RTDB reference can invoke this callback with
    // an empty local cache. Explicit null lets RTDB fetch/retry against the
    // server before we make a compare-and-swap decision.
    if (current == null && expectedGameId !== null) return null;
    const currentGameId = current?.currentLocalGameId || null;
    if (currentGameId !== expectedGameId) { mismatch = true; return; }
    return { ...(current || {}), currentLocalGameId: gameId,
      currentLocalGameGeneration: generation || null, updatedAt: now };
  }, undefined, false);
  const finalGameId = tx.snapshot.val()?.currentLocalGameId || null;
  if (!tx.committed || finalGameId !== gameId) {
    throw new HttpsError(mismatch ? "failed-precondition" : "aborted",
      mismatch || finalGameId !== gameId ? `The current game changed (expected ${expectedGameId || "none"}, found ${finalGameId}). Refresh before continuing.`
        : "The current game changed. Retry.");
  }
}

export async function claimLocalGameSession({ database = db(), uid, gameId, gameSessionId, trainingSessionId,
  takeover = false, intent: requestedIntent = null, expectedPreviousGameId, previousGameSessionId,
  previousTrainingSessionId, expectedPreviousGeneration = null, fallbackGame = null, now = Date.now() }) {
  const intent = requestedIntent || (takeover ? "takeover" : "resume");
  if (!["resume", "takeover", "new-game"].includes(intent) || (intent === "new-game" && takeover)) {
    throw new HttpsError("invalid-argument", "Invalid saved-game claim intent.");
  }
  if (intent === "new-game" && expectedPreviousGameId !== null
    && (typeof expectedPreviousGameId !== "string" || !GAME_ID_RE.test(expectedPreviousGameId))) {
    throw new HttpsError("invalid-argument", "Invalid expected previous game identity.");
  }
  if (intent === "new-game" && expectedPreviousGameId === gameId) {
    throw new HttpsError("invalid-argument", "A new game must use a new game identity.");
  }

  return withLocalGameIndexMutationLock({ database, uid,
    waitForReleaseMs: intent === "takeover" ? 2_500 : 0 }, async () => {
    const indexRef = database.ref(`users/${uid}/playTraining/index`);
    const index = (await indexRef.get()).val() || {};
    const currentGameId = index.currentLocalGameId || null;
    const targetFence = await retentionFenceRef(database, uid, gameId).get();
    const targetSavedFence = await database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).get();
    const targetReview = (await database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).get()).val();
    const targetLocalExists = (await localGameRef(database, uid, gameId).get()).exists();
    // A legitimate current local game that is still active and has no authoritative
    // deletion fence is resumable/takeable even if a stale review-only/left saved
    // record exists for the same id. Genuinely finished/ended games are NEVER
    // resumable even if localGames still says active (e.g. failed finalization).
    const localSnap = targetLocalExists ? await localGameRef(database, uid, gameId).get() : null;
    const localRec = localSnap?.val() || null;
    const savedIsFinished = targetReview?.finished === true || targetReview?.status === "finished";
    const localIsFinished = localRec?.meta?.status === "ended" || localRec?.gameState?.gameEnded === true;
    const localActiveCurrent = !!localRec
      && localRec.meta?.status === "active"
      && !localIsFinished
      && !savedIsFinished
      && currentGameId === gameId
      && !targetFence.exists()
      && !targetSavedFence.exists();
    const allowStaleResume = intent !== "new-game" && localActiveCurrent;
    if (intent === "resume" && !currentGameId && !targetLocalExists) {
      throw new HttpsError("failed-precondition", "A new game must be created with explicit new-game intent.");
    }
    if (!allowStaleResume) {
      if (reviewOnlyGame(targetReview) && !targetFence.exists()) {
        await fenceReviewOnlyGame({ database, uid, gameId, savedRecord: targetReview, now });
      }
      if (targetFence.exists() || targetSavedFence.exists() || reviewOnlyGame(targetReview)) {
        throw new HttpsError("failed-precondition", "This saved game has been retired or is review-only.");
      }
    }

    let previousLocal = null;
    let previousReview = null;
    if (intent === "new-game") {
      const expectedPreviousFence = expectedPreviousGameId
        ? await retentionFenceRef(database, uid, expectedPreviousGameId).get() : null;
      const expectedPreviousSavedFence = expectedPreviousGameId
        ? await database.ref(`retentionFences/savedPlayGames/${uid}/${expectedPreviousGameId}`).get() : null;
      const expectedPreviousReview = expectedPreviousGameId
        ? (await database.ref(`liveBoards/${uid}/savedPlayGames/${expectedPreviousGameId}`).get()).val() : null;
      const alreadyRetiredPrevious = currentGameId === null && !!expectedPreviousGameId
        && (expectedPreviousFence?.exists() || expectedPreviousSavedFence?.exists() || reviewOnlyGame(expectedPreviousReview));
      if (expectedPreviousGameId === undefined || (currentGameId !== expectedPreviousGameId && !alreadyRetiredPrevious)) {
        throw new HttpsError("failed-precondition", "The current game changed. Refresh before starting a new game.");
      }
      if (currentGameId) {
        previousLocal = (await localGameRef(database, uid, currentGameId).get()).val();
        previousReview = (await database.ref(`liveBoards/${uid}/savedPlayGames/${currentGameId}`).get()).val();
        const previousFence = await retentionFenceRef(database, uid, currentGameId).get();
        const isReviewOnly = previousFence.exists() || reviewOnlyGame(previousReview)
          || !previousLocal && reviewOnlyGame(previousReview);
        if (!isReviewOnly) {
          if (!previousLocal || previousLocal.meta?.kind !== "local" || previousLocal.meta?.gameId !== currentGameId
            || !previousGameSessionId || !previousTrainingSessionId
            || previousLocal.sync?.gameOwnerSessionId !== previousGameSessionId
            || previousLocal.sync?.trainingOwnerSessionId !== previousTrainingSessionId) {
            throw new HttpsError("failed-precondition", "Only the current game owner can start a new game.");
          }
          try { requireOwner(previousLocal, previousGameSessionId, previousTrainingSessionId); }
          catch { throw new HttpsError("failed-precondition", "The current game owner session is no longer active."); }
          const generation = String(previousLocal.meta?.retentionGeneration || "");
          if (!generation || !expectedPreviousGeneration || expectedPreviousGeneration !== generation) {
            throw new HttpsError("failed-precondition", "The current game generation changed. Refresh before starting a new game.");
          }
          if (previousLocal.meta?.status !== "active" && previousLocal.meta?.status !== "ended") {
            throw new HttpsError("failed-precondition", "The current game is not eligible for replacement.");
          }
        } else if (previousReview && !reviewOnlyGame(previousReview)) {
          throw new HttpsError("failed-precondition", "The previous game lifecycle is not verified.");
        }
      }
    } else if (currentGameId && currentGameId !== gameId) {
      throw new HttpsError("failed-precondition", "This game is no longer current. Resume the current game or start a new game.");
    }

    const result = await claimLocalGameRecord({ database, uid, gameId, gameSessionId, trainingSessionId,
      takeover: intent === "takeover", intent,
      createdFromGameId: intent === "new-game" ? expectedPreviousGameId : null,
      allowActiveLocalOverReview: allowStaleResume, now });

    if (intent === "new-game" && currentGameId && previousLocal && !reviewOnlyGame(previousReview)) {
      const finalized = await finalizePreviousPlayGameCore({ database, uid, gameId: currentGameId,
        reason: "new-game-started", fallbackGame, expectedGameSessionId: previousGameSessionId,
        expectedTrainingSessionId: previousTrainingSessionId,
        expectedGeneration: previousLocal.meta.retentionGeneration, preserveCurrentIndex: true, now });
      if (!finalized.ok && finalized.action !== "preserved-emergency-disable") {
        throw new HttpsError("failed-precondition", "The previous game could not be safely finalized; it remains unchanged.");
      }
    } else if (intent === "new-game" && currentGameId && reviewOnlyGame(previousReview)) {
      await fenceReviewOnlyGame({ database, uid, gameId: currentGameId, savedRecord: previousReview, now });
    }

    await setCurrentLocalGame({ database, uid, expectedGameId: currentGameId, gameId,
      generation: result.record?.meta?.retentionGeneration, now });
    return result;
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
    const index = (await database.ref(`users/${uid}/playTraining/index`).get()).val() || {};
    if (index.currentLocalGameId !== gameId) {
      throw new HttpsError("failed-precondition", "This game is no longer current. Stale saves cannot change the active game.");
    }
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
      const storedShape = pruneEmptyRtdbObjects(next) || next;
      const byteCount = stampLocalRetentionBytes(storedShape);
      if (byteCount > MAX_GAME_BYTES) { tooLarge = true; return; }
      return storedShape;
    }, undefined, false);
    if (!tx.committed || !tx.snapshot.exists()) {
      if (tooLarge) throw new HttpsError("resource-exhausted", "The saved-game snapshot exceeds its verified size bound.");
      throw new HttpsError(stale ? "aborted" : "not-found", "The saved-game owner changed. Refresh or take over the game.");
    }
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
      const storedShape = pruneEmptyRtdbObjects(next) || next;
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
      // Removing the active session shrinks the record; restamp bytes over
      // the stored (RTDB-pruned) shape so retention deletion passes.
      // Browser close/refresh/disconnect MUST NOT mark the latest savedPlayGames
      // record as LEFT; the latest game stays resumable for 48 hours.
      const storedShape = pruneEmptyRtdbObjects(next) || next;
      if (storedShape.meta?.retentionGeneration) stampLocalRetentionBytes(storedShape);
      return storedShape;
    }, undefined, false);
    if (tx.committed && tx.snapshot.exists()) {
      await refreshLocalGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
    }
    return { ok: !!tx.committed && tx.snapshot.exists() };
  });
}

/**
 * Applies the confirmed 30-ply / compact-review lifecycle when starting a new game
 * or explicitly leaving a local game:
 * - Unfinished LEFT < 30 verified legal plies -> immediate permanent delete + fences.
 * - Unfinished LEFT >= 30 legal plies or finished -> compact v2 review (48h) + remove duplicate localGames.
 * - Unverified history -> preserve for safe reconciliation.
 */
async function finalizePreviousPlayGameCore({ database = db(), uid, gameId, reason = "new-game", fallbackGame = null,
  expectedGameSessionId = null, expectedTrainingSessionId = null, expectedGeneration = null,
  preserveCurrentIndex = false, now = Date.now() }) {
  if (!UID_RE.test(String(uid || "")) || !GAME_ID_RE.test(String(gameId || ""))) {
    return { ok: false, action: "invalid-id" };
  }
  return withLocalGameMutationLock({ database, uid, gameId, now, waitForReleaseMs: 2_500 }, async () => {
    const savedRef = database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`);
    const localRef = database.ref(`users/${uid}/playTraining/localGames/${gameId}`);
    const [savedSnap, localSnap, savedFenceSnap, liveBoardSnap] = await Promise.all([
      savedRef.get(),
      localRef.get(),
      database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).get(),
      database.ref(`liveBoards/${uid}`).get()
    ]);
    const saved = savedSnap.val();
    const local = localSnap.val();
    const liveBoard = liveBoardSnap.val() || {};
    const localFence = (await retentionFenceRef(database, uid, gameId).get()).val();
    if (localFence?.status === "review-only") {
      return { ok: true, action: "already-review-only" };
    }
    if (localFence?.status === "deleted") {
      return { ok: true, action: "already-fenced-deleted" };
    }
    if (local && expectedGameSessionId && (local.sync?.gameOwnerSessionId !== expectedGameSessionId
      || local.sync?.trainingOwnerSessionId !== expectedTrainingSessionId)) {
      throw new HttpsError("failed-precondition", "The previous game owner changed before finalization.");
    }
    if (local && expectedGameSessionId) {
      try { requireOwner(local, expectedGameSessionId, expectedTrainingSessionId); }
      catch { throw new HttpsError("failed-precondition", "The previous game owner session is no longer active."); }
    }
    if (local && expectedGeneration && local.meta?.retentionGeneration !== expectedGeneration) {
      throw new HttpsError("failed-precondition", "The previous game generation changed before finalization.");
    }
    if (savedFenceSnap.val()?.status === "deleted") {
      await retentionFenceRef(database, uid, gameId).transaction((current) => current || {
        status: "deleted", deletedAt: now, reason: "saved-game-already-retired",
        retentionGeneration: local?.meta?.retentionGeneration || localRetentionGeneration(uid, gameId, now)
      }, undefined, false);
      await database.ref("/").update({
        [`users/${uid}/playTraining/localGames/${gameId}`]: null,
        [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
        [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
        ...(liveBoard?.savedPlay?.gameId === gameId ? { [`liveBoards/${uid}/savedPlay`]: null } : {})
      });
      return { ok: true, action: "already-fenced-deleted" };
    }
    const existingGeneration = saved ? lifecycleGenerationFor("savedPlayGames", gameId, saved) : null;
    const localGeneration = local ? lifecycleGenerationFor("localGames", gameId, local) : null;
    const mergedSource = (() => {
      if (!saved && !local && !fallbackGame) return null;
      const base = saved || {};
      const localMoves = local?.gameState?.moveHistory || [];
      const fallbackMoves = fallbackGame?.moveHistory || [];
      const savedMoves = base.moveHistory || base.moves || [];
      const chosenMoves = (Array.isArray(savedMoves) ? savedMoves.length : typeof savedMoves === "string" ? savedMoves.trim().split(/\s+/).filter(Boolean).length : Object.keys(savedMoves).length)
        >= Math.max(Array.isArray(localMoves) ? localMoves.length : 0, Array.isArray(fallbackMoves) ? fallbackMoves.length : 0)
        ? savedMoves
        : (localMoves.length >= fallbackMoves.length ? localMoves : fallbackMoves);
      const localCompletedTurns = local?.training?.completedTurns || {};
      const derivedScores = { ...(fallbackGame?.scoresByPly || {}), ...(base.scoresByPly || {}) };
      for (const turn of Object.values(localCompletedTurns)) {
        const ply = Number(turn?.ply);
        if (Number.isInteger(ply) && ply >= 0 && turn?.decision && Number.isFinite(turn.decision.winningAccuracyCpl)) {
          derivedScores[String(ply)] = derivedScores[String(ply)] || {
            winningAccuracyCpl: turn.decision.winningAccuracyCpl,
            qualityTag: turn.decision.qualityTag || null,
            studentColor: turn.studentColor || local?.training?.config?.trainingColor || null,
            completedAt: turn.completedAt || now
          };
        }
      }
      return {
        ...base,
        gameId,
        uid,
        fen: base.fen || local?.gameState?.fen || fallbackGame?.fen,
        startingFen: base.startingFen || local?.meta?.startingFen || fallbackGame?.startingFen || DEFAULT_FEN,
        ...(Array.isArray(chosenMoves) || typeof chosenMoves === "string" ? (typeof chosenMoves === "string" ? { moves: chosenMoves } : { moveHistory: chosenMoves }) : {}),
        scoresByPly: Object.keys(derivedScores).length ? derivedScores : undefined,
        trainingColor: base.trainingColor || local?.training?.config?.trainingColor || fallbackGame?.trainingColor,
        startedAt: base.startedAt || local?.meta?.createdAt || now,
        updatedAt: base.updatedAt || local?.meta?.lastActivityAt || now,
        ...(base.completedAt || local?.meta?.retentionCompletedAt ? { completedAt: base.completedAt || local?.meta?.retentionCompletedAt } : {}),
        ...(base.retentionLifecycleAt ? { retentionLifecycleAt: base.retentionLifecycleAt } : {}),
        finished: base.finished === true || base.status === "finished" || local?.meta?.status === "ended",
        status: (base.finished === true || base.status === "finished" || local?.meta?.status === "ended") ? "finished" : "left"
      };
    })();
    if (!mergedSource) {
      return { ok: true, action: "absent" };
    }
    const targetStatus = mergedSource.finished ? "finished" : "left";
    const disposition = resolveSavedGameLifecycle({ uid, gameId, source: mergedSource, targetStatus, now });

    if ((disposition.action === "delete-immediately" || disposition.action === "compact-retain")
      && await isRetentionEmergencyDisabled({ database })) {
      return { ok: false, action: "preserved-emergency-disable", legalPlies: disposition.legalPlies,
        reason: "retention-emergency-disable" };
    }

    const clearQueueKeys = [];
    if (existingGeneration) {
      const k = expiryQueueKey("savedPlayGames", gameId, existingGeneration, uid);
      if (k) clearQueueKeys.push(k);
    }
    if (localGeneration) {
      const k = expiryQueueKey("localGames", gameId, localGeneration, uid);
      if (k) clearQueueKeys.push(k);
    }

    if (disposition.action === "delete-immediately") {
      await database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).transaction((curr) => (
        curr?.status === "deleted" ? curr : { status: "deleted", deletedAt: now, reason: disposition.reason, generation: existingGeneration || `${gameId}:short:${now}` }
      ), undefined, false);
      await retentionFenceRef(database, uid, gameId).transaction((curr) => (
        curr?.status === "deleted" ? curr : { status: "deleted", deletedAt: now, reason: disposition.reason,
          retentionGeneration: localGeneration || localRetentionGeneration(uid, gameId, now) }
      ), undefined, false);
      const updates = {
        [`liveBoards/${uid}/savedPlayGames/${gameId}`]: null,
        [`users/${uid}/playTraining/localGames/${gameId}`]: null,
        [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
        [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null
      };
      if (liveBoard?.savedPlay?.gameId === gameId) updates[`liveBoards/${uid}/savedPlay`] = null;
      if (liveBoard?.gameId === gameId) updates[`liveBoards/${uid}/gameId`] = null;
      for (const k of clearQueueKeys) updates[`expiryQueue/${k}`] = null;
      await database.ref("/").update(updates);
      if (!preserveCurrentIndex) {
        await database.ref(`users/${uid}/playTraining/index`).transaction((curr) => (
          curr?.currentLocalGameId === gameId
            ? { ...curr, currentLocalGameId: null, currentLocalGameGeneration: null, updatedAt: now } : curr
        ), undefined, false);
      }
      return { ok: true, action: "deleted-short-left-game", legalPlies: disposition.legalPlies, reason };
    }

    if (disposition.action === "compact-retain") {
      const reviewRecord = disposition.reviewRecord;
      const summary = summarizeAdminSavedGame(uid, gameId, reviewRecord, reviewRecord.updatedAt, liveBoard.email || "", liveBoard.label || "");
      const updates = {
        [`liveBoards/${uid}/savedPlayGames/${gameId}`]: reviewRecord,
        [`users/${uid}/playTraining/localGames/${gameId}`]: null,
        [`adminWatchIndex/savedGames/${uid}/${gameId}`]: summary || null,
        [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: {
          gameId,
          finished: reviewRecord.finished === true,
          status: reviewRecord.status,
          updatedAt: Number(reviewRecord.updatedAt || now),
          moveCount: reviewRecord.legalPlies
        }
      };
      if (liveBoard?.savedPlay?.gameId === gameId) updates[`liveBoards/${uid}/savedPlay`] = null;
      const newGen = lifecycleGenerationFor("savedPlayGames", gameId, reviewRecord);
      await retentionFenceRef(database, uid, gameId).transaction((curr) => curr || ({
        status: "review-only", retiredAt: now, reason: "compacted-game-review-only",
        retentionGeneration: localGeneration || localRetentionGeneration(uid, gameId, now),
        reviewGeneration: newGen || null
      }), undefined, false);
      const newKey = newGen ? expiryQueueKey("savedPlayGames", gameId, newGen, uid) : null;
      for (const k of clearQueueKeys) {
        if (k !== newKey) updates[`expiryQueue/${k}`] = null;
      }
      await database.ref("/").update(updates);
      if (!preserveCurrentIndex) {
        await database.ref(`users/${uid}/playTraining/index`).transaction((curr) => (
          curr?.currentLocalGameId === gameId
            ? { ...curr, currentLocalGameId: null, currentLocalGameGeneration: null, updatedAt: now } : curr
        ), undefined, false);
      }
      await refreshSavedGameExpiryQueue(uid, gameId, reviewRecord, database);
      return { ok: true, action: "compacted-and-retained", legalPlies: disposition.legalPlies, reviewRecord, reason };
    }

    // Unverified history: preserve safely without deleting or corrupting existing state.
    return { ok: false, action: "preserved-unverified", reason: disposition.reason };
  });
}

export async function finalizePreviousPlayGame(options) {
  const database = options?.database || db();
  const uid = options?.uid;
  return withLocalGameIndexMutationLock({ database, uid, waitForReleaseMs: 2_500 }, () =>
    finalizePreviousPlayGameCore({ ...options, database }));
}

/**
 * Accepts delayed asynchronous move-score evaluations within the 60s post-finish
 * window while blocking any writes if the canonical game was deleted or fenced.
 */
export async function saveFinalGameScores({ database = db(), uid, gameId, scoresByPly, trainingColor = null, now = Date.now() }) {
  if (!UID_RE.test(String(uid || "")) || !GAME_ID_RE.test(String(gameId || ""))) {
    throw new HttpsError("invalid-argument", "Invalid student or game identity.");
  }
  const compactIncoming = compactScoresByPly(scoresByPly);
  const validTrainingColor = trainingColor === "white" || trainingColor === "black" ? trainingColor : null;
  if (!compactIncoming && !validTrainingColor) return { ok: true, saved: false, reason: "empty-scores" };

  const fence = (await database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).get()).val();
  if (fence?.status === "deleted") {
    return { ok: true, saved: false, reason: "deleted-record-fenced" };
  }
  const gameRef = database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`);
  let rejectedReason = null;
  const tx = await gameRef.transaction((current) => {
    rejectedReason = null;
    if (current === null) return null;
    if (!current || current.gameId !== gameId) { rejectedReason = "missing-game"; return; }
    if (current.retentionSchemaVersion === 2
      && (!current.retentionHash || computeRecordHash(current) !== current.retentionHash)) {
      rejectedReason = "retention-integrity-failed";
      return;
    }
    if (current.status === "finished" || current.status === "left") {
      const finalizedAt = Number(current.retentionLifecycleAt || current.completedAt || current.leftAt || current.updatedAt || 0);
      if (finalizedAt > 0 && now - finalizedAt > FINAL_SCORE_GRACE_MS) {
        rejectedReason = "final-score-grace-expired";
        return;
      }
    }
    const existingScores = current.scoresByPly == null ? {} : normalizeScoresByPly(current.scoresByPly);
    if (!existingScores) { rejectedReason = "invalid-score-map"; return; }
    const mergedScores = { ...existingScores };
    for (const [ply, incoming] of Object.entries(compactIncoming || {})) {
      const existing = existingScores[ply] || {};
      const existingCompletedAt = Number(existing.completedAt) || 0;
      const incomingCompletedAt = Number(incoming.completedAt) || 0;
      // Score evaluations may finish and reach RTDB out of order. Once a ply
      // has a timestamped result, an older or unversioned result cannot replace
      // it merely because its network request arrived later.
      if (existingCompletedAt > 0 && (!incomingCompletedAt || incomingCompletedAt < existingCompletedAt)) continue;
      const merged = { ...existing, ...incoming };
      // Older live score records can retain the evaluated decision under a
      // nested `decision` object. Admin notation prefers that shape, so keep
      // it synchronized with a later compact flat score update.
      if (existing.decision && typeof existing.decision === "object" && !incoming.decision) {
        merged.decision = { ...existing.decision, ...incoming };
      }
      mergedScores[ply] = merged;
    }
    const inferredColor = current.trainingColor
      || validTrainingColor
      || Object.values(compactIncoming || {}).find((row) => row?.studentColor === "white" || row?.studentColor === "black")?.studentColor
      || null;
    const next = pruneEmptyRtdbObjects({
      ...current,
      ...(Object.keys(mergedScores).length ? { scoresByPly: mergedScores } : {}),
      ...(inferredColor === "white" || inferredColor === "black" ? { trainingColor: inferredColor } : {})
    }) || current;
    if (next.retentionSchemaVersion === 2) {
      next.retentionHash = computeRecordHash(next);
      stampByteLength(next, next);
    } else if (next.retentionSchemaVersion === 1) {
      stampByteLength(next, next);
    }
    return next;
  }, undefined, false);
  if (!tx.committed || !tx.snapshot.exists()) {
    return { ok: false, saved: false, reason: rejectedReason || "not-found" };
  }
  await refreshSavedGameExpiryQueue(uid, gameId, tx.snapshot.val(), database);
  return { ok: true, saved: true, scoresByPly: tx.snapshot.val().scoresByPly || {} };
}

function callable(handler) {
  return onCall({ region: "asia-southeast1", timeoutSeconds: 30 }, async (request) => {
    if (handler === finalizePreviousPlayGameCallableHandler) {
      const uid = requireCaller(request);
      requiredId(uid, UID_RE, "student identity");
      const gameId = requiredId(request.data?.gameId, GAME_ID_RE, "game identity");
      const reason = typeof request.data?.reason === "string" ? request.data.reason.slice(0, 64) : "";
      const existingFence = await retentionFenceRef(db(), uid, gameId).get();
      if (existingFence.exists()) return finalizePreviousPlayGame({ uid, gameId, reason });
      if (!new Set(["completed", "left", "explicit-leave", "new-game-started"]).has(reason)) {
        throw new HttpsError("permission-denied", "This game lifecycle action is not authorized.");
      }
      const local = (await localGameRef(db(), uid, gameId).get()).val();
      const currentGameId = (await db().ref(`users/${uid}/playTraining/index/currentLocalGameId`).get()).val() || null;
      if (reason === "completed") {
        const saved = (await db().ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).get()).val();
        if (!(local?.meta?.status === "ended" || saved?.finished === true || saved?.status === "finished")) {
          throw new HttpsError("failed-precondition", "Only a verified finished game can be finalized as completed.");
        }
      } else if (currentGameId !== gameId
        || !request.data?.expectedCurrentGameId || request.data.expectedCurrentGameId !== gameId
        || !request.data?.gameSessionId || !request.data?.trainingSessionId
        || !request.data?.expectedGeneration) {
        throw new HttpsError("failed-precondition", "Explicit game finalization requires current owner and generation validation.");
      }
      return finalizePreviousPlayGame({
        uid,
        gameId,
        reason,
        ...(reason === "completed" ? {} : {
          expectedGameSessionId: request.data.gameSessionId,
          expectedTrainingSessionId: request.data.trainingSessionId,
          expectedGeneration: request.data.expectedGeneration,
        }),
        fallbackGame: request.data?.fallbackGame && typeof request.data.fallbackGame === "object" ? request.data.fallbackGame : null
      });
    }
    if (handler === saveFinalGameScoresCallableHandler) {
      const uid = requireCaller(request);
      requiredId(uid, UID_RE, "student identity");
      const gameId = requiredId(request.data?.gameId, GAME_ID_RE, "game identity");
      return saveFinalGameScores({
        uid,
        gameId,
        scoresByPly: request.data?.scoresByPly,
        trainingColor: request.data?.trainingColor
      });
    }
    const ids = getCallerAndIds(request);
    if (handler === claimLocalGameSessionCallableHandler) {
      return claimLocalGameSession({ ...ids, takeover: request.data?.takeover === true,
        intent: request.data?.intent, expectedPreviousGameId: request.data?.expectedPreviousGameId,
        previousGameSessionId: request.data?.previousGameSessionId,
        previousTrainingSessionId: request.data?.previousTrainingSessionId,
        expectedPreviousGeneration: request.data?.expectedPreviousGeneration,
        fallbackGame: request.data?.fallbackGame && typeof request.data.fallbackGame === "object" ? request.data.fallbackGame : null });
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
function finalizePreviousPlayGameCallableHandler() {}
function saveFinalGameScoresCallableHandler() {}

export const claimLocalGameSessionCallable = callable(claimLocalGameSessionCallableHandler);
export const heartbeatLocalGameSessionCallable = callable(heartbeatLocalGameSessionCallableHandler);
export const saveLocalGameSnapshotCallable = callable(saveLocalGameSnapshotCallableHandler);
export const discardLocalGameDraftCallable = callable(discardLocalGameDraftCallableHandler);
export const endLocalGameSessionCallable = callable(endLocalGameSessionCallableHandler);
export const finalizePreviousPlayGameCallable = callable(finalizePreviousPlayGameCallableHandler);
export const saveFinalGameScoresCallable = callable(saveFinalGameScoresCallableHandler);
