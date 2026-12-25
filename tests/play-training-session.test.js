import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAY_TRAINING_CLOCK_CONTINUITY_DESIGN,
  PLAY_TRAINING_GAME_KIND,
  PLAY_TRAINING_PHASE,
  advanceActivationOnMove,
  applyTrainingToggle,
  buildLocalGameSnapshot,
  buildRoomTrainingRecord,
  buildTurnKey,
  createInitialActivationState,
  createInitialTrainingState,
  createSearchDraft,
  discardIncompleteSearchDraft,
  getTrainingGameIdentity,
  isIncompleteSearchDraft,
  isSameTrainingGame,
  isTrainingEligibleTurn,
  planOwnershipTakeover,
  shouldWriteOwnedState,
  validateLocalGameSnapshot,
} from '../src/utils/playTrainingSession.js';
import {
  discardLocalIncompleteSearch,
  discardRoomIncompleteSearch,
  loadLocalTrainingGame,
  loadPlayTrainingMirrorScores,
  localTrainingGamePath,
  localTrainingIndexPath,
  roomTrainingPath,
  saveLocalTrainingGameSnapshot,
  saveRoomTrainingState,
  takeOverLocalTrainingGame,
} from '../src/services/playTrainingService.js';
import { toAdminStudentSummary } from '../src/utils/adminWatchIndex.js';

function createMockRtdb(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    db: {},
    ref: (_db, path) => ({ path }),
    orderByKey: () => ({ type: 'orderByKey' }),
    limitToFirst: (limit) => ({ type: 'limitToFirst', limit }),
    query: (reference, ...constraints) => ({ path: reference.path, constraints }),
    get: async ({ path }) => ({ exists: () => store.has(path), val: () => store.get(path) }),
    set: async ({ path }, value) => { store.set(path, value); },
    update: async ({ path }, value) => {
      const current = store.get(path);
      const base = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
      for (const [k, v] of Object.entries(value || {})) {
        if (k.includes('/')) {
          const parts = k.split('/');
          let cur = base;
          for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i];
            cur[p] = cur[p] && typeof cur[p] === 'object' ? { ...cur[p] } : {};
            cur = cur[p];
          }
          cur[parts[parts.length - 1]] = v;
        } else {
          base[k] = v;
        }
      }
      store.set(path, base);
    },
    runTransaction: async ({ path }, fn) => {
      const next = fn(store.get(path));
      if (next !== undefined) store.set(path, next);
      return { committed: true, snapshot: { val: () => store.get(path) } };
    },
    _store: store,
  };
}

function mockLocalCallable(rtdb) {
  return async (name, data) => {
    const path = localTrainingGamePath('u1', data.gameId);
    const current = rtdb._store.get(path);
    if (name === 'claimLocalGameSessionCallable') {
      if (current && current.sync?.gameOwnerSessionId && !data.takeover
        && (current.sync.gameOwnerSessionId !== data.gameSessionId || current.sync.trainingOwnerSessionId !== data.trainingSessionId)) {
        const error = new Error('resume requires takeover'); error.code = 'functions/failed-precondition'; throw error;
      }
      const record = {
        ...(current || { uid: 'u1', meta: { kind: 'local', gameId: data.gameId, status: 'active', createdAt: Date.now() }, gameState: { fen: 'start', moveHistory: [] }, training: {} }),
        training: { ...(current?.training || {}), session: { ...(current?.training?.session || {}), ownerSessionId: data.trainingSessionId } },
        sync: { ...(current?.sync || {}), gameOwnerSessionId: data.gameSessionId, trainingOwnerSessionId: data.trainingSessionId },
        activeSessions: { [data.gameSessionId]: { schemaVersion: 1, gameOwnerSessionId: data.gameSessionId,
          trainingOwnerSessionId: data.trainingSessionId, startedAt: Date.now(), lastActiveAt: Date.now() } },
      };
      rtdb._store.set(path, record);
      rtdb._store.set(localTrainingIndexPath('u1'), { currentLocalGameId: data.gameId, updatedAt: Date.now() });
      return { ok: true, record };
    }
    if (name === 'saveLocalGameSnapshotCallable') {
      if (!current || current.sync?.gameOwnerSessionId !== data.gameSessionId
        || current.sync?.trainingOwnerSessionId !== data.trainingSessionId) {
        const error = new Error('stale owner'); error.code = 'functions/aborted'; throw error;
      }
      const record = { ...data.snapshot, activeSessions: current.activeSessions };
      rtdb._store.set(path, record);
      rtdb._store.set(localTrainingIndexPath('u1'), { currentLocalGameId: data.gameId, updatedAt: Date.now() });
      return { ok: true, record };
    }
    if (name === 'discardLocalGameDraftCallable') {
      const record = rtdb._store.get(path);
      if (!record || record.sync?.gameOwnerSessionId !== data.gameSessionId
        || record.sync?.trainingOwnerSessionId !== data.trainingSessionId) {
        const error = new Error('stale owner'); error.code = 'functions/aborted'; throw error;
      }
      record.training.state = { ...record.training.state, draft: null, discardedDraft: { searchStatus: 'discarded' } };
      return { ok: true, discarded: true };
    }
    throw new Error(`Unexpected mock callable: ${name}`);
  };
}

