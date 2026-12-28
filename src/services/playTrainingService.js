/**
 * Opportunity Training — Firebase persistence/service layer (Phase 4).
 *
 * Additive RTDB service for per-user training data in room and local/AI games.
 * Does NOT modify existing room/clock/game services or production Play UI.
 *
 * Paths (additive):
 * - rooms/{roomId}/training/{uid}
 * - users/{uid}/playTraining/localGames/{localTrainingGameId}
 * - users/{uid}/playTraining/index/currentLocalGameId (convenience pointer only)
 *
 * Ownership/revision gates are enforced client-side (RTDB rules permissive).
 * Tests inject `rtdb`/`clock` deps to avoid real Firebase.
 */

import {
  buildLocalGameSnapshot,
  buildRoomTrainingRecord,
  canWriteOwnedState,
  createGameSessionId,
  createLocalTrainingGameId,
  createTrainingOwnerSessionId,
  discardIncompleteSearchDraft,
  isIncompleteSearchDraft,
  validateLocalGameSnapshot,
} from '../utils/playTrainingSession.js';
import { reconstructCompactMoves } from '../domain/moveHistory.js';
import { toAdminStudentSummary } from '../utils/adminWatchIndex.js';

let firebaseDbApiPromise = null;

async function getFirebaseDbApi() {
  if (!firebaseDbApiPromise) {
    firebaseDbApiPromise = Promise.all([
      import('./firebase.js'),
      import('firebase/database'),
      import('firebase/functions'),
    ]).then(([fb, rtdb, functions]) => ({ db: fb.db, callableFunctions: fb.callableFunctions,
      httpsCallable: functions.httpsCallable, ...rtdb }));
  }
  return firebaseDbApiPromise;
}

export function roomTrainingPath(roomId, uid) {
  return `rooms/${encodeURIComponent(String(roomId))}/training/${encodeURIComponent(String(uid))}`;
}

export function localTrainingGamePath(uid, gameId) {
  return `users/${encodeURIComponent(String(uid))}/playTraining/localGames/${encodeURIComponent(String(gameId))}`;
}

export function localTrainingIndexPath(uid) {
  return `users/${encodeURIComponent(String(uid))}/playTraining/index`;
}

export function savedPlayGamePath(uid, gameId) {
  return `liveBoards/${encodeURIComponent(String(uid))}/savedPlayGames/${encodeURIComponent(String(gameId))}`;
}

function now() {
  return Date.now();
}

export async function getNode(path, deps = {}) {
  const api = deps.rtdb || await getFirebaseDbApi();
  const snap = await api.get(api.ref(api.db, path));
  return snap?.exists?.() ? snap.val() : null;
}

const playTrainingMirrorPath = (uid) => `liveBoards/${encodeURIComponent(String(uid))}/playTraining`;

export async function loadPlayTrainingMirrorScores({ uid, gameId }, deps = {}) {
  if (!uid || !gameId) return {};
  const savedGame = await getNode(savedPlayGamePath(uid, gameId), deps);
  if (savedGame?.scoresByPly && typeof savedGame.scoresByPly === 'object') return savedGame.scoresByPly;
  return {};
}

function toFirebaseSafeValue(value) {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : toFirebaseSafeValue(entry));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .map(([key, entry]) => [key, toFirebaseSafeValue(entry)]));
}

export const LOCAL_GAME_INACTIVITY_MS = 48 * 60 * 60 * 1000;

export async function finalizePreviousPlayGameCall({ gameId, reason = 'new-game', fallbackGame = null,
  expectedCurrentGameId, gameSessionId, trainingSessionId, expectedGeneration }, deps = {}) {
  if (!gameId) return { ok: false, action: 'missing-game-id' };
  return callLocalGameFunction('finalizePreviousPlayGameCallable', { gameId, reason,
    ...(expectedCurrentGameId ? { expectedCurrentGameId } : {}),
    ...(gameSessionId ? { gameSessionId } : {}),
    ...(trainingSessionId ? { trainingSessionId } : {}),
    ...(expectedGeneration ? { expectedGeneration } : {}),
    ...(fallbackGame ? { fallbackGame } : {}) }, deps);
}

