/**
 * Opportunity Training — session/state/activation utilities (Phase 4).
 *
 * Pure/additive helpers for per-user training state, activation, turn/draft
 * lifecycle, and cross-device continuation contracts. No React, no Firebase
 * writes, no engine, no Stockfish.
 *
 * Confirmed constraints preserved:
 * - Canonical game identity: room => {kind:'room', gameId:roomId}; local/AI/FEN
 *   => {kind:'local', gameId:stable localTrainingGameId}. fenKey is never game identity.
 * - Activation: FEN-loaded => first turn belonging to student. Normal start =>
 *   after student's 10th individual move and opponent reply, on student's 11th turn.
 * - Training OFF during incomplete Opportunity Search discards draft, saves no
 *   completed turn, does not affect scores/game/clock/history/completed results.
 * - Training re-enabled later starts a fresh search from current board position.
 * - Clock must continue through training phases (Phase 4 designs continuity;
 *   integration in later phases). Do not pause clock.
 * - Local/AI full cross-device continuation requires Firebase snapshot + stale-
 *   device protection for both game-state and training-state writes.
 */

export const PLAY_TRAINING_PHASE = Object.freeze({
  IDLE: 'idle',
  SEARCH: 'search',
  SEARCH_RESULTS: 'search-results',
  DECISION: 'decision',
  EVALUATING: 'evaluating',
  COMPLETE: 'complete',
  DISQUALIFIED: 'disqualified',
});

export const PLAY_TRAINING_GAME_KIND = Object.freeze({
  ROOM: 'room',
  LOCAL: 'local',
});

export const PLAY_TRAINING_SEARCH_STATUS = Object.freeze({
  NOT_STARTED: 'not-started',
  IN_PROGRESS: 'in-progress',
  FINALIZED: 'finalized',
  DISCARDED: 'discarded',
});

const DEFAULT_STUDENT_MOVE_TARGET = 10;