async function claimMockLocalGame(rtdb, gameId, gameSessionId, trainingSessionId) {
  return mockLocalCallable(rtdb)('claimLocalGameSessionCallable', { gameId, gameSessionId, trainingSessionId });
}

test('training game identity: room uses roomId, local uses stable localTrainingGameId', () => {
  assert.deepEqual(getTrainingGameIdentity({ roomId: 'room123' }), { kind: PLAY_TRAINING_GAME_KIND.ROOM, gameId: 'room123' });
  assert.deepEqual(getTrainingGameIdentity({ localTrainingGameId: 'ltg_abc' }), { kind: PLAY_TRAINING_GAME_KIND.LOCAL, gameId: 'ltg_abc' });
  assert.equal(getTrainingGameIdentity({}), null);
  assert.equal(isSameTrainingGame({ kind: 'local', gameId: 'a' }, { kind: 'local', gameId: 'a' }), true);
  assert.equal(isSameTrainingGame({ kind: 'local', gameId: 'a' }, { kind: 'room', gameId: 'a' }), false);
});

test('training score reads use the canonical 48-hour saved-game record', async () => {
  const uid = 'student_review';
  const gameId = 'play_review';
  const calls = [];
  const api = {
    db: {}, ref: (_db, path) => ({ path }),
    get: async (reference) => {
      calls.push(reference.path);
      return { exists: () => true, val: () => ({ scoresByPly: { '4': {
        winningAccuracyCpl: 0, qualityTag: 'best', turnKey: 'turn_4', completedAt: 1234
      } } }) };
    },
  };
  const scores = await loadPlayTrainingMirrorScores({ uid, gameId }, { rtdb: api });
  assert.deepEqual(scores, { '4': { winningAccuracyCpl: 0, qualityTag: 'best', turnKey: 'turn_4', completedAt: 1234 } });
  assert.deepEqual(calls, [`liveBoards/${uid}/savedPlayGames/${gameId}`]);
});

test('activation: FEN-loaded => first student turn eligible', () => {
  const activation = createInitialActivationState({ fenLoaded: true });
  const ok = isTrainingEligibleTurn({ trainingEnabled: true, activation, fenTurnColor: 'white', studentColor: 'white' });
  assert.equal(ok.eligible, true);
  assert.equal(ok.reason, 'fen-loaded-first-student-turn');
  const opp = isTrainingEligibleTurn({ trainingEnabled: true, activation, fenTurnColor: 'black', studentColor: 'white' });
  assert.equal(opp.eligible, false);
});

test('activation: normal start after 10 student moves + opponent reply => eligible on next student turn', () => {
  let a = createInitialActivationState();
  const student = 'white';
  for (let i = 1; i <= 10; i++) {
    a = advanceActivationOnMove(a, { moverColor: 'white', studentColor: student });
  }
  assert.equal(a.studentMoveCount, 10);
  assert.equal(a.activated, false);
  assert.equal(a.pendingOpponentReplyAfterTenth, true);
  a = advanceActivationOnMove(a, { moverColor: 'black', studentColor: student }); // opponent reply
  assert.equal(a.activated, true);
  const eligible = isTrainingEligibleTurn({ trainingEnabled: true, activation: a, fenTurnColor: 'white', studentColor: student });
  assert.equal(eligible.eligible, true);
});