export async function saveFinalGameScoresCall({ gameId, scoresByPly, trainingColor }, deps = {}) {
  if (!gameId || (!scoresByPly && trainingColor !== 'white' && trainingColor !== 'black')
    || (scoresByPly && typeof scoresByPly !== 'object')) {
    return { ok: false, saved: false, reason: 'invalid-args' };
  }
  return callLocalGameFunction('saveFinalGameScoresCallable', {
    gameId,
    ...(scoresByPly ? { scoresByPly } : {}),
    ...(trainingColor === 'white' || trainingColor === 'black' ? { trainingColor } : {}),
  }, deps);
}

export async function recordTacticsReviewCall(payload, deps = {}) {
  if (!payload?.attemptId || !payload?.puzzleId || !payload?.startingFen) {
    return { ok: false, saved: false, reason: 'invalid-tactics-review' };
  }
  return callLocalGameFunction('recordTacticsReviewCallable', payload, deps);
}

async function callLocalGameFunction(name, data, deps = {}) {
  if (typeof deps.callable === 'function') return deps.callable(name, data);
  const api = deps.rtdb || await getFirebaseDbApi();
  const result = await api.httpsCallable(api.callableFunctions, name)(data);
  return result?.data;
}

export async function claimLocalTrainingGameSession(payload, deps = {}) {
  if (!payload?.gameId || !payload?.gameSessionId || !payload?.trainingSessionId
    || !['resume', 'takeover', 'new-game'].includes(payload.intent || 'resume')) {
    throw new Error('claimLocalTrainingGameSession requires a game identity, owner sessions, and explicit intent');
  }
  return callLocalGameFunction('claimLocalGameSessionCallable', payload, deps);
}

export async function writePlayTrainingMirror({ uid, session }, deps = {}) {
  if (!uid || !session) return;
  const updatedAt = Number(session.updatedAt) || now();
  const summary = toAdminStudentSummary(uid, { playTraining: { session } });
  const patch = {
    [`${playTrainingMirrorPath(uid)}/session`]: toFirebaseSafeValue(session),
    [`adminWatchIndex/students/${uid}/playTraining`]: toFirebaseSafeValue(summary.playTraining),
    [`adminWatchIndex/students/${uid}/updatedAt`]: updatedAt,
  };
  const api = deps.rtdb || await getFirebaseDbApi();
  await api.update(api.ref(api.db), patch);

  // Keep the live session mirror independent; canonical saved-game updates go
  // through the server transaction so score data and integrity metadata commit together.
  if (session.gameId && session.scoresByPly) {
    return saveFinalGameScoresCall({
      gameId: session.gameId,
      scoresByPly: toFirebaseSafeValue(session.scoresByPly),
      trainingColor: session.trainingColor,
    }, deps);
  }
}

export async function writeAdminSearchAccuracyMirror({ uid, score }, deps = {}) {
  if (!uid || !score) return;
  await setNode(`${playTrainingMirrorPath(uid)}/adminScore`, toFirebaseSafeValue(score), deps);
  return setNode(`adminWatchIndex/students/${uid}/playTraining/adminScore`, toFirebaseSafeValue(score), deps);
}

export async function listenAdminSearchAccuracyMirror({ uid, callback }, deps = {}) {
  if (!uid || typeof callback !== 'function') return () => {};
  const api = deps.rtdb || await getFirebaseDbApi();
  return api.onValue(api.ref(api.db, `${playTrainingMirrorPath(uid)}/adminScore`), (snap) => {
    callback(snap?.exists?.() ? snap.val() : null);
  });
}

