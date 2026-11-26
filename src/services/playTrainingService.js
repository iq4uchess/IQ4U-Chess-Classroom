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

let firebaseDbApiPromise = null;

async function getFirebaseDbApi() {
  if (!firebaseDbApiPromise) {
    firebaseDbApiPromise = Promise.all([
      import('./firebase.js'),
      import('firebase/database'),
    ]).then(([fb, rtdb]) => ({ db: fb.db, ...rtdb }));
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

function now() {
  return Date.now();
}

export async function getNode(path, deps = {}) {
  const api = deps.rtdb || await getFirebaseDbApi();
  const snap = await api.get(api.ref(api.db, path));
  return snap?.exists?.() ? snap.val() : null;
}

const playTrainingMirrorPath = (uid) => `liveBoards/${encodeURIComponent(String(uid))}/playTraining`;

function toFirebaseSafeValue(value) {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : toFirebaseSafeValue(entry));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .map(([key, entry]) => [key, toFirebaseSafeValue(entry)]));
}

export async function writePlayTrainingMirror({ uid, session }, deps = {}) {
  if (!uid || !session) return;
  return setNode(`${playTrainingMirrorPath(uid)}/session`, toFirebaseSafeValue(session), deps);
}

export async function writeAdminSearchAccuracyMirror({ uid, score }, deps = {}) {
  if (!uid || !score) return;
  return setNode(`${playTrainingMirrorPath(uid)}/adminScore`, toFirebaseSafeValue(score), deps);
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
  const validation = validateLocalGameSnapshot({ ...snapshot, uid });
  if (!validation.ok) return { ok: false, stale: false, reason: 'invalid-snapshot', errors: validation.errors };
  await setNode(path, snapshot, deps);
  await updateNode(localTrainingIndexPath(uid), { currentLocalGameId: gameId, updatedAt: at }, deps);
  return { ok: true, stale: false, path, snapshot };
}

export async function takeOverLocalTrainingGame({ uid, gameId, gameSessionId, trainingSessionId, at = now() }, deps = {}) {
  if (!uid || !gameId) throw new Error('takeOverLocalTrainingGame requires uid and gameId');
  const path = localTrainingGamePath(uid, gameId);
  const previous = await getNode(path, deps);
  if (!previous) return { ok: false, reason: 'not-found' };
  const next = {
    ...previous,
    training: {
      ...(previous.training || {}),
      session: {
        ...((previous.training || {}).session || {}),
        ownerSessionId: trainingSessionId,
        ownerUpdatedAt: at,
        revision: (Number(previous?.training?.session?.revision || previous?.sync?.trainingRevision || 0) || 0) + 1,
      },
    },
    sync: {
      ...(previous.sync || {}),
      gameOwnerSessionId: gameSessionId,
      gameOwnerUpdatedAt: at,
      trainingOwnerSessionId: trainingSessionId,
      trainingOwnerUpdatedAt: at,
      gameRevision: (Number(previous?.sync?.gameRevision || 0) || 0) + 1,
      trainingRevision: (Number(previous?.sync?.trainingRevision || 0) || 0) + 1,
      updatedAt: at,
    },
  };
  await setNode(path, next, deps);
  await updateNode(localTrainingIndexPath(uid), { currentLocalGameId: gameId, updatedAt: at }, deps);
  return { ok: true, snapshot: next };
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
  await updateNode(path, {
    'training/state/draft': null,
    'training/state/discardedDraft': discarded,
    'training/state/activeTurnKey': null,
    'training/state/phase': 'idle',
    'training/state/updatedAt': at,
    'sync/trainingRevision': (Number(previous?.sync?.trainingRevision || 0) || 0) + 1,
    'sync/updatedAt': at,
  }, deps);
  return { ok: true, discarded: true, reason };
}

export const playTrainingService = {
  roomTrainingPath,
  localTrainingGamePath,
  localTrainingIndexPath,
  createLocalTrainingGameId,
  createGameSessionId,
  createTrainingOwnerSessionId,
  getNode,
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
  shouldWriteGameState,
  shouldWriteTrainingState,
};

export default playTrainingService;