test('Training OFF discards incomplete Opportunity Search draft; completed results untouched', () => {
  const state = createInitialTrainingState({
    enabled: true,
    game: { kind: 'local', gameId: 'g1' },
    completedTurnKeys: ['done-1'],
  });
  state.phase = PLAY_TRAINING_PHASE.SEARCH;
  state.activeTurnKey = 'turn-1';
  state.draft = createSearchDraft({ turnKey: 'turn-1', originalFen: 'fen', studentColor: 'white', level: 1, topicIds: ['check-handling'], game: state.game });
  assert.equal(isIncompleteSearchDraft(state.draft), true);

  const { state: off, discardedDraft } = applyTrainingToggle(state, { enabled: false, at: 123 });
  assert.equal(discardedDraft, true);
  assert.equal(off.config.enabled, false);
  assert.equal(off.draft, null);
  assert.equal(off.activeTurnKey, null);
  assert.equal(off.phase, PLAY_TRAINING_PHASE.IDLE);
  assert.deepEqual(off.completedTurnKeys, ['done-1']);
  assert.equal(off.discardedDraft.searchStatus, 'discarded');
});

test('finalized draft is not discarded by OFF', () => {
  const draft = { ...createSearchDraft({ turnKey: 't', game: { kind: 'local', gameId: 'g' } }), searchStatus: 'finalized' };
  const { discarded } = discardIncompleteSearchDraft(draft, { reason: 'training-off' });
  assert.equal(discarded, false);
});

test('ownership gates: stale device cannot overwrite game-state or training-state', () => {
  const remoteGame = { sync: { gameOwnerSessionId: 'device-A', gameRevision: 5 } };
  assert.equal(shouldWriteOwnedState(remoteGame, 'device-A', 'gameRevision').ok, true);
  assert.equal(shouldWriteOwnedState(remoteGame, 'device-B', 'gameRevision').ok, false);

  const takeover = planOwnershipTakeover(remoteGame.sync, { sessionId: 'device-B', revisionField: 'gameRevision', at: 50 });
  assert.equal(takeover.gameOwnerSessionId, 'device-B');
  assert.equal(takeover.gameRevision, 6);

  const remoteTraining = { session: { ownerSessionId: 'device-A', revision: 2 } };
  assert.equal(shouldWriteOwnedState(remoteTraining, 'device-B', 'revision').ok, false);
});

test('local game snapshot contract validates required fields and preserves identity/revision', () => {
  const snapshot = buildLocalGameSnapshot({
    uid: 'u1',
    gameId: 'ltg_1',
    mode: 'ai',
    startingFen: 'startfen',
    gameState: { fen: 'fen2', sideToMove: 'b', moveHistory: [{ san: 'e4' }], orientation: 'white', aiMode: 'vs', aiHumanColor: 'white', aiLevel: 5, clock: { status: 'running' } },
    trainingState: { config: { enabled: true, level: 2 }, phase: PLAY_TRAINING_PHASE.SEARCH, draft: null, activation: createInitialActivationState({ fenLoaded: true }) },
    gameSessionId: 'gs1',
    trainingSessionId: 'ts1',
    at: 100,
  });
  const v = validateLocalGameSnapshot(snapshot);
  assert.equal(v.ok, true);
  assert.equal(snapshot.meta.gameId, 'ltg_1');
  assert.equal(snapshot.gameState.aiMode, 'vs');
  assert.equal(snapshot.training.config.level, 2);
  assert.equal(snapshot.sync.gameRevision, 1);
  assert.equal(snapshot.sync.trainingRevision, 1);
});

test('room/local path builders are additive and user/room scoped', () => {
  assert.equal(roomTrainingPath('r/1', 'u 1'), 'rooms/r%2F1/training/u%201');
  assert.equal(localTrainingGamePath('u1', 'g1'), 'users/u1/playTraining/localGames/g1');
  assert.equal(localTrainingIndexPath('u1'), 'users/u1/playTraining/index');
});