export async function requestPlayTrainingSubmissionRemoval({ uid, gameId, turnKey, submissionId }, deps = {}) {
  if (!uid || !gameId || !turnKey || !submissionId) throw new Error('A student, game, turn, and submission are required.');
  const api = deps.rtdb || await getFirebaseDbApi();
  const requestsRef = api.ref(api.db, `${playTrainingMirrorPath(uid)}/removeRequests`);
  const requestRef = api.push(requestsRef);
  await api.set(requestRef, { gameId, turnKey, submissionId, requestedAt: now() });
  return requestRef.key;
}

export async function listenPlayTrainingSubmissionRemovals({ uid, callback }, deps = {}) {
  if (!uid || typeof callback !== 'function') return () => {};
  const api = deps.rtdb || await getFirebaseDbApi();
  return api.onValue(api.ref(api.db, `${playTrainingMirrorPath(uid)}/removeRequests`), (snap) => {
    callback(snap?.exists?.() ? snap.val() || {} : {});
  }, (error) => callback({}, error));
}

export async function acknowledgePlayTrainingSubmissionRemoval({ uid, requestId }, deps = {}) {
  if (!uid || !requestId) return;
  const api = deps.rtdb || await getFirebaseDbApi();
  await api.remove(api.ref(api.db, `${playTrainingMirrorPath(uid)}/removeRequests/${encodeURIComponent(String(requestId))}`));
}

export async function setNode(path, value, deps = {}) {
  const api = deps.rtdb || await getFirebaseDbApi();
  await api.set(api.ref(api.db, path), value);
  return value;
}

export async function updateNode(path, value, deps = {}) {
  const api = deps.rtdb || await getFirebaseDbApi();
  await api.update(api.ref(api.db, path), value);
  return value;
}

export async function runNodeTransaction(path, updateFn, deps = {}) {
  const api = deps.rtdb || await getFirebaseDbApi();
  return api.runTransaction(api.ref(api.db, path), updateFn, { applyLocally: false });
}

export function shouldWriteTrainingState(remote, trainingSessionId) {
  if (!remote) return { ok: true, reason: 'no-remote' };
  const ownerSessionId = remote?.session?.ownerSessionId || remote?.sync?.trainingOwnerSessionId || null;
  if (!ownerSessionId) return { ok: true, reason: 'no-remote-owner' };
  if (ownerSessionId === trainingSessionId) return { ok: true, reason: 'same-owner' };
  return { ok: false, reason: 'owner-mismatch', ownerSessionId };
}

export function shouldWriteGameState(remote, gameSessionId) {
  if (!remote) return { ok: true, reason: 'no-remote' };
  const ownerSessionId = remote?.sync?.gameOwnerSessionId || null;
  if (!ownerSessionId) return { ok: true, reason: 'no-remote-owner' };
  if (ownerSessionId === gameSessionId) return { ok: true, reason: 'same-owner' };
  return { ok: false, reason: 'owner-mismatch', ownerSessionId };
}

export async function saveRoomTrainingState({ uid, roomId, trainingState, trainingSessionId, at = now() }, deps = {}) {
  if (!uid || !roomId) throw new Error('saveRoomTrainingState requires uid and roomId');
  const path = roomTrainingPath(roomId, uid);
  const previous = await getNode(path, deps);
  const gate = shouldWriteTrainingState(previous, trainingSessionId);
  if (!gate.ok) return { ok: false, stale: true, reason: gate.reason, ownerSessionId: gate.ownerSessionId, previous };
  const record = buildRoomTrainingRecord({ uid, roomId, trainingState, trainingSessionId, previous, at });
  await setNode(path, record, deps);
  return { ok: true, stale: false, path, record };
}