export function createTrainingSessionId(prefix = 'ts') {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createLocalTrainingGameId() {
  return createTrainingSessionId('ltg');
}

export function createGameSessionId() {
  return createTrainingSessionId('gs');
}

export function createTrainingOwnerSessionId() {
  return createTrainingSessionId('tos');
}

export function getTrainingGameIdentity({ roomId, localTrainingGameId } = {}) {
  if (roomId) return { kind: PLAY_TRAINING_GAME_KIND.ROOM, gameId: String(roomId) };
  if (localTrainingGameId) return { kind: PLAY_TRAINING_GAME_KIND.LOCAL, gameId: String(localTrainingGameId) };
  return null;
}

export function isSameTrainingGame(a, b) {
  return !!a && !!b && a.kind === b.kind && String(a.gameId) === String(b.gameId);
}

export function getStudentColorForGame({ roomId, myUid, roomGameConfig, aiMode, aiHumanColor } = {}) {
  if (roomId && roomGameConfig) {
    if (roomGameConfig.whiteUid === myUid) return 'white';
    if (roomGameConfig.blackUid === myUid) return 'black';
    return null;
  }
  if (aiMode === 'vs') return aiHumanColor === 'black' ? 'black' : 'white';
  return 'white'; // local/free-play default; Phase 6 may refine when both sides are human-local.
}

export function isStudentTurn({ fenTurnColor, studentColor } = {}) {
  if (!studentColor) return false;
  return fenTurnColor === studentColor;
}

export function createInitialActivationState({ fenLoaded = false } = {}) {
  return {
    activated: false,
    fenLoadedStart: !!fenLoaded,
    studentMoveCount: 0,
    pendingOpponentReplyAfterTenth: false,
    firstEligibleStudentTurnConsumed: false,
  };
}

/**
 * Update activation counters. Call when a move is executed/recorded.
 * Normal start: student's 10th individual move, then opponent reply => next
 * student turn is eligible (11th). FEN-loaded: first turn belonging to student.
 */
export function advanceActivationOnMove(activation = createInitialActivationState(), { moverColor, studentColor, studentMoveTarget = DEFAULT_STUDENT_MOVE_TARGET } = {}) {
  const next = { ...createInitialActivationState(activation), ...activation };
  if (!studentColor || next.activated) return next;
  if (moverColor === studentColor) {
    next.studentMoveCount = (Number(next.studentMoveCount) || 0) + 1;
    if (!next.fenLoadedStart && next.studentMoveCount >= studentMoveTarget) {
      next.pendingOpponentReplyAfterTenth = true;
    }
  } else if (next.pendingOpponentReplyAfterTenth) {
    next.pendingOpponentReplyAfterTenth = false;
    next.activated = true; // becomes eligible on student's next turn (11th)
  }
  return next;
}

export function isTrainingEligibleTurn({
  trainingEnabled,
  activation = createInitialActivationState(),
  fenTurnColor,
  studentColor,
  hasFreshTurnContext = true,
} = {}) {
  if (!trainingEnabled) return { eligible: false, reason: 'training-disabled' };
  if (!hasFreshTurnContext) return { eligible: false, reason: 'stale-turn-context' };
  if (!isStudentTurn({ fenTurnColor, studentColor })) return { eligible: false, reason: 'not-student-turn' };
  if (activation.fenLoadedStart) return { eligible: true, reason: 'fen-loaded-first-student-turn' };
  if (activation.activated) return { eligible: true, reason: 'after-tenth-and-opponent-reply' };
  return { eligible: false, reason: 'activation-threshold-not-reached' };
}

export function buildTurnKey({ game, ply, originalFen } = {}) {
  const gameKey = game ? `${game.kind}:${game.gameId}` : 'nogame';
  const fenKey = String(originalFen || '').trim() || 'nofen';
  return `${gameKey}:ply:${Number.isFinite(Number(ply)) ? Number(ply) : 'na'}:${fenKey}`;
}

export function createSearchDraft({ turnKey, originalFen, studentColor, level, topicIds = [], game, createdAt = Date.now() } = {}) {
  return {
    turnKey,
    game: game || null,
    originalFen: originalFen || null,
    studentColor: studentColor || null,
    level: level ?? null,
    topicIds: Array.isArray(topicIds) ? topicIds.slice() : [],
    searchStatus: PLAY_TRAINING_SEARCH_STATUS.IN_PROGRESS,
    submissions: [],
    selectedTopicId: topicIds?.[0] || null,
    decision: null,
    createdAt,
    updatedAt: createdAt,
    revision: 1,
  };
}

export function isIncompleteSearchDraft(draft) {
  return !!draft && draft.searchStatus === PLAY_TRAINING_SEARCH_STATUS.IN_PROGRESS;
}

export function discardIncompleteSearchDraft(draft, { at = Date.now(), reason = 'training-off' } = {}) {
  if (!isIncompleteSearchDraft(draft)) return { draft, discarded: false, reason: 'no-incomplete-draft' };
  return {
    draft: {
      ...draft,
      searchStatus: PLAY_TRAINING_SEARCH_STATUS.DISCARDED,
      discardedAt: at,
      discardedReason: reason,
      submissions: Array.isArray(draft.submissions) ? draft.submissions.slice() : [],
      updatedAt: at,
      revision: (Number(draft.revision) || 0) + 1,
    },
    discarded: true,
    reason,
  };
}

export function applyTrainingToggle(currentState = {}, { enabled, at = Date.now() } = {}) {
  const state = { ...createInitialTrainingState(currentState), ...currentState };
  const nextEnabled = !!enabled;
  if (state.config?.enabled === nextEnabled) return { state, changed: false, discardedDraft: false };
  const next = {
    ...state,
    config: { ...(state.config || {}), enabled: nextEnabled, updatedAt: at },
    updatedAt: at,
  };
  let discardedDraft = false;
  if (!nextEnabled && isIncompleteSearchDraft(next.draft)) {
    const { draft } = discardIncompleteSearchDraft(next.draft, { at, reason: 'training-off' });
    next.draft = null; // do not save/resume discarded draft
    next.discardedDraft = draft;
    discardedDraft = true;
    next.phase = PLAY_TRAINING_PHASE.IDLE;
    next.activeTurnKey = null;
  }
  return { state: next, changed: true, discardedDraft };
}

export function canWriteOwnedState(remote = {}, localSessionId, revisionField = 'revision') {
  const remoteOwner = remote?.ownerSessionId ?? remote?.session?.ownerSessionId ?? remote?.sync?.gameOwnerSessionId ?? null;
  const remoteRevision = Number(remote?.[revisionField] ?? remote?.sync?.[revisionField] ?? remote?.sync?.trainingRevision ?? 0) || 0;
  if (!localSessionId) return { ok: false, reason: 'missing-local-session-id', remoteOwner, remoteRevision };
  if (!remoteOwner) return { ok: true, reason: 'no-remote-owner', remoteOwner, remoteRevision };
  if (remoteOwner === localSessionId) return { ok: true, reason: 'same-owner', remoteOwner, remoteRevision };
  return { ok: false, reason: 'owner-mismatch', remoteOwner, remoteRevision };
}

// Alias for tests/spec naming.
export const shouldWriteOwnedState = canWriteOwnedState;

export function planOwnershipTakeover(remoteSync = {}, { sessionId, revisionField = 'gameRevision', at = Date.now() } = {}) {
  const remoteRevision = Number(remoteSync?.[revisionField] || 0) || 0;
  return {
    [revisionField === 'gameRevision' ? 'gameOwnerSessionId' : 'ownerSessionId']: sessionId,
    [revisionField === 'gameRevision' ? 'gameOwnerUpdatedAt' : 'ownerUpdatedAt']: at,
    [revisionField]: remoteRevision + 1,
    updatedAt: at,
  };
}

export function createInitialTrainingState(seed = {}) {
  return {
    game: seed.game || null,
    phase: seed.phase || PLAY_TRAINING_PHASE.IDLE,
    activeTurnKey: seed.activeTurnKey || null,
    activation: seed.activation || createInitialActivationState({ fenLoaded: !!seed.fenLoaded }),
    config: {
      enabled: !!seed.enabled,
      level: seed.level ?? 3,
      opportunityValidationEnabled: seed.config?.opportunityValidationEnabled ?? seed.opportunityValidationEnabled ?? true,
      version: seed.configVersion ?? 1,
      updatedAt: seed.updatedAt || null,
      ...(seed.config || {}),
    },
    draft: seed.draft || null,
    completedTurnKeys: Array.isArray(seed.completedTurnKeys) ? seed.completedTurnKeys.slice() : [],
    session: seed.session || null,
    sync: seed.sync || null,
    updatedAt: seed.updatedAt || null,
    disqualified: !!seed.disqualified,
    disqualification: seed.disqualification || null,
  };
}

export function validateLocalGameSnapshot(snapshot = {}) {
  const errors = [];
  if (!snapshot || typeof snapshot !== 'object') errors.push('snapshot-not-object');
  const uid = snapshot.uid || snapshot.ownerUid || null;
  const gameId = snapshot?.meta?.gameId || snapshot?.gameId || snapshot?.training?.state?.game?.gameId || null;
  const kind = snapshot?.meta?.kind || snapshot?.training?.state?.game?.kind || 'local';
  if (!uid) errors.push('missing-uid');
  if (!gameId) errors.push('missing-game-id');
  if (kind !== 'local') errors.push('invalid-kind');
  const fen = snapshot?.gameState?.fen;
  if (typeof fen !== 'string' || !fen.trim()) errors.push('missing-fen');
  if (!Array.isArray(snapshot?.gameState?.moveHistory)) errors.push('missing-move-history');
  return {
    ok: errors.length === 0,
    errors,
    uid,
    gameId,
    kind,
    gameRevision: Number(snapshot?.sync?.gameRevision || 0) || 0,
    trainingRevision: Number(snapshot?.sync?.trainingRevision || snapshot?.training?.session?.revision || 0) || 0,
  };
}

export function buildLocalGameSnapshot({
  uid,
  gameId,
  mode = 'local',
  startingFen,
  gameState,
  trainingState,
  gameSessionId,
  trainingSessionId,
  previous = null,
  at = Date.now(),
} = {}) {
  const prevGameRev = Number(previous?.sync?.gameRevision || 0) || 0;
  const prevTrainingRev = Number(previous?.sync?.trainingRevision || 0) || 0;
  return {
    uid,
    meta: {
      kind: 'local',
      gameId,
      status: gameState?.gameEnded ? 'ended' : 'active',
      completedAt: gameState?.gameEnded ? (previous?.meta?.completedAt || at) : null,
      mode,
      createdAt: previous?.meta?.createdAt || at,
      updatedAt: at,
      lastActivityAt: at,
      startingFen: startingFen || previous?.meta?.startingFen || null,
    },
    gameState: {
      fen: gameState?.fen || startingFen || null,
      sideToMove: gameState?.sideToMove || 'w',
      moveHistory: Array.isArray(gameState?.moveHistory) ? gameState.moveHistory : [],
      selectedMoveIndex: gameState?.selectedMoveIndex ?? null,
      orientation: gameState?.orientation || 'white',
      aiMode: gameState?.aiMode || 'none',
      aiHumanColor: gameState?.aiHumanColor ?? null,
      aiLevel: gameState?.aiLevel ?? null,
      clock: gameState?.clock ?? null,
      gameEnded: !!gameState?.gameEnded,
      result: gameState?.result ?? null,
    },
    training: {
      config: trainingState?.config || { enabled: false, level: 3, version: 1, updatedAt: at },
      session: {
        ownerSessionId: trainingSessionId || trainingState?.session?.ownerSessionId || null,
        ownerUpdatedAt: at,
        revision: prevTrainingRev + 1,
      },
      state: {
        game: { kind: 'local', gameId },
        phase: trainingState?.phase || PLAY_TRAINING_PHASE.IDLE,
        activeTurnKey: trainingState?.activeTurnKey || null,
        activation: trainingState?.activation || createInitialActivationState(),
        draft: trainingState?.draft || null,
        disqualified: !!trainingState?.disqualified,
        disqualification: trainingState?.disqualification || null,
        updatedAt: at,
        revision: prevTrainingRev + 1,
      },
      completedTurns: trainingState?.completedTurns || previous?.training?.completedTurns || {},
      summary: trainingState?.summary || previous?.training?.summary || null,
    },
    sync: {
      gameRevision: prevGameRev + 1,
      trainingRevision: prevTrainingRev + 1,
      gameOwnerSessionId: gameSessionId || previous?.sync?.gameOwnerSessionId || null,
      gameOwnerUpdatedAt: at,
      trainingOwnerSessionId: trainingSessionId || previous?.sync?.trainingOwnerSessionId || null,
      trainingOwnerUpdatedAt: at,
      lastWriterUid: uid,
      updatedAt: at,
    },
  };
}

export function buildRoomTrainingRecord({ uid, roomId, trainingState, trainingSessionId, previous = null, at = Date.now() } = {}) {
  const prevTrainingRev = Number(previous?.sync?.trainingRevision || previous?.state?.revision || 0) || 0;
  return {
    uid,
    game: { kind: 'room', gameId: String(roomId) },
    config: trainingState?.config || { enabled: false, level: 3, version: 1, updatedAt: at },
    session: {
      ownerSessionId: trainingSessionId || previous?.session?.ownerSessionId || null,
      ownerUpdatedAt: at,
      revision: prevTrainingRev + 1,
    },
    state: {
      game: { kind: 'room', gameId: String(roomId) },
      phase: trainingState?.phase || PLAY_TRAINING_PHASE.IDLE,
      activeTurnKey: trainingState?.activeTurnKey || null,
      activation: trainingState?.activation || createInitialActivationState(),
      draft: trainingState?.draft || null,
      disqualified: !!trainingState?.disqualified,
      disqualification: trainingState?.disqualification || null,
      updatedAt: at,
      revision: prevTrainingRev + 1,
    },
    completedTurns: trainingState?.completedTurns || previous?.completedTurns || {},
    summary: trainingState?.summary || previous?.summary || null,
    sync: {
      trainingRevision: prevTrainingRev + 1,
      trainingOwnerSessionId: trainingSessionId || previous?.sync?.trainingOwnerSessionId || null,
      trainingOwnerUpdatedAt: at,
      lastWriterUid: uid,
      updatedAt: at,
    },
  };
}

/**
 * Clock continuity design (Phase 4, documented; integration Phase 6/7):
 * - usePlayClockTick currently returns early when !currentRoom, so local/AI running
 *   clocks do not tick. Training must not pause clock.
 * - Additive plan: introduce a local clock tick path (same 100ms/decrement semantics,
 *   no room transactions) gated to !currentRoom && clockState.status==='running'
 *   && !editorMode && !gameEnded, or generalize tick service with a room-vs-local
 *   strategy. Keep room clock authoritative for rooms; do not regress room tick.
 * - Local/AI snapshots persist clock state; on cross-device restore, reconcile
 *   running clock using updatedAt/server-time delta policy (Phase 6 integration).
 */
export const PLAY_TRAINING_CLOCK_CONTINUITY_DESIGN = Object.freeze({
  currentGap: 'usePlayClockTick no-ops when !currentRoom (local/AI).',
  requirement: 'Clock continues through search/validation/results/DM/illegal retries; overlays must not pause clock.',
  additiveFix: 'Add local tick path for non-room games without changing room authority; reconcile restored running clocks on continue.',
  integrationPhase: 6,
});

export function resolveCompletedTurnForDecision({ visibleTurn = null, completedTurn = null } = {}) {
  if (!visibleTurn) return completedTurn || null;
  return completedTurn && completedTurn.turnKey === visibleTurn.turnKey ? completedTurn : null;
}

export function resolveCurrentTurnDecision({ visibleTurn = null, completedTurn = null } = {}) {
  const presentedTurnKey = visibleTurn?.turnKey || completedTurn?.turnKey || null;
  if (!presentedTurnKey) return null;
  const visibleCompleted = visibleTurn?.completedTurn || null;
  if (visibleCompleted?.turnKey === presentedTurnKey && visibleCompleted.decision) {
    return visibleCompleted.decision;
  }
  if (visibleTurn?.turnKey === presentedTurnKey && visibleTurn.decision) {
    return visibleTurn.decision;
  }
  return completedTurn?.turnKey === presentedTurnKey ? (completedTurn.decision || null) : null;
}

export function decisionBelongsToTurn({ turnKey = null, decisionTurnKey = null } = {}) {
  if (!turnKey || !decisionTurnKey) return true;
  return turnKey === decisionTurnKey;
}

export function resolveLatestDecision(candidates = []) {
  for (const candidate of candidates || []) {
    if (candidate && typeof candidate === 'object') return candidate;
  }
  return null;
}

export function getScoredRecordReplacementIndex(records = [], turnKey = null, pendingRecord = null) {
  if (!turnKey || !Array.isArray(records)) return -1;
  const index = records.findIndex((record) => record?.turnKey === turnKey);
  if (index < 0) return -1;
  if (pendingRecord && records[index] !== pendingRecord) return -1;
  return index;
}

export function createLatestSnapshotWriter(writeSnapshot) {
  let inFlight = false;
  let pending = null;
  const pump = async () => {
    while (pending) {
      const next = pending;
      pending = null;
      try { await writeSnapshot(next); } catch {}
    }
    inFlight = false;
  };
  return (snapshot) => {
    pending = snapshot;
    if (inFlight) return;
    inFlight = true;
    void pump();
  };
}