test('Admin compact student summary preserves opportunity training mirror fields', () => {
  const summary = toAdminStudentSummary('student_1', {
    playTraining: {
      session: {
        enabled: true,
        opportunityValidationEnabled: true,
        studentOpportunityDetectionEnabled: false,
        roomId: 'room_1',
        gameId: 'room_1',
        level: 3,
        originalFen: 'position-fen',
        turnKey: 'room:room_1:ply:7',
        updatedAt: 1234,
        opportunities: [{ id: 'capture', name: 'Capture' }],
        submissions: [{
          submissionId: 'submission_1',
          topicId: 'capture',
          opportunityName: 'Capture',
          from: 'e4',
          to: 'd5',
          promotion: '',
          san: 'exd5',
          attemptedSan: 'exd5',
          chessLegal: true,
          resultStatus: 'correct',
        }],
      },
    },
  });

  assert.equal(summary.playTraining.session.studentOpportunityDetectionEnabled, false);
  assert.equal(summary.playTraining.session.roomId, 'room_1');
  assert.equal(summary.playTraining.session.submissions[0].attemptedSan, 'exd5');
  assert.equal(summary.playTraining.session.submissions[0].resultStatus, 'correct');
});

test('mocked persistence: room training save respects training ownership and draft discard is explicit', async () => {
  const rtdb = createMockRtdb();
  const saved = await saveRoomTrainingState({ uid: 'u1', roomId: 'r1', trainingState: { config: { enabled: true, level: 1 } }, trainingSessionId: 'ownerA' }, { rtdb });
  assert.equal(saved.ok, true);
  const stale = await saveRoomTrainingState({ uid: 'u1', roomId: 'r1', trainingState: { config: { enabled: true, level: 2 } }, trainingSessionId: 'ownerB' }, { rtdb });
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);

  rtdb._store.set(roomTrainingPath('u1', 'noop'), undefined);
  await saveRoomTrainingState({ uid: 'u1', roomId: 'r2', trainingState: { config: { enabled: true }, phase: 'search', draft: createSearchDraft({ turnKey: 't1', game: { kind: 'room', gameId: 'r2' } }) }, trainingSessionId: 'ownerA' }, { rtdb });
  const discarded = await discardRoomIncompleteSearch({ uid: 'u1', roomId: 'r2', trainingSessionId: 'ownerA' }, { rtdb });
  assert.equal(discarded.ok, true);
  assert.equal(discarded.discarded, true);
});

test('mocked persistence: local snapshot save blocks stale game/training owners, takeover works, restore validates', async () => {
  const rtdb = createMockRtdb();
  await claimMockLocalGame(rtdb, 'g1', 'gsA', 'tsA');
  const first = await saveLocalTrainingGameSnapshot({
    uid: 'u1', gameId: 'g1', mode: 'ai', startingFen: 'start',
    gameState: { fen: 'f1', moveHistory: [], sideToMove: 'w' },
    trainingState: { config: { enabled: true, level: 1 }, draft: null },
    gameSessionId: 'gsA', trainingSessionId: 'tsA',
  }, { rtdb, callable: mockLocalCallable(rtdb) });
  assert.equal(first.ok, true);
  assert.equal(rtdb._store.get(localTrainingGamePath('u1', 'g1')).activeSessions.gsA.schemaVersion, 1,
    'ordinary game snapshots merge around the server-owned live-session marker');

  const stale = await saveLocalTrainingGameSnapshot({
    uid: 'u1', gameId: 'g1', mode: 'ai', startingFen: 'start',
    gameState: { fen: 'STALE', moveHistory: [], sideToMove: 'w' },
    trainingState: { config: { enabled: true, level: 1 } },
    gameSessionId: 'gsB', trainingSessionId: 'tsB',
  }, { rtdb });
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);

  const takeover = await takeOverLocalTrainingGame({ uid: 'u1', gameId: 'g1', gameSessionId: 'gsB', trainingSessionId: 'tsB' }, { rtdb, callable: mockLocalCallable(rtdb) });
  assert.equal(takeover.ok, true);
  const after = await saveLocalTrainingGameSnapshot({
    uid: 'u1', gameId: 'g1', mode: 'ai', startingFen: 'start',
    gameState: { fen: 'f2', moveHistory: [{ san: 'e4' }], sideToMove: 'b' },
    trainingState: { config: { enabled: true, level: 1 } },
    gameSessionId: 'gsB', trainingSessionId: 'tsB',
  }, { rtdb, callable: mockLocalCallable(rtdb) });
  assert.equal(after.ok, true);

  const compactPath = localTrainingGamePath('u1', 'g1');
  const compact = rtdb._store.get(compactPath);
  compact.gameState.moveHistory = [];
  compact.meta.reviewGamePath = 'liveBoards/u1/savedPlayGames/g1';
  rtdb._store.set(compactPath, compact);
  rtdb._store.set('liveBoards/u1/savedPlayGames/g1', {
    gameId: 'g1', status: 'active', finished: false, fen: 'f2',
    moveHistory: [{ san: 'e4' }],
  });

  const loaded = await loadLocalTrainingGame({ uid: 'u1' }, { rtdb });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.gameId, 'g1');
  assert.equal(loaded.snapshot.gameState.fen, 'f2');
  assert.equal(loaded.snapshot.gameState.moveHistory.length, 1,
    'resume rehydrates the one canonical move list from the Teacher-review record');
  assert.equal(rtdb._store.get(localTrainingIndexPath('u1')).currentLocalGameId, 'g1');
});