export async function saveRoomTrainingCompletedTurn({ uid, roomId, turnKey, completedTurn, trainingSessionId, at = now() }, deps = {}) {
  if (!uid || !roomId || !turnKey) throw new Error('saveRoomTrainingCompletedTurn requires uid, roomId, turnKey');
  const rootPath = roomTrainingPath(roomId, uid);
  const previous = await getNode(rootPath, deps);
  const gate = shouldWriteTrainingState(previous, trainingSessionId);
  if (!gate.ok) return { ok: false, stale: true, reason: gate.reason, ownerSessionId: gate.ownerSessionId };
  const safeKey = encodeURIComponent(String(turnKey));
  await updateNode(rootPath, {
    [`completedTurns/${safeKey}`]: { ...completedTurn, turnKey, savedAt: at },
    'state/activeTurnKey': null,
    'state/draft': null,
    'state/phase': 'complete',
    'state/updatedAt': at,
    'session/ownerSessionId': trainingSessionId,
    'session/ownerUpdatedAt': at,
    'sync/trainingOwnerSessionId': trainingSessionId,
    'sync/trainingOwnerUpdatedAt': at,
    'sync/updatedAt': at,
  }, deps);
  return { ok: true, stale: false, turnKey };
}

export async function saveRoomTrainingDecisionScore({ uid, roomId, turnKey, decision, summary = null, trainingSessionId, at = now() }, deps = {}) {
  if (!uid || !roomId || !turnKey || !decision) throw new Error('saveRoomTrainingDecisionScore requires a student, room, turn, and decision score');
  const rootPath = roomTrainingPath(roomId, uid);
  const previous = await getNode(rootPath, deps);
  const gate = shouldWriteTrainingState(previous, trainingSessionId);
  if (!gate.ok) return { ok: false, stale: true, reason: gate.reason, ownerSessionId: gate.ownerSessionId };
  const safeKey = encodeURIComponent(String(turnKey));
  if (!previous?.completedTurns?.[safeKey]) return { ok: false, stale: false, reason: 'completed-turn-not-found' };
  await updateNode(rootPath, {
    [`completedTurns/${safeKey}/decision`]: decision,
    ...(summary ? { summary } : {}),
    'session/ownerSessionId': trainingSessionId,
    'session/ownerUpdatedAt': at,
    'sync/trainingOwnerSessionId': trainingSessionId,
    'sync/trainingOwnerUpdatedAt': at,
    'sync/updatedAt': at,
  }, deps);
  return { ok: true, stale: false, turnKey };
}

export async function discardRoomIncompleteSearch({ uid, roomId, trainingSessionId, reason = 'training-off', at = now() }, deps = {}) {
  if (!uid || !roomId) throw new Error('discardRoomIncompleteSearch requires uid and roomId');
  const path = roomTrainingPath(roomId, uid);
  const previous = await getNode(path, deps);
  const gate = shouldWriteTrainingState(previous, trainingSessionId);
  if (!gate.ok) return { ok: false, stale: true, reason: gate.reason };
  const draft = previous?.state?.draft;
  if (!isIncompleteSearchDraft(draft)) return { ok: true, discarded: false, reason: 'no-incomplete-draft' };
  const { draft: discarded } = discardIncompleteSearchDraft(draft, { at, reason });
  await updateNode(path, {
    'state/draft': null,
    'state/discardedDraft': discarded,
    'state/activeTurnKey': null,
    'state/phase': 'idle',
    'state/updatedAt': at,
    'sync/updatedAt': at,
  }, deps);
  return { ok: true, discarded: true, reason };
}