test('local snapshot writer rejects an oversized record before an unbounded record can be persisted', async () => {
  const rtdb = createMockRtdb();
  const result = await saveLocalTrainingGameSnapshot({
    uid: 'u_large', gameId: 'local_large', mode: 'local', startingFen: 'start',
    gameState: { fen: 'f1', moveHistory: [] },
    trainingState: { completedTurns: { large: { turnKey: 'large', payload: 'x'.repeat(520 * 1024) } } },
    gameSessionId: 'gsLarge', trainingSessionId: 'tsLarge',
  }, { rtdb });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'snapshot-too-large');
  assert.equal(rtdb._store.has(localTrainingGamePath('u_large', 'local_large')), false);
  assert.equal(rtdb._store.has(localTrainingIndexPath('u_large')), false);
});

test('local incomplete search discard removes draft without touching completed/snapshot game state', async () => {
  const rtdb = createMockRtdb();
  await claimMockLocalGame(rtdb, 'g1', 'gsA', 'tsA');
  await saveLocalTrainingGameSnapshot({
    uid: 'u1', gameId: 'g1', mode: 'local', startingFen: 'start',
    gameState: { fen: 'f1', moveHistory: [], sideToMove: 'w' },
    trainingState: {
      config: { enabled: true, level: 1 },
      phase: 'search',
      draft: createSearchDraft({ turnKey: 't1', game: { kind: 'local', gameId: 'g1' } }),
      completedTurns: { done: { turnKey: 'done' } },
    },
    gameSessionId: 'gsA', trainingSessionId: 'tsA',
  }, { rtdb, callable: mockLocalCallable(rtdb) });
  const discarded = await discardLocalIncompleteSearch({ uid: 'u1', gameId: 'g1', trainingSessionId: 'tsA' }, { rtdb, callable: mockLocalCallable(rtdb) });
  assert.equal(discarded.ok, true);
  assert.equal(discarded.discarded, true);
  const snap = rtdb._store.get(localTrainingGamePath('u1', 'g1'));
  assert.equal(snap.training.state.draft, null);
  assert.deepEqual(snap.training.completedTurns, { done: { turnKey: 'done' } });
  assert.equal(snap.gameState.fen, 'f1');
});

test('clock continuity gap is explicitly documented for Phase 6 integration', () => {
  assert.match(PLAY_TRAINING_CLOCK_CONTINUITY_DESIGN.currentGap, /!currentRoom/);
  assert.equal(PLAY_TRAINING_CLOCK_CONTINUITY_DESIGN.integrationPhase, 6);
  assert.match(PLAY_TRAINING_CLOCK_CONTINUITY_DESIGN.requirement, /Clock continues/);
});

test('turn key uses game identity, never fen alone', () => {
  const key = buildTurnKey({ game: { kind: 'room', gameId: 'r1' }, ply: 11, originalFen: 'fen' });
  assert.match(key, /^room:r1:ply:11:/);
  const local = buildTurnKey({ game: { kind: 'local', gameId: 'g1' }, ply: 3, originalFen: 'fen' });
  assert.match(local, /^local:g1:ply:3:/);
});