export async function saveLocalTrainingGameSnapshot({
  uid,
  gameId,
  mode,
  startingFen,
  gameState,
  trainingState,
  gameSessionId,
  trainingSessionId,
  at = now(),
}, deps = {}) {
  if (!uid || !gameId) throw new Error('saveLocalTrainingGameSnapshot requires uid and gameId');
  const path = localTrainingGamePath(uid, gameId);
  const previous = await getNode(path, deps);
  const gameGate = shouldWriteGameState(previous, gameSessionId);
  const trainingGate = shouldWriteTrainingState(previous?.training || previous, trainingSessionId);
  if (!gameGate.ok || !trainingGate.ok) {
    return {
      ok: false,
      stale: true,
      reason: !gameGate.ok ? `game:${gameGate.reason}` : `training:${trainingGate.reason}`,
      previous,
    };
  }
  const snapshot = buildLocalGameSnapshot({
    uid, gameId, mode, startingFen, gameState, trainingState, gameSessionId, trainingSessionId, previous, at,
  });
  const retentionSnapshot = { ...snapshot, meta: { ...snapshot.meta, retentionSchemaVersion: 1, retentionBytes: 0 } };
  const preliminaryBytes = new TextEncoder().encode(JSON.stringify(retentionSnapshot)).length;
  retentionSnapshot.meta.retentionBytes = preliminaryBytes;
  const retentionBytes = new TextEncoder().encode(JSON.stringify(retentionSnapshot)).length;
  if (retentionBytes > 512 * 1024) {
    return { ok: false, stale: false, reason: 'snapshot-too-large' };
  }
  if (retentionBytes <= 512 * 1024) {
    snapshot.meta.retentionSchemaVersion = 1;
    snapshot.meta.retentionBytes = retentionBytes;
  }
  const validation = validateLocalGameSnapshot({ ...snapshot, uid });
  if (!validation.ok) return { ok: false, stale: false, reason: 'invalid-snapshot', errors: validation.errors };
  // Merge the canonical snapshot so active session markers registered beneath
  // this game survive ordinary game and training persistence.
  let result;
  try {
    result = await callLocalGameFunction('saveLocalGameSnapshotCallable', {
      gameId, gameSessionId, trainingSessionId, snapshot,
    }, deps);
  } catch (error) {
    if (error?.code === 'functions/aborted' || error?.code === 'functions/failed-precondition') {
      return { ok: false, stale: true, reason: 'server-owner-mismatch', ownerSessionId: null };
    }
    throw error;
  }
  return { ok: true, stale: false, path, snapshot: result?.record || snapshot };
}

function localGameActivityAt(snapshot) {
  const times = [snapshot?.meta?.lastActivityAt, snapshot?.meta?.updatedAt, snapshot?.sync?.updatedAt,
    snapshot?.sync?.gameOwnerUpdatedAt, snapshot?.sync?.trainingOwnerUpdatedAt,
    snapshot?.training?.state?.updatedAt, snapshot?.training?.session?.ownerUpdatedAt]
    .map(Number).filter((value) => Number.isSafeInteger(value) && value > 0);
  return times.length ? Math.max(...times) : null;
}

export async function startLocalTrainingGameActivitySession({ uid, gameId, gameSessionId, trainingSessionId,
  intent = 'resume', expectedPreviousGameId, previousGameSessionId, previousTrainingSessionId,
  expectedPreviousGeneration, fallbackGame, at = now() }, deps = {}) {
  if (!uid || !gameId) throw new Error('startLocalTrainingGameActivitySession requires uid and gameId');
  const ownerGameSessionId = gameSessionId || createGameSessionId();
  const ownerTrainingSessionId = trainingSessionId || createTrainingOwnerSessionId();
  const api = deps.rtdb || await getFirebaseDbApi();
  const markerRef = api.ref(api.db, `${localTrainingGamePath(uid, gameId)}/activeSessions/${encodeURIComponent(ownerGameSessionId)}`);
  const connectedRef = api.ref(api.db, '.info/connected');
  let stopped = false;
  let claimInFlight = null;
  let latestClaim = null;
  let initialSettled = false;
  let resolveInitial;
  let rejectInitial;
  const initialClaim = new Promise((resolve, reject) => { resolveInitial = resolve; rejectInitial = reject; });
  const claimOnConnection = async () => {
    if (stopped || claimInFlight) return claimInFlight;
    claimInFlight = (async () => {
      // The RTDB rule permits a browser to register disconnect removal only
      // for the session that currently owns the game. A refreshed tab has a
      // new session ID, so registering before the callable claims ownership
      // fails with PERMISSION_DENIED and prevents the server claim from ever
      // running. Claim first, then register cleanup for the newly owned marker.
      const claim = await claimLocalTrainingGameSession({
        gameId, gameSessionId: ownerGameSessionId, trainingSessionId: ownerTrainingSessionId,
        intent: initialSettled ? 'resume' : intent,
        ...(!initialSettled && intent === 'new-game' ? { expectedPreviousGameId: expectedPreviousGameId ?? null,
          ...(previousGameSessionId ? { previousGameSessionId } : {}),
          ...(previousTrainingSessionId ? { previousTrainingSessionId } : {}),
          ...(expectedPreviousGeneration ? { expectedPreviousGeneration } : {}),
          ...(fallbackGame ? { fallbackGame } : {}) } : {}),
      }, deps);
      latestClaim = claim;
      if (!stopped) {
        try {
          await api.onDisconnect(markerRef).remove();
        } catch (error) {
          // The server claim is authoritative. A disconnect during this small
          // registration window is recovered on the next connected event;
          // never turn a successful ownership transfer into a false failure.
          if (import.meta.env?.DEV) console.warn('[play training] Could not register local game disconnect cleanup.', {
            gameId, code: error?.code || null
          });
        }
      }
      if (!initialSettled) {
        initialSettled = true;
        resolveInitial(claim);
      }
      return claim;
    })().catch((error) => {
      if (!initialSettled) {
        initialSettled = true;
        if (import.meta.env?.DEV) console.error('[play training] Initial local game claim failed.', {
          gameId, intent, code: error?.code || null, message: error?.message || String(error)
        });
        rejectInitial(error);
      } else if (import.meta.env?.DEV) {
        console.warn('[play training] Could not refresh the local game connection marker.', {
          gameId, code: error?.code || null, message: error?.message || String(error)
        });
      }
      return null;
    }).finally(() => { claimInFlight = null; });
    return claimInFlight;
  };
  const unsubscribe = api.onValue(connectedRef, (snapshot) => {
    if (snapshot?.val?.() === true) {
      void claimOnConnection();
    }
  });
  let claim;
  try {
    claim = await initialClaim;
  } catch (error) {
    stopped = true;
    unsubscribe?.();
    throw error;
  }
  return {
    ok: true,
    sessionId: ownerGameSessionId,
    record: claim?.record || latestClaim?.record,
    stop: async ({ release = true } = {}) => {
      if (stopped) return;
      stopped = true;
      unsubscribe?.();
      if (release) {
        await callLocalGameFunction('endLocalGameSessionCallable', {
          gameId, gameSessionId: ownerGameSessionId, trainingSessionId: ownerTrainingSessionId,
        }, deps).catch(() => {});
      }
    },
  };
}

export async function takeOverLocalTrainingGame({ uid, gameId, gameSessionId, trainingSessionId, at = now() }, deps = {}) {
  if (!uid || !gameId) throw new Error('takeOverLocalTrainingGame requires uid and gameId');
  const result = await claimLocalTrainingGameSession({
    gameId, gameSessionId, trainingSessionId, takeover: true, intent: 'takeover',
  }, deps);
  return { ok: true, snapshot: result?.record || null };
}

export async function loadLocalTrainingGame({ uid, gameId }, deps = {}) {
  if (!uid) return { ok: false, reason: 'missing-uid' };
  let resolvedGameId = gameId;
  if (!resolvedGameId) {
    const index = await getNode(localTrainingIndexPath(uid), deps);
    resolvedGameId = index?.currentLocalGameId || null;
  }
  if (!resolvedGameId) return { ok: false, reason: 'no-current-local-game' };
  const snapshot = await getNode(localTrainingGamePath(uid, resolvedGameId), deps);
  if (!snapshot) return { ok: false, reason: 'not-found', gameId: resolvedGameId };
  // Firebase RTDB strips empty arrays; normalize moveHistory before validation so
  // fresh 0-ply active games restore and recover cleanly across devices.
  if (snapshot.gameState && !Array.isArray(snapshot.gameState.moveHistory)) {
    snapshot.gameState = { ...snapshot.gameState, moveHistory: [] };
  }
  // Completed move history lives in savedPlayGames for compact offline Teacher
  // review. Rehydrate it only for local resume/review; do not persist another
  // full copy inside localGames.
  if (!Array.isArray(snapshot.gameState?.moveHistory) || snapshot.gameState.moveHistory.length === 0) {
    const reviewGame = await getNode(savedPlayGamePath(uid, resolvedGameId), deps);
    if (['active', 'left', 'finished'].includes(reviewGame?.status)
      && (reviewGame.status === 'finished') === (reviewGame.finished === true)
      && reviewGame.fen === snapshot.gameState?.fen) {
      if (Array.isArray(reviewGame.moveHistory) && reviewGame.moveHistory.length > 0) {
        snapshot.gameState = { ...snapshot.gameState, moveHistory: reviewGame.moveHistory };
      } else if (reviewGame.moves !== undefined) {
        const reconstructed = reconstructCompactMoves(reviewGame.moves, reviewGame.startingFen);
        if (reconstructed.length > 0) {
          snapshot.gameState = { ...snapshot.gameState, moveHistory: reconstructed };
        }
      }
    }
  }
  const activityAt = localGameActivityAt(snapshot);
  const api = deps.rtdb || await getFirebaseDbApi();
  const activeSessions = await api.get(api.query(api.ref(api.db, `${localTrainingGamePath(uid, resolvedGameId)}/activeSessions`),
    api.orderByKey(), api.limitToFirst(1)));
  if (snapshot.meta?.status === 'active' && activityAt && Date.now() - activityAt >= LOCAL_GAME_INACTIVITY_MS
    && !activeSessions?.exists?.()) {
    return { ok: false, reason: 'abandoned', gameId: resolvedGameId, lastActivityAt: activityAt };
  }
  if (snapshot.meta?.status === 'abandoned') return { ok: false, reason: 'abandoned', gameId: resolvedGameId };
  const validation = validateLocalGameSnapshot({ ...snapshot, uid });
  return { ok: validation.ok, gameId: resolvedGameId, snapshot, validation };
}

export async function discardLocalIncompleteSearch({ uid, gameId, trainingSessionId, reason = 'training-off', at = now() }, deps = {}) {
  if (!uid || !gameId) throw new Error('discardLocalIncompleteSearch requires uid and gameId');
  const path = localTrainingGamePath(uid, gameId);
  const previous = await getNode(path, deps);
  const gate = shouldWriteTrainingState(previous?.training || previous, trainingSessionId);
  if (!gate.ok) return { ok: false, stale: true, reason: gate.reason };
  const draft = previous?.training?.state?.draft;
  if (!isIncompleteSearchDraft(draft)) return { ok: true, discarded: false, reason: 'no-incomplete-draft' };
  const { draft: discarded } = discardIncompleteSearchDraft(draft, { at, reason });
  const result = await callLocalGameFunction('discardLocalGameDraftCallable', {
    gameId, gameSessionId: previous?.sync?.gameOwnerSessionId, trainingSessionId, reason, at,
  }, deps);
  return { ok: true, discarded: !!result?.discarded, reason, draft: discarded };
}

export const playTrainingService = {
  roomTrainingPath,
  localTrainingGamePath,
  localTrainingIndexPath,
  createLocalTrainingGameId,
  createGameSessionId,
  createTrainingOwnerSessionId,
  getNode,
  loadPlayTrainingMirrorScores,
  setNode,
  updateNode,
  runNodeTransaction,
  saveRoomTrainingState,
  saveRoomTrainingCompletedTurn,
  discardRoomIncompleteSearch,
  saveLocalTrainingGameSnapshot,
  takeOverLocalTrainingGame,
  loadLocalTrainingGame,
  discardLocalIncompleteSearch,
  startLocalTrainingGameActivitySession,
  finalizePreviousPlayGameCall,
  saveFinalGameScoresCall,
  recordTacticsReviewCall,
  shouldWriteGameState,
  shouldWriteTrainingState,
};

export default playTrainingService;
