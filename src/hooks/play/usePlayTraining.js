import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Chess } from 'chess.js';
import { resolveTrainingLevel } from '../../utils/playTrainingTopicResolver.js';
import { validateSubmissionBatch } from '../../services/opportunityRuleEngine.js';
import { analyzePositionAsync, cancelOpportunityAnalysis } from '../../services/opportunityAnalysisClient.js';
import {
  advanceActivationOnMove, applyTrainingToggle, buildTurnKey, createInitialActivationState, createInitialTrainingState,
  createLatestSnapshotWriter, createSearchDraft, createTrainingOwnerSessionId, discardIncompleteSearchDraft, getScoredRecordReplacementIndex, getTrainingGameIdentity,
  isIncompleteSearchDraft, isTrainingEligibleTurn, PLAY_TRAINING_PHASE, resolveCompletedTurnForDecision, resolveCurrentTurnDecision,
} from '../../utils/playTrainingSession.js';
import { buildTrainingTurnContext, captureSearchSubmission, normalizeChessMoveResult, validateTrainingMove } from '../../utils/playTrainingWorkflow.js';
import { calculateSearchAccuracyForBatch, scoreTrainingGame } from '../../utils/opportunityScoring.js';
import { createGameSessionId } from '../../utils/playTrainingSession.js';
import { createTrainingEvaluationCoordinator, evaluateDecisionMove, normalizeRawScoreToStudent, PLAY_TRAINING_DM_EVAL_DEFAULTS } from '../../services/playTrainingEvaluationService.js';
import { acknowledgePlayTrainingSubmissionRemoval, discardLocalIncompleteSearch, discardRoomIncompleteSearch, listenPlayTrainingSubmissionRemovals, loadLocalTrainingGame, loadPlayTrainingMirrorScores, saveFinalGameScoresCall, saveLocalTrainingGameSnapshot, saveRoomTrainingCompletedTurn, saveRoomTrainingDecisionScore, saveRoomTrainingState, startLocalTrainingGameActivitySession, takeOverLocalTrainingGame, writePlayTrainingMirror } from '../../services/playTrainingService.js';
import { filterMoveScoresByStudentColor } from '../../utils/moveScoreAnnotation.js';

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DECISION_EVALUATION_DEPTH = PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit;
const SEARCH_SCORE_EXCLUDED_TOPIC_IDS = new Set(['development', 'pawn-spacing-advantage']);
const MISSED_LIST_EXCLUDED_TOPIC_IDS = new Set(['pawn-spacing-advantage']);

function sideToMove(fen) {
  try { return new Chess(fen).turn() === 'b' ? 'black' : 'white'; } catch { return 'white'; }
}

function makeEngineProgressSnapshot(progress, { turnKey, originalFen, studentColor, stage = 'root', status = 'searching', error = null } = {}) {
  const analysisFen = progress?.fen || originalFen || null;
  return {
    turnKey: turnKey || null,
    originalFen: originalFen || null,
    analysisFen,
    stage,
    status,
    depth: Number.isFinite(progress?.depth) ? progress.depth : 0,
    depthLimit: DECISION_EVALUATION_DEPTH,
    score: normalizeRawScoreToStudent(progress?.score, { studentColor, fen: analysisFen }),
    seldepth: Number.isFinite(progress?.seldepth) ? progress.seldepth : null,
    nodes: Number.isFinite(progress?.nodes) ? progress.nodes : null,
    nps: Number.isFinite(progress?.nps) ? progress.nps : null,
    timeMs: Number.isFinite(progress?.timeMs) ? progress.timeMs : null,
    hashfull: Number.isFinite(progress?.hashfull) ? progress.hashfull : null,
    pv: Array.isArray(progress?.pv) ? progress.pv.slice(0, 20) : [],
    searchMoves: Array.isArray(progress?.searchMoves) ? progress.searchMoves.slice() : [],
    error: error || null,
    updatedAt: Date.now(),
  };
}

function trainingDraftStorageKey(uid, gameId) {
  return `iq4u_training_draft_v1_${uid || 'anon'}_${gameId || 'current'}`;
}

function trainingEnabledStorageKey(uid) {
  return `iq4u_training_enabled_v1_${uid || 'anon'}`;
}

function localMoveScoreCacheKey(uid, gameId) {
  return `iq4u_play_move_scores_v1_${uid || 'anon'}_${gameId || 'current'}`;
}

function toLocalMoveScoreRecords(records) {
  return (Array.isArray(records) ? records : []).flatMap((record) => {
    const score = record?.decision || {};
    if (!record?.turnKey || !Number.isFinite(score.winningAccuracyCpl)) return [];
    return [{
      turnKey: record.turnKey,
      originalFen: record.originalFen || null,
      decisionMove: record.decisionMove ? {
        from: record.decisionMove.from || null,
        to: record.decisionMove.to || null,
        promotion: record.decisionMove.promotion || null,
        san: record.decisionMove.san || null,
      } : null,
      decision: {
        winningAccuracyCpl: score.winningAccuracyCpl,
        qualityTag: score.qualityTag || null,
        dmScore: score.dmScore ?? null,
        dmScoreStatus: score.dmScoreStatus || null,
        cpl: score.cpl ?? null,
      },
      studentColor: record.studentColor || null,
      isAutomaticScore: !!record.isAutomaticScore,
      ply: getCompletedTurnPly(record),
      completedAt: Number(record.completedAt || record.savedAt) || 0,
    }];
  });
}

function readLocalMoveScoreCache(uid, gameId) {
  if (!uid || !gameId) return { found: false, records: [] };
  try {
    const raw = localStorage.getItem(localMoveScoreCacheKey(uid, gameId));
    if (raw == null) return { found: false, records: [] };
    const parsed = JSON.parse(raw);
    const records = Array.isArray(parsed?.records) ? parsed.records.filter((record) => record?.turnKey) : [];
    return { found: true, authoritative: parsed?.authoritative === true || records.length > 0, records };
  } catch { return { found: false, records: [] }; }
}

function persistLocalMoveScoreCache(uid, gameId, records, { allowClear = false } = {}) {
  if (!uid || !gameId) return;
  try {
    const scoreRecords = toLocalMoveScoreRecords(records);
    const existingCache = readLocalMoveScoreCache(uid, gameId);
    if (!allowClear && !scoreRecords.length && existingCache.authoritative) return;
    localStorage.setItem(localMoveScoreCacheKey(uid, gameId), JSON.stringify({
      version: 1,
      authoritative: !!allowClear || scoreRecords.length > 0,
      updatedAt: Date.now(),
      records: scoreRecords,
    }));
  } catch {}
}

function getCompletedTurnPly(record) {
  const explicitPly = Number(record?.ply);
  if (record?.ply != null && Number.isInteger(explicitPly) && explicitPly >= 0) return explicitPly;
  const keyPly = String(record?.turnKey || '').match(/:ply:(\d+):/);
  return keyPly ? Number(keyPly[1]) : null;
}

function mergeMirroredMoveScores(records, mirroredScores, history, gameId, studentColor) {
  const currentRecords = Array.isArray(records) ? records : [];
  const studentScores = filterMoveScoresByStudentColor(mirroredScores, history, studentColor);
  const additions = Object.entries(studentScores).flatMap(([rawPly, score]) => {
    const ply = Number(rawPly);
    const move = history?.[ply];
    if (!Number.isInteger(ply) || ply < 0 || !move?.before || !move?.from || !move?.to
      || !Number.isFinite(score?.winningAccuracyCpl)) return [];
    const alreadyRestored = currentRecords.some((record) => {
      const decisionMove = record?.decisionMove;
      return getCompletedTurnPly(record) === ply
        && record?.originalFen === move.before
        && decisionMove?.from === move.from
        && decisionMove?.to === move.to
        && String(decisionMove?.promotion || '') === String(move.promotion || '');
    });
    if (alreadyRestored) return [];
    const moveUci = `${move.from}${move.to}${move.promotion || ''}`;
    const baseTurnKey = buildTurnKey({ game: { kind: 'local', gameId }, ply, originalFen: move.before });
    return [{
      turnKey: `auto:${baseTurnKey}:move:${moveUci}`,
      originalFen: move.before,
      decisionMove: { from: move.from, to: move.to, promotion: move.promotion || null, san: move.san || null },
      studentColor,
      decision: { winningAccuracyCpl: score.winningAccuracyCpl, qualityTag: score.qualityTag || null },
      isAutomaticScore: true,
      ply,
      completedAt: Number(score.completedAt) || 0,
    }];
  });
  return [...currentRecords, ...additions];
}

function readLocalTrainingGameId(uid) {
  if (!uid) return '';
  try { return localStorage.getItem(`iq4u_play_saved_game_id_${uid}`) || ''; } catch { return ''; }
}

function sameTurn(a, b) {
  return !!a && !!b && a.turnKey === b.turnKey && a.originalFen === b.originalFen;
}

function getMissedOpportunities(analysis, submissions = [], topics = []) {
  const submittedKeys = new Set();
  for (const submission of Array.isArray(submissions) ? submissions : []) {
    const topicId = submission.topicId || '';
    const from = String(submission.from || '').trim().toLowerCase();
    const to = String(submission.to || '').trim().toLowerCase();
    const promotion = String(submission.promotion || '').trim().toLowerCase();
    const san = String(submission.san || '').trim();
    if (from && to) submittedKeys.add(`${from}${to}${promotion}`);
    if (san) submittedKeys.add(`san:${san}`);
  }
  const topicLabels = new Map((Array.isArray(topics) ? topics : []).map((topic) => [topic.id, topic.label || topic.name || topic.id]));
  const directTopics = Array.isArray(analysis?.topics) ? analysis.topics : [];
  const analysisTopics = directTopics.length ? directTopics : Object.values(analysis?.opportunitiesByTopic || {});
  return analysisTopics.flatMap((topicResult) => {
    const topicId = topicResult.topicId;
    if (MISSED_LIST_EXCLUDED_TOPIC_IDS.has(topicId)) return [];
    return (topicResult.opportunities || []).filter((opportunity) => {
      const acceptableMoves = Array.isArray(opportunity.acceptableMoves) && opportunity.acceptableMoves.length
        ? opportunity.acceptableMoves
        : [opportunity];
      return !acceptableMoves.some((candidate) => {
        const from = String(candidate.from || '').trim().toLowerCase();
        const to = String(candidate.to || '').trim().toLowerCase();
        const promotion = String(candidate.promotion || '').trim().toLowerCase();
        const san = String(candidate.san || '').trim();
        return (from && to && submittedKeys.has(`${from}${to}${promotion}`))
          || (san && submittedKeys.has(`san:${san}`));
      });
    }).map((opportunity) => ({
      ...opportunity,
      topicId,
      topicLabel: topicLabels.get(topicId) || topicResult.label || topicResult.opportunityName || topicId,
      opportunityName: topicResult.opportunityName || topicLabels.get(topicId) || topicResult.label || topicId || 'Opportunity',
    }));
  });
}

function isStudentOpportunityDetectionEnabled(turn) {
  if (typeof turn?.studentOpportunityDetectionEnabled === 'boolean') return turn.studentOpportunityDetectionEnabled;
  return !!turn?.opportunityValidationEnabled;
}

function buildManualSubmissionBatch(submissions = []) {
  const list = Array.isArray(submissions) ? submissions : [];
  const results = list.map((submission) => ({
    submission,
    status: submission?.chessLegal === true ? 'legal' : 'illegal',
  }));
  return {
    mode: 'manual-self-review',
    analysis: null,
    results,
    summary: {
      legalSubmissionCount: list.filter((submission) => submission?.chessLegal === true).length,
      illegalSubmissionCount: list.filter((submission) => submission?.chessLegal !== true).length,
    },
  };
}

function buildCompletedTurnRecord({ turn, draft, batch, dmResult }) {
  const studentDetectionEnabled = isStudentOpportunityDetectionEnabled(turn);
  const validationResults = studentDetectionEnabled ? (batch?.results || []) : [];
  const validationSummary = batch?.summary || null;
  const analysisTopics = batch?.analysis?.topics || Object.values(batch?.analysis?.opportunitiesByTopic || {});
  const actualOpportunities = studentDetectionEnabled
    ? analysisTopics.filter((topicResult) => !SEARCH_SCORE_EXCLUDED_TOPIC_IDS.has(topicResult.topicId || topicResult.id)).flatMap((topicResult) => (topicResult.opportunities || []).map((opportunity) => ({
      ...opportunity,
      topicId: opportunity.topicId || topicResult.topicId,
      topicLabel: topicResult.label || topicResult.opportunityName || topicResult.topicId,
      opportunityName: topicResult.opportunityName || topicResult.label || topicResult.topicId || 'Opportunity',
    })))
    : [];
  return {
    turnKey: turn?.turnKey || draft?.turnKey || null,
    game: turn?.game || draft?.game || null,
    ply: Number.isFinite(Number(turn?.ply ?? draft?.ply)) ? Number(turn?.ply ?? draft?.ply) : null,
    studentColor: turn?.studentColor || draft?.studentColor || null,
    scoreOnly: !!turn?.scoreOnly,
    originalFen: turn?.originalFen || draft?.originalFen || null,
    level: turn?.level ?? draft?.level ?? null,
    topicIds: Array.isArray(turn?.topicIds) ? turn.topicIds.slice() : (draft?.topicIds || []),
    opportunityValidationEnabled: !!turn?.opportunityValidationEnabled,
    studentOpportunityDetectionEnabled: studentDetectionEnabled,
    rawSubmissions: Array.isArray(draft?.submissions) ? draft.submissions.slice() : [],
    submissions: validationResults.map((result) => ({ ...(result.submission || {}), resultStatus: result.status, matchedOpportunityId: result.matchedOpportunityId || null })),
    actualOpportunities,
    missedOpportunities: studentDetectionEnabled ? (turn?.missedOpportunities || getMissedOpportunities({ topics: analysisTopics }, draft?.submissions || [], [])) : [],
    missedAnalysisAvailable: studentDetectionEnabled ? (turn?.missedAnalysisAvailable ?? !!batch?.analysis?.ok) : false,
    decisionMove: dmResult?.decisionMove || null,
    search: { finalizedAt: Date.now(), submissionCount: Array.isArray(draft?.submissions) ? draft.submissions.length : 0 },
    ...(studentDetectionEnabled ? {
      validation: { summary: validationSummary, analysisStatus: batch?.analysis?.status || (batch?.ok ? 'complete' : 'pending') },
      searchAccuracy: calculateSearchAccuracyForBatch(batch),
    } : {}),
    legality: { candidateMoveUci: dmResult?.candidateMoveUci || null, chessLegal: !!dmResult?.legality?.chessLegal, checkedAt: Date.now() },
    ...(dmResult?.engine ? { decision: {
      decisionScoreMethod: dmResult.engine.decisionScoreMethod ?? null,
      winningAccuracyCpl: dmResult.engine.winningAccuracyCpl ?? null,
      winningAccuracyIsBest: dmResult.engine.winningAccuracyIsBest ?? null,
      winningAccuracyStatus: dmResult.engine.winningAccuracyStatus ?? null,
      winningAccuracyBestRawScore: dmResult.engine.winningAccuracyBestRawScore ?? null,
      winningAccuracyStudentRawScore: dmResult.engine.winningAccuracyStudentRawScore ?? null,
      winningAccuracyStudentDepth: dmResult.engine.winningAccuracyStudentDepth ?? null,
      requestedDepth: dmResult.engine.requestedDepth ?? null,
      bestCompletedDepth: dmResult.engine.bestCompletedDepth ?? null,
      bestReportedDepth: dmResult.engine.bestReportedDepth ?? null,
      studentCompletedDepth: dmResult.engine.studentCompletedDepth ?? null,
      studentReportedDepth: dmResult.engine.studentReportedDepth ?? null,
      cpl: dmResult.engine.cpl ?? null,
      topMoveCpl: dmResult.engine.topMoveCpl ?? null,
      studentMoveCpl: dmResult.engine.studentMoveCpl ?? dmResult.engine.cpl ?? null,
      bestMoveUci: dmResult.engine.bestMoveUci ?? null,
      studentMoveUci: dmResult.engine.studentMoveUci ?? dmResult.candidateMoveUci ?? null,
      bestMoveSan: dmResult.engine.bestMoveSan ?? null,
      studentMoveSan: dmResult.engine.studentMoveSan ?? null,
      cplDifference: dmResult.engine.cplDifference ?? null,
      qualityTag: dmResult.engine.qualityTag ?? null,
      qualityTagStatus: dmResult.engine.qualityTagStatus ?? null,
      qualityTagError: dmResult.engine.qualityTagError ?? null,
      engineLossCp: dmResult.engine.engineLossCp ?? null,
      qualityBestEvalCp: dmResult.engine.qualityBestEvalCp ?? null,
      qualityStudentEvalCp: dmResult.engine.qualityStudentEvalCp ?? null,
      qualityBestRawScore: dmResult.engine.qualityBestRawScore ?? null,
      qualityStudentRawScore: dmResult.engine.qualityStudentRawScore ?? null,
      qualityBestDepth: dmResult.engine.qualityBestDepth ?? null,
      qualityStudentDepth: dmResult.engine.qualityStudentDepth ?? null,
      qualitySearchDepthLimit: dmResult.engine.qualitySearchDepthLimit ?? null,
      qualitySearchMode: dmResult.engine.qualitySearchMode ?? null,
      sharedAnalysis: dmResult.engine.sharedAnalysis ?? null,
      consistencyError: dmResult.engine.consistencyError ?? null,
      mateComparison: dmResult.engine.mateComparison ?? null,
      winPercentBefore: dmResult.engine.winPercentBefore ?? null,
      winPercentAfter: dmResult.engine.winPercentAfter ?? null,
      winPercentLoss: dmResult.engine.winPercentLoss ?? null,
      rawAccuracyBeforeClamping: dmResult.engine.rawAccuracyBeforeClamping ?? null,
      bestEvaluationDepth: dmResult.engine.bestEvaluationDepth ?? null,
      playedEvaluationDepth: dmResult.engine.playedEvaluationDepth ?? null,
      bestEvaluationPerspective: dmResult.engine.bestEvaluationPerspective ?? null,
      playedEvaluationPerspective: dmResult.engine.playedEvaluationPerspective ?? null,
      searchLimit: dmResult.engine.searchLimit ?? null,
      bestEvaluationSource: dmResult.engine.bestEvaluationSource ?? null,
      bestSearchDepthLimit: dmResult.engine.bestSearchDepthLimit ?? null,
      playedSearchDepthLimit: dmResult.engine.playedSearchDepthLimit ?? null,
      beforeEvalCp: dmResult.engine.beforeEvalCp ?? null,
      afterEvalCp: dmResult.engine.afterEvalCp ?? null,
      legalMoveCount: dmResult.engine.legalMoveCount ?? null,
      dmScore: dmResult.engine.decisionMakingScore ?? null,
      depth: dmResult.engine.depth ?? null,
      dmScoreStatus: dmResult.engine.decisionMakingScoreStatus || (dmResult.engine.ok === false ? 'evaluation-failed' : null),
      dmScoreError: dmResult.engine.error || null,
      dmIllegalAttempts: dmResult.engine.illegalAttempts || 0,
      recovery: !!dmResult.recovery
    } } : {}),
    completedAt: Date.now(),
  };
}

function buildAutomaticScoreEngineResult({ playScore = null, error = null, pending = false, move = null } = {}) {
  const hasScore = Number.isFinite(playScore?.decisionMakingScore);
  const moveUci = move?.uci || `${move?.from || ''}${move?.to || ''}${move?.promotion || ''}`;
  return {
    ok: hasScore && playScore?.ok !== false,
    decisionScoreMethod: 'cpl-exp-v1',
    winningAccuracyCpl: playScore?.winningAccuracyCpl ?? null,
    winningAccuracyIsBest: playScore?.winningAccuracyIsBest ?? null,
    winningAccuracyStatus: playScore?.winningAccuracyStatus ?? null,
    winningAccuracyBestRawScore: playScore?.winningAccuracyBestRawScore ?? null,
    winningAccuracyStudentRawScore: playScore?.winningAccuracyStudentRawScore ?? null,
    winningAccuracyStudentDepth: playScore?.winningAccuracyStudentDepth ?? null,
    requestedDepth: playScore?.requestedDepth ?? playScore?.depthLimit ?? null,
    bestCompletedDepth: playScore?.bestCompletedDepth ?? null,
    bestReportedDepth: playScore?.bestReportedDepth ?? playScore?.bestDepth ?? null,
    studentCompletedDepth: playScore?.studentCompletedDepth ?? null,
    studentReportedDepth: playScore?.studentReportedDepth ?? playScore?.selectedDepth ?? null,
    cpl: playScore?.cpl ?? null,
    studentMoveCpl: playScore?.studentMoveCpl ?? playScore?.cpl ?? null,
    bestMoveUci: playScore?.bestMoveUci || null,
    studentMoveUci: playScore?.candidateMoveUci || moveUci,
    bestMoveSan: playScore?.bestMoveSan || null,
    studentMoveSan: playScore?.studentMoveSan || move?.san || null,
    qualityTag: playScore?.qualityTag ?? null,
    qualityTagStatus: playScore?.qualityTagStatus ?? null,
    qualityTagError: playScore?.qualityTagError ?? null,
    engineLossCp: playScore?.engineLossCp ?? null,
    qualityBestEvalCp: playScore?.qualityBestEvalCp ?? null,
    qualityStudentEvalCp: playScore?.qualityStudentEvalCp ?? null,
    qualityBestRawScore: playScore?.qualityBestRawScore ?? null,
    qualityStudentRawScore: playScore?.qualityStudentRawScore ?? null,
    qualityBestDepth: playScore?.qualityBestDepth ?? null,
    qualityStudentDepth: playScore?.qualityStudentDepth ?? null,
    qualitySearchDepthLimit: playScore?.qualitySearchDepthLimit ?? null,
    qualitySearchMode: playScore?.qualitySearchMode ?? null,
    sharedAnalysis: playScore?.analysis ?? null,
    consistencyError: playScore?.consistencyError ?? null,
    mateComparison: playScore?.mateComparison ?? null,
    decisionMakingScore: hasScore ? playScore.decisionMakingScore : null,
    decisionMakingScoreStatus: pending ? 'evaluating' : hasScore ? (playScore.decisionMakingScoreStatus || 'ok') : 'evaluation-failed',
    depth: playScore?.depth ?? null,
    error: error?.message || playScore?.error || null,
  };
}

function computeGameSummary(records) {
  const validated = (Array.isArray(records) ? records : []).filter((record) => (
    record?.opportunityValidationEnabled && record?.studentOpportunityDetectionEnabled !== false
  ));
  if (!validated.length) return null;
  return scoreTrainingGame({
    positions: validated.map((record) => {
      const searchAccuracy = record?.searchAccuracy || {};
      const scoredTopicIds = new Set((record?.topicIds || []).filter((topicId) => !SEARCH_SCORE_EXCLUDED_TOPIC_IDS.has(topicId)));
      const submissions = Array.isArray(record?.submissions) ? record.submissions : [];
      return {
        actualOpportunityCount: searchAccuracy.actualOpportunityCount ?? null,
        actualOpportunitiesKnown: searchAccuracy.actualOpportunityCount != null,
        correctMatches: submissions.filter((s) => scoredTopicIds.has(s?.topicId) && s?.resultStatus === 'correct' && s?.matchedOpportunityId).map((s) => ({ status: 'correct', matchedOpportunityId: s.matchedOpportunityId })),
        attempts: submissions.filter((s) => scoredTopicIds.has(s?.topicId)).map((s) => ({ status: s?.resultStatus || (s?.chessLegal ? 'wrong' : 'illegal') })),
        turnKey: record?.turnKey || null,
      };
    }),
    decisionMakingTurns: validated.map((record) => ({ completed: true, available: record?.decision?.dmScore != null, decisionMakingScore: record?.decision?.dmScore ?? null, dmScoreStatus: record?.decision?.dmScoreStatus || null, cpl: record?.decision?.cpl ?? null, illegalAttempts: record?.decision?.dmIllegalAttempts || 0, recovery: !!record?.decision?.recovery })),
  });
}

export function usePlayTraining(deps) {
  const winningAccuracyMode = deps?.winningAccuracyMode || 'win-probability';
  const opportunityDetectionEnabled = deps?.opportunityDetectionEnabled !== false;
  const persistOpportunityDetectionPreference = deps?.persistOpportunityDetectionPreference;
  const {
    user,
    currentRoom,
    aiMode,
    aiHumanColor,
    chessRef,
    gameEnded,
    moveHistory,
    notation,
    roomGameConfig,
    trainingGateRef,
    clockState,
    clockMinutesInput,
    orientation,
    selectedMoveIndex,
    setAiMode,
    setAiHumanColor,
    setAiLevel,
    triggerAiMoveSoon,
    setOrientation,
    setClockState,
    setClockMinutesInput,
    setSelectedMoveIndex,
    updateNotation,
    updateGround,
    groundRef,
    drawingsRef,
    resetPositionPlayState,
  } = deps;

  const [trainingEnabled, setTrainingEnabledState] = useState(() => {
    try { return localStorage.getItem(trainingEnabledStorageKey(user?.uid)) === 'true'; } catch { return false; }
  });
  const [trainingLevel, setTrainingLevelState] = useState(3);
  const [trainingColor, setTrainingColorState] = useState(() => {
    try { return localStorage.getItem(`iq4u_training_color_v1_${user?.uid || 'anon'}`) === 'black' ? 'black' : 'white'; } catch { return 'white'; }
  });
  const [trainingState, setTrainingState] = useState(() => createInitialTrainingState({ enabled: false, level: 3 }));
  const [opportunityValidationEnabled, setOpportunityValidationEnabledState] = useState(() => {
    try {
      const value = localStorage.getItem(`iq4u_training_opportunity_validation_v2_${user?.uid || 'anon'}`);
      return value == null ? true : value === 'true';
    } catch { return true; }
  });
  const localTrainingGameIdentityRef = useRef({ uid: user?.uid || null, gameId: readLocalTrainingGameId(user?.uid), generation: null });
  const previousTrainingRoomRef = useRef(currentRoom || null);
  const pendingNewLocalGameClaimRef = useRef(null);
  if (localTrainingGameIdentityRef.current.uid !== (user?.uid || null)) {
    localTrainingGameIdentityRef.current = { uid: user?.uid || null, gameId: readLocalTrainingGameId(user?.uid), generation: null };
  }
  const [localTrainingGameId, setLocalTrainingGameId] = useState(() => localTrainingGameIdentityRef.current.gameId);
  const [activeTurn, setActiveTurn] = useState(null);
  const activeTurnRef = useRef(activeTurn);
  activeTurnRef.current = activeTurn;
  const opportunityDetectionEnabledRef = useRef(opportunityDetectionEnabled);
  opportunityDetectionEnabledRef.current = opportunityDetectionEnabled;
  const opportunityAnalysisEpochRef = useRef(0);
  const searchValidationTimerRef = useRef(null);
  const clearSearchValidationTimer = () => {
    if (searchValidationTimerRef.current) clearTimeout(searchValidationTimerRef.current);
    searchValidationTimerRef.current = null;
  };
  const [searchBatch, setSearchBatch] = useState(null);
  const [dmIllegalAttempts, setDmIllegalAttempts] = useState(0);
  const [dmStatus, setDmStatus] = useState({ state: 'idle', message: '' });
  const [engineAnalysisProgress, setEngineAnalysisProgress] = useState(null);
  const [lastCompletedTurn, setLastCompletedTurn] = useState(null);
  const [trainingNotice, setTrainingNotice] = useState('');
  const [adminRemovalRequests, setAdminRemovalRequests] = useState({});
  const [panelOpen, setPanelOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState({ state: 'idle', message: '' });
  const [syncOwner, setSyncOwner] = useState({ gameOwner: true, trainingOwner: true, stale: false, reason: null });
  const [takeoverPending, setTakeoverPending] = useState(false);
  const takeoverPendingRef = useRef(false);
  // Invalidates asynchronous snapshot results from the owner that existed
  // before a Take Over or game identity change. A late rejected save must not
  // mark the newly claimed session stale.
  const localOwnerEpochRef = useRef(0);
  const localGameSessionEffectRef = useRef(null);
  const [localSessionEpoch, setLocalSessionEpoch] = useState(0);
  const [gameSummary, setGameSummary] = useState(null);
  const [completedTurnRecords, setCompletedTurnRecords] = useState([]);

  const trainingSessionIdRef = useRef(createTrainingOwnerSessionId());
  const gameSessionIdRef = useRef(createGameSessionId());
  const activationRef = useRef(createInitialActivationState({ fenLoaded: false }));
  const fenLoadedStartRef = useRef(false);
  const prevMoveCountRef = useRef(0);
  const appliedMoveCountRef = useRef(0);
  const completedTurnKeysRef = useRef(new Set());
  const dmBusyRef = useRef(false);
  const decisionPrefetchRef = useRef(null);
  const decisionCoordinatorRef = useRef(null);
  const completedTurnRecordsRef = useRef([]);
  const autoScoreTurnKeysRef = useRef(new Set());
  const autoScoreRequestsRef = useRef(new Map());
  const autoScoreEpochRef = useRef(0);
  const autoScoreContextRef = useRef('');
  const dmStatusTurnKeyRef = useRef(null);
  const restoreAttemptRef = useRef({ key: '', done: false });
  const localDraftRestoreRef = useRef('');
  const saveTimerRef = useRef(null);
  const trainingMirrorWriterRef = useRef(null);
  const processedAdminRemovalIdsRef = useRef(new Set());

  const setOpportunityDetectionEnabled = (enabled) => {
    const next = !!enabled;
    opportunityDetectionEnabledRef.current = next;
    persistOpportunityDetectionPreference?.(next);
    opportunityAnalysisEpochRef.current += 1;
    clearSearchValidationTimer();
    if (!next) cancelOpportunityAnalysis();

    const currentTurn = activeTurnRef.current;
    if (!currentTurn || ![
      PLAY_TRAINING_PHASE.SEARCH,
      PLAY_TRAINING_PHASE.SEARCH_RESULTS,
      PLAY_TRAINING_PHASE.DECISION,
    ].includes(currentTurn.phase)) return;

    const studentDetectionEnabled = next && currentTurn.opportunityValidationEnabled !== false;
    const nextTurn = {
      ...currentTurn,
      studentOpportunityDetectionEnabled: studentDetectionEnabled,
      searchAnalysis: null,
      searchAccuracy: null,
      missedOpportunities: [],
      missedAnalysisAvailable: false,
    };
    activeTurnRef.current = nextTurn;
    setActiveTurn(nextTurn);
    setSearchBatch(currentTurn.phase === PLAY_TRAINING_PHASE.SEARCH
      ? null
      : (studentDetectionEnabled ? null : buildManualSubmissionBatch(currentTurn.draft?.submissions || [])));
    setTrainingNotice(next
      ? 'Opportunity Detection enabled for this turn.'
      : 'Opportunity Detection off. Legal moves can be submitted without opportunity checks.');
  };

  const studentColor = trainingColor;

  const currentFen = chessRef?.current?.fen?.() || DEFAULT_FEN;
  const currentPly = Array.isArray(moveHistory) ? moveHistory.length : 0;
  const currentGame = getTrainingGameIdentity({ roomId: currentRoom, localTrainingGameId: localTrainingGameId || null });
  const autoScoreContextKey = currentGame ? `${currentGame.kind}:${currentGame.gameId}` : 'nogame';
  autoScoreContextRef.current = autoScoreContextKey;
  const levelTopics = useMemo(() => resolveTrainingLevel(trainingLevel), [trainingLevel]);
  const topicIds = levelTopics.ok ? levelTopics.topicIds : [];

  useEffect(() => {
    const coordinator = createTrainingEvaluationCoordinator();
    decisionCoordinatorRef.current = coordinator;
    return () => {
      decisionPrefetchRef.current = null;
      coordinator.dispose();
      if (decisionCoordinatorRef.current === coordinator) decisionCoordinatorRef.current = null;
    };
  }, []);

  // Start a depth-18 root search from the immutable position snapshot as soon
  // as the student's turn opens. Choose preserves it for reuse; previews never feed SF.
  useEffect(() => {
    if (!trainingEnabled || !activeTurn?.turnKey || !activeTurn?.originalFen
      || [PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(activeTurn.phase)) {
      if (decisionPrefetchRef.current?.status === 'searching') {
        decisionPrefetchRef.current.status = 'cancelled';
        decisionCoordinatorRef.current?.cancelActive();
      }
      if (!trainingEnabled || !activeTurn || [PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(activeTurn?.phase)) {
        decisionPrefetchRef.current = null;
      }
      return;
    }
    const key = `${activeTurn.turnKey}::${activeTurn.originalFen}`;
    if (decisionPrefetchRef.current?.key === key) return;
    const coordinator = decisionCoordinatorRef.current;
    if (!coordinator) return;
    if (decisionPrefetchRef.current?.status === 'searching') {
      decisionPrefetchRef.current.status = 'cancelled';
      coordinator.cancelActive();
    }
    const entry = { key, result: null, status: 'searching' };
    decisionPrefetchRef.current = entry;
    dmStatusTurnKeyRef.current = activeTurn.turnKey;
    setDmStatus({ state: 'evaluating', message: `Stockfish starting depth 0/${DECISION_EVALUATION_DEPTH}…` });
    setEngineAnalysisProgress(makeEngineProgressSnapshot(null, {
      turnKey: activeTurn.turnKey,
      originalFen: activeTurn.originalFen,
      studentColor: activeTurn.studentColor,
    }));
    entry.promise = coordinator.evaluate({
      fen: activeTurn.originalFen,
      depthLimit: DECISION_EVALUATION_DEPTH,
      evaluationRequestId: key,
      onProgress: (progress) => {
        entry.lastProgress = progress;
        setEngineAnalysisProgress(makeEngineProgressSnapshot(progress, {
          turnKey: activeTurn.turnKey,
          originalFen: activeTurn.originalFen,
          studentColor: activeTurn.studentColor,
        }));
        if (dmStatusTurnKeyRef.current === activeTurn.turnKey) {
          setDmStatus({ state: 'evaluating', message: `Stockfish root search depth ${progress.depth}/${DECISION_EVALUATION_DEPTH}…` });
        }
      },
    })
      .then((result) => {
        entry.status = 'complete';
        entry.result = result;
        setEngineAnalysisProgress(makeEngineProgressSnapshot(result?.info, {
          turnKey: activeTurn.turnKey,
          originalFen: activeTurn.originalFen,
          studentColor: activeTurn.studentColor,
          status: result?.ok && Number(result?.info?.depth) === DECISION_EVALUATION_DEPTH ? 'complete' : 'error',
          error: result?.error || null,
        }));
        if (dmStatusTurnKeyRef.current === activeTurn.turnKey) {
          if (result?.ok && Number(result?.info?.depth) === DECISION_EVALUATION_DEPTH) {
            setDmStatus({ state: 'complete', message: `Stockfish root search depth ${DECISION_EVALUATION_DEPTH}/${DECISION_EVALUATION_DEPTH} ready. Choose your move to score it.` });
          } else {
            setDmStatus({ state: 'error', message: `Stockfish root search did not complete depth ${DECISION_EVALUATION_DEPTH}${result?.error ? ` (${result.error})` : ''}.` });
          }
        }
        return result;
      })
      .catch(() => {});
  }, [trainingEnabled, activeTurn?.turnKey, activeTurn?.originalFen, activeTurn?.phase]);

  useEffect(() => {
    if (trainingGateRef) trainingGateRef.current = null;
  }, [trainingGateRef]);
  useEffect(() => () => {
    if (searchValidationTimerRef.current) clearTimeout(searchValidationTimerRef.current);
    searchValidationTimerRef.current = null;
    opportunityAnalysisEpochRef.current += 1;
    cancelOpportunityAnalysis();
  }, []);

  const markStale = (reason) => {
    setSyncOwner({ gameOwner: false, trainingOwner: false, stale: true, reason: reason || 'owner-mismatch' });
    setSyncStatus({ state: 'stale', message: 'Another device/session owns this training. Take over to continue.' });
  };

  const clearActiveTurnState = ({ notice = '' } = {}) => {
    clearSearchValidationTimer();
    opportunityAnalysisEpochRef.current += 1;
    cancelOpportunityAnalysis();
    if (trainingGateRef) trainingGateRef.current = null;
    if (decisionPrefetchRef.current?.status === 'searching') decisionCoordinatorRef.current?.cancelActive();
    decisionPrefetchRef.current = null;
    dmStatusTurnKeyRef.current = null;
    activeTurnRef.current = null;
    setActiveTurn(null);
    setSearchBatch(null);
    setDmIllegalAttempts(0);
    setDmStatus({ state: 'idle', message: '' });
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.IDLE, activeTurnKey: null, draft: null, updatedAt: Date.now() }));
    if (notice) setTrainingNotice(notice);
  };

  const discardIncompleteDraft = ({ reason = 'training-off', notice = '' } = {}) => {
    const hadDraft = !!activeTurn && isIncompleteSearchDraft(activeTurn.draft);
    if (!hadDraft) {
      clearActiveTurnState({ notice });
      if (user?.uid && localTrainingGameId && !currentRoom) discardLocalIncompleteSearch({ uid: user.uid, gameId: localTrainingGameId, trainingSessionId: trainingSessionIdRef.current, reason }).catch(() => {});
      if (user?.uid && currentRoom) discardRoomIncompleteSearch({ uid: user.uid, roomId: currentRoom, trainingSessionId: trainingSessionIdRef.current, reason }).catch(() => {});
      return { discarded: false };
    }
    const { draft } = discardIncompleteSearchDraft(activeTurn.draft, { at: Date.now(), reason });
    setTrainingState((prev) => ({ ...prev, discardedDraft: draft, draft: null, phase: PLAY_TRAINING_PHASE.IDLE, activeTurnKey: null, updatedAt: Date.now() }));
    clearActiveTurnState({ notice: notice || 'Incomplete Opportunity Search discarded.' });
    if (user?.uid && localTrainingGameId && !currentRoom) discardLocalIncompleteSearch({ uid: user.uid, gameId: localTrainingGameId, trainingSessionId: trainingSessionIdRef.current, reason }).catch(() => {});
    if (user?.uid && currentRoom) discardRoomIncompleteSearch({ uid: user.uid, roomId: currentRoom, trainingSessionId: trainingSessionIdRef.current, reason }).catch(() => {});
    return { discarded: true, draft };
  };

  const resetTrainingForNewGame = ({ fenLoadedStart = false, keepIdentity = false } = {}) => {
    localOwnerEpochRef.current += 1;
    if (!currentRoom && user?.uid) {
      const persistedGameId = readLocalTrainingGameId(user.uid);
      if (persistedGameId && persistedGameId !== localTrainingGameId) {
        localTrainingGameIdentityRef.current = { uid: user.uid, gameId: persistedGameId, generation: localTrainingGameIdentityRef.current.generation };
        setLocalTrainingGameId(persistedGameId);
      }
    }
    autoScoreEpochRef.current += 1;
    autoScoreTurnKeysRef.current = new Set();
    autoScoreRequestsRef.current.clear();
    decisionCoordinatorRef.current?.cancelActive();
    activationRef.current = createInitialActivationState({ fenLoaded: !!fenLoadedStart });
    fenLoadedStartRef.current = !!fenLoadedStart;
    prevMoveCountRef.current = 0;
    appliedMoveCountRef.current = 0;
    completedTurnKeysRef.current = new Set();
    setLastCompletedTurn(null);
    completedTurnRecordsRef.current = [];
    setCompletedTurnRecords([]);
    setGameSummary(null);
    setSyncOwner({ gameOwner: true, trainingOwner: true, stale: false, reason: null });
    setSyncStatus({ state: 'idle', message: '' });
    if (!keepIdentity) {
      gameSessionIdRef.current = createGameSessionId();
      trainingSessionIdRef.current = createTrainingOwnerSessionId();
    }
    clearActiveTurnState();
  };

  const startNewLocalTrainingGame = ({ fenLoadedStart = false, gameId = null, finalizePrevious = false, fallbackGame = null } = {}) => {
    const id = gameId || `ltg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const previousGameId = readLocalTrainingGameId(user?.uid);
    const previousIdentity = localTrainingGameIdentityRef.current;
    const previousGameSessionId = gameSessionIdRef.current;
    const previousTrainingSessionId = trainingSessionIdRef.current;
    const isNewCreation = !gameId;
    const claimIntent = isNewCreation && (finalizePrevious || !previousGameId) ? 'new-game' : 'resume';
    const newGameClaim = claimIntent === 'new-game' ? {
      intent: 'new-game', expectedPreviousGameId: previousGameId || null,
      ...(finalizePrevious && previousGameId ? { previousGameSessionId, previousTrainingSessionId,
        ...(previousIdentity?.generation ? { expectedPreviousGeneration: previousIdentity.generation } : {}),
        ...(fallbackGame ? { fallbackGame } : {}) } : {})
    } : null;
    pendingNewLocalGameClaimRef.current = newGameClaim ? { gameId: id, ...newGameClaim } : null;
    localTrainingGameIdentityRef.current = { uid: user?.uid || null, gameId: id, generation: null };
try {
        if (user?.uid) {
          localStorage.setItem(`iq4u_play_saved_game_id_${user.uid}`, id);
          localStorage.setItem(`iq4u_play_saved_game_ply_${user.uid}`, "0");
          localStorage.setItem(`iq4u_play_saved_game_started_${user.uid}`, String(Date.now()));
          localStorage.removeItem(`iq4u_play_saved_game_ended_${user.uid}`);
          // A legitimate new game supersedes any obsolete retirement marker so it
          // cannot block the fresh authoritative game.
          if (isNewCreation) localStorage.removeItem(`iq4u_play_retired_game_id_${user.uid}`);
        }
      } catch {}
    setLocalTrainingGameId(id);
    resetTrainingForNewGame({ fenLoadedStart, keepIdentity: !!gameId });
    return id;
  };

  // Ensure local game identity for non-room contexts.
  useEffect(() => {
    if (currentRoom) return;
    // React StrictMode replays mount effects in development. The first call
    // sets the identity ref synchronously; consult it before creating a second
    // identity from the same render's stale empty state closure.
    if (!localTrainingGameId && localTrainingGameIdentityRef.current.gameId) {
      setLocalTrainingGameId(localTrainingGameIdentityRef.current.gameId);
      return;
    }
    if (!localTrainingGameId) startNewLocalTrainingGame({ fenLoadedStart: false });
  }, [currentRoom, localTrainingGameId]);

  useEffect(() => {
    if (!user?.uid || currentRoom || !localTrainingGameId) return;
    let cancelled = false;
    let stopSession = null;
    const effectToken = {};
    const effectKey = `${user.uid}:${localTrainingGameId}:${gameSessionIdRef.current}:${trainingSessionIdRef.current}`;
    localGameSessionEffectRef.current = { key: effectKey, token: effectToken };
    const pendingClaim = pendingNewLocalGameClaimRef.current?.gameId === localTrainingGameId
      ? pendingNewLocalGameClaimRef.current : null;
    const isBeingExplicitlyReplaced = () => {
      const replacement = pendingNewLocalGameClaimRef.current;
      return replacement?.intent === 'new-game' && replacement.expectedPreviousGameId === localTrainingGameId;
    };
    startLocalTrainingGameActivitySession({ uid: user.uid, gameId: localTrainingGameId,
      gameSessionId: gameSessionIdRef.current, trainingSessionId: trainingSessionIdRef.current,
      ...(pendingClaim ? pendingClaim : {}) }).then((session) => {
      if (pendingNewLocalGameClaimRef.current?.gameId === localTrainingGameId) pendingNewLocalGameClaimRef.current = null;
      if (localTrainingGameIdentityRef.current.gameId === localTrainingGameId) {
        localTrainingGameIdentityRef.current = { ...localTrainingGameIdentityRef.current,
          generation: session?.record?.meta?.retentionGeneration || null };
      }
      if (cancelled) {
        const replacementOwnsSameSession = localGameSessionEffectRef.current?.key === effectKey
          && localGameSessionEffectRef.current?.token !== effectToken;
        session?.stop?.({ release: !replacementOwnsSameSession && !isBeingExplicitlyReplaced() });
      }
      else stopSession = session?.stop || null;
    }).catch((error) => {
      if (!cancelled && error?.code === 'functions/failed-precondition') {
        setSyncOwner({ gameOwner: false, trainingOwner: false, stale: true, reason: 'resume-requires-takeover' });
        setSyncStatus({ state: 'restored-stale', message: 'This saved game is open in another session. Take over to continue.' });
      }
    });
    return () => {
      cancelled = true;
      if (localGameSessionEffectRef.current?.token === effectToken) localGameSessionEffectRef.current = null;
      try { stopSession?.({ release: !isBeingExplicitlyReplaced() }); } catch {}
    };
  }, [user?.uid, currentRoom, localTrainingGameId, localSessionEpoch]);

  // Reset local context on room change.
  useEffect(() => {
    const roomKey = currentRoom || null;
    if (previousTrainingRoomRef.current === roomKey) return;
    previousTrainingRoomRef.current = roomKey;
    restoreAttemptRef.current = { key: '', done: false };
    resetTrainingForNewGame({ fenLoadedStart: false, keepIdentity: false });
  }, [currentRoom]);

  // Activation counter advancement from observed move history growth.
  useEffect(() => {
    const count = Array.isArray(moveHistory) ? moveHistory.length : 0;
    if (count < prevMoveCountRef.current) {
      // Undo/reset/new position invalidates in-progress turn context.
      prevMoveCountRef.current = count;
      appliedMoveCountRef.current = count;
      activationRef.current = createInitialActivationState({ fenLoaded: fenLoadedStartRef.current && count === 0 });
      discardIncompleteDraft({ reason: 'position-context-changed', notice: 'Training turn reset because the position changed.' });
      const previousRecords = completedTurnRecordsRef.current || [];
      const retainedRecords = previousRecords.filter((record) => {
        const ply = getCompletedTurnPly(record);
        return ply == null || ply < count;
      });
      if (retainedRecords.length !== previousRecords.length) {
        const retainedKeys = new Set(retainedRecords.map((record) => record?.turnKey).filter(Boolean));
        const removedRecords = previousRecords.filter((record) => record?.turnKey && !retainedKeys.has(record.turnKey));
        for (const record of removedRecords) {
          autoScoreTurnKeysRef.current.delete(record.turnKey);
          autoScoreRequestsRef.current.delete(record.turnKey);
        }
        completedTurnRecordsRef.current = retainedRecords;
        completedTurnKeysRef.current = new Set(retainedRecords.map((record) => record?.turnKey).filter(Boolean));
        setCompletedTurnRecords(retainedRecords);
        setLastCompletedTurn(retainedRecords.reduce((latest, record) => (
          !latest || Number(record?.completedAt || record?.savedAt || 0) >= Number(latest?.completedAt || latest?.savedAt || 0)
            ? record
            : latest
        ), null));
        const nextSummary = computeGameSummary(retainedRecords);
        setGameSummary(nextSummary);
        setTrainingState((previous) => ({
          ...previous,
          completedTurnKeys: Array.from(completedTurnKeysRef.current),
          updatedAt: Date.now(),
        }));
        if (currentRoom && user?.uid && !syncOwner.stale) {
          saveRoomTrainingState({
            uid: user.uid,
            roomId: currentRoom,
            trainingState: {
              ...trainingState,
              completedTurnKeys: Array.from(completedTurnKeysRef.current),
              completedTurns: Object.fromEntries(retainedRecords.map((record) => [encodeURIComponent(String(record.turnKey)), record]).filter(([key]) => !!key)),
              summary: nextSummary,
            },
            trainingSessionId: trainingSessionIdRef.current,
          }).then((result) => {
            if (!result?.ok) setSyncStatus({ state: 'error', message: `Could not save undone move scores (${result?.reason || result?.errorCode || 'unknown error'}).` });
          }).catch(() => setSyncStatus({ state: 'error', message: 'Could not save undone move scores.' }));
        } else if (!currentRoom) {
          persistLocalMoveScoreCache(user?.uid, localTrainingGameId, retainedRecords, { allowClear: true });
          persistLocalSnapshot({ reason: 'undo-score-prune' }).catch(() => {});
        }
      }
      return;
    }
    for (let i = prevMoveCountRef.current; i < count; i++) {
      const move = moveHistory[i];
      const san = move?.san || '';
      const moverColor = i % 2 === 0 ? 'white' : 'black';
      // Heuristic for PGN/SAN from history; fallback keeps additive safety.
      activationRef.current = advanceActivationOnMove(activationRef.current, { moverColor, studentColor });
      if (san && studentColor && moverColor === studentColor) {
        // student move count is tracked by activation helper; keep reference in sync only.
      }
    }
    prevMoveCountRef.current = count;
  }, [moveHistory, studentColor]);


  const persistLocalSnapshot = async ({ reason = 'update', gameId: targetGameId = localTrainingGameId, allowStaleOwner = false } = {}) => {
    if (!user?.uid || currentRoom || !targetGameId) return { ok: false, reason: 'not-local' };
    persistLocalMoveScoreCache(user.uid, targetGameId, completedTurnRecordsRef.current);
    if (syncOwner.stale && !allowStaleOwner) return { ok: false, reason: 'stale-owner' };
    const saveEpoch = localOwnerEpochRef.current;
    const saveGameSessionId = gameSessionIdRef.current;
    const saveTrainingSessionId = trainingSessionIdRef.current;
    const fen = chessRef?.current?.fen?.() || DEFAULT_FEN;
    const gameState = {
      fen,
      moveHistory: Array.isArray(moveHistory) ? moveHistory : [],
      notation: Array.isArray(notation) ? notation : [],
      orientation: orientation || 'white',
      selectedMoveIndex: Number.isFinite(selectedMoveIndex) ? selectedMoveIndex : -1,
      drawings: Array.isArray(drawingsRef?.current) ? drawingsRef.current : [],
      redo: [],
      clockState: clockState ? { status: clockState.status || null, activeColor: clockState.activeColor || null, whiteMs: Number(clockState.whiteMs || 0), blackMs: Number(clockState.blackMs || 0), startedAt: clockState.startedAt || null, revision: clockState.revision || 0, startedBy: clockState.startedBy || null } : null,
      clockMinutesInput: clockMinutesInput || '',
      aiMode: aiMode || 'none',
      aiHumanColor: aiHumanColor || 'white',
      trainingEnabled: !!trainingEnabled,
      trainingLevel: trainingLevel || 3,
      status: gameEnded ? 'ended' : 'active',
      activation: activationRef.current,
      fenLoadedStart: !!fenLoadedStartRef.current,
      saveReason: reason,
    };
    const snapshotTraining = {
      enabled: !!trainingEnabled,
      level: trainingLevel || 1,
      config: { ...(trainingState.config || {}), enabled: !!trainingEnabled, level: trainingLevel || 1, trainingColor, opportunityValidationEnabled },
      state: { ...trainingState, activation: activationRef.current, completedTurnKeys: Array.from(completedTurnKeysRef.current), activeTurnKey: activeTurn?.turnKey || null, draft: activeTurn?.draft || trainingState?.draft || null, phase: activeTurn?.phase || trainingState?.phase || PLAY_TRAINING_PHASE.IDLE },
      completedTurns: Object.fromEntries((completedTurnRecordsRef.current || [])
        .filter((record) => !!record?.turnKey)
        .map((record) => [encodeURIComponent(String(record.turnKey)), record])),
      summary: gameSummary,
    };
    try {
      const res = await saveLocalTrainingGameSnapshot({ uid: user.uid, gameId: targetGameId, mode: aiMode === 'vs' ? 'ai' : 'local', startingFen: fenLoadedStartRef.current ? fen : DEFAULT_FEN, gameState, trainingState: snapshotTraining, gameSessionId: saveGameSessionId, trainingSessionId: saveTrainingSessionId });
      if (saveEpoch !== localOwnerEpochRef.current
        || saveGameSessionId !== gameSessionIdRef.current
        || saveTrainingSessionId !== trainingSessionIdRef.current) {
        return { ...res, ignored: true, reason: res?.reason || 'superseded-owner-session' };
      }
      if (res?.stale) markStale(res.reason);
      else if (res?.ok) setSyncStatus({ state: 'saved', message: 'Training/game saved.' });
      return res;
    } catch {
      if (saveEpoch !== localOwnerEpochRef.current
        || saveGameSessionId !== gameSessionIdRef.current
        || saveTrainingSessionId !== trainingSessionIdRef.current) {
        return { ok: false, ignored: true, reason: 'superseded-owner-session' };
      }
      setSyncStatus({ state: 'error', message: 'Could not save training right now.' });
      return { ok: false, reason: 'save-error' };
    }
  };

  const scheduleLocalSave = (reason) => {
    if (!user?.uid || currentRoom || !localTrainingGameId) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => { persistLocalSnapshot({ reason }).catch(() => {}); }, 1200);
  };
  useEffect(() => () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); }, []);
  useEffect(() => {
    if (!user?.uid || currentRoom || !localTrainingGameId) return;
    persistLocalMoveScoreCache(user.uid, localTrainingGameId, completedTurnRecords);
    scheduleLocalSave('state-change');
  }, [user?.uid, currentRoom, localTrainingGameId, moveHistory, notation, trainingEnabled, trainingLevel, trainingColor, opportunityValidationEnabled, activeTurn?.turnKey, activeTurn?.phase, activeTurn?.draft?.revision, completedTurnRecords, clockState?.status, clockState?.activeColor, gameEnded, aiMode, aiHumanColor, orientation]);

  useEffect(() => {
    if (!user?.uid || currentRoom) return;
    const key = user.uid + ':local';
    if (restoreAttemptRef.current.key === key && restoreAttemptRef.current.done) return;
    restoreAttemptRef.current = { key, done: false };
    let cancelled = false;
    (async () => {
      try {
        const preferredGameId = readLocalTrainingGameId(user.uid);
        // Server-authoritative current game first. Browser storage is only a
        // restoration hint and must not override a verified newer server game.
        let loaded = await loadLocalTrainingGame({ uid: user.uid });
        if (!loaded?.ok || !loaded.snapshot) {
          loaded = preferredGameId
            ? await loadLocalTrainingGame({ uid: user.uid, gameId: preferredGameId })
            : { ok: false, reason: 'no-local-game' };
          if ((!loaded?.ok || !loaded.snapshot) && preferredGameId) {
            loaded = await loadLocalTrainingGame({ uid: user.uid });
          }
        }
        if (cancelled) return;
        if (loaded?.reason === 'abandoned') {
          try { localStorage.removeItem(`iq4u_play_saved_game_id_${user.uid}`); localStorage.removeItem(`iq4u_play_saved_game_started_${user.uid}`); } catch {}
          startNewLocalTrainingGame({ fenLoadedStart: false });
          return;
        }
        if (!loaded?.ok || !loaded.snapshot) {
          const cachedGameId = loaded?.gameId || preferredGameId;
          const cachedScores = readLocalMoveScoreCache(user.uid, cachedGameId);
          let restoredScores = cachedScores.records;
          if (!cachedScores.authoritative && cachedGameId) {
            try {
              const mirroredScores = await loadPlayTrainingMirrorScores({ uid: user.uid, gameId: cachedGameId });
              let savedHistory = [];
              try {
                const boardSnapshot = JSON.parse(localStorage.getItem(`iq4u_play_fen_${user.uid}`) || 'null');
                savedHistory = Array.isArray(boardSnapshot?.moveHistory) ? boardSnapshot.moveHistory : [];
              } catch {}
              restoredScores = mergeMirroredMoveScores(restoredScores, mirroredScores, savedHistory, cachedGameId, trainingColor);
            } catch {}
          }
          if (!cachedScores.found && !restoredScores.length) return;
          restoreAttemptRef.current.done = true;
          if (cachedGameId) {
            localTrainingGameIdentityRef.current = { uid: user.uid, gameId: cachedGameId, generation: null };
            setLocalTrainingGameId(cachedGameId);
          }
          persistLocalMoveScoreCache(user.uid, cachedGameId, restoredScores);
          completedTurnKeysRef.current = new Set(restoredScores.map((record) => record.turnKey).filter(Boolean));
          completedTurnRecordsRef.current = restoredScores;
          setCompletedTurnRecords(restoredScores);
          setLastCompletedTurn(restoredScores[restoredScores.length - 1] || null);
          setGameSummary(computeGameSummary(restoredScores));
          return;
        }
        const snap = loaded.snapshot; const game = snap.game || snap.gameState || {}; const training = snap.training || {};
        const restoredTrainingColor = training.config?.trainingColor ?? training.state?.config?.trainingColor ?? trainingColor;
        const liveCount = Array.isArray(moveHistory) ? moveHistory.length : 0; const liveFen = chessRef?.current?.fen?.();
        const liveGamePresent = liveCount > 0 || (liveFen && liveFen !== DEFAULT_FEN);
        const gameId = loaded.gameId || snap.gameId; if (!gameId) return;
        restoreAttemptRef.current.done = true;
        try {
          const previousSavedGameId = localStorage.getItem(`iq4u_play_saved_game_id_${user.uid}`);
          localStorage.setItem(`iq4u_play_saved_game_id_${user.uid}`, gameId);
          localStorage.setItem(`iq4u_play_saved_game_ply_${user.uid}`, String(Array.isArray(game.moveHistory) ? game.moveHistory.length : 0));
          if (previousSavedGameId !== gameId) {
            localStorage.setItem(`iq4u_play_saved_game_started_${user.uid}`, String(Number(game.startedAt) > 0 ? Number(game.startedAt) : Date.now()));
          }
        } catch {}
        localTrainingGameIdentityRef.current = { uid: user.uid, gameId, generation: snap.meta?.retentionGeneration || null };
        setLocalTrainingGameId(gameId);
        fenLoadedStartRef.current = !!game.fenLoadedStart;
        activationRef.current = game.activation && typeof game.activation === 'object' ? game.activation : createInitialActivationState({ fenLoaded: !!game.fenLoadedStart });
        let records = Object.values(training.completedTurns || {}).filter(Boolean);
        const cachedScores = readLocalMoveScoreCache(user.uid, gameId);
        if (cachedScores.authoritative) {
          const cachedByTurnKey = new Map(cachedScores.records.map((record) => [record.turnKey, record]));
          records = records.filter((record) => !record?.isAutomaticScore || cachedByTurnKey.has(record.turnKey));
          const restoredByTurnKey = new Map(records.map((record) => [record.turnKey, record]));
          for (const cachedRecord of cachedScores.records) {
            const remoteRecord = restoredByTurnKey.get(cachedRecord.turnKey);
            if (!remoteRecord) {
              restoredByTurnKey.set(cachedRecord.turnKey, cachedRecord);
              continue;
            }
            const cachedDecision = cachedRecord.decision || {};
            const remoteDecision = remoteRecord.decision || {};
            restoredByTurnKey.set(cachedRecord.turnKey, {
              ...cachedRecord,
              ...remoteRecord,
              decision: {
                ...cachedDecision,
                ...remoteDecision,
                winningAccuracyCpl: Number.isFinite(remoteDecision.winningAccuracyCpl)
                  ? remoteDecision.winningAccuracyCpl
                  : cachedDecision.winningAccuracyCpl,
                qualityTag: remoteDecision.qualityTag || cachedDecision.qualityTag || null,
              },
            });
          }
          records = Array.from(restoredByTurnKey.values());
        } else {
          try {
            const mirroredScores = await loadPlayTrainingMirrorScores({ uid: user.uid, gameId });
            if (cancelled) return;
            const history = Array.isArray(game.moveHistory) ? game.moveHistory : [];
            records = mergeMirroredMoveScores(records, mirroredScores, history, gameId, restoredTrainingColor);
          } catch {}
        }
        records.sort((a,b)=>(a.completedAt||0)-(b.completedAt||0));
        persistLocalMoveScoreCache(user.uid, gameId, records);
        completedTurnKeysRef.current = new Set(records.map((r) => r.turnKey).filter(Boolean));
        completedTurnRecordsRef.current = records;
        setCompletedTurnRecords(records); setLastCompletedTurn(records[records.length - 1] || null); setGameSummary(training.summary || computeGameSummary(records));
        let savedTrainingEnabled = null;
        try {
          const storedPreference = localStorage.getItem(trainingEnabledStorageKey(user.uid));
          if (storedPreference != null) savedTrainingEnabled = storedPreference === 'true';
        } catch {}
        const snapshotTrainingEnabled = typeof training.enabled === 'boolean'
          ? training.enabled
          : typeof game.trainingEnabled === 'boolean'
            ? game.trainingEnabled
            : typeof training.state?.config?.enabled === 'boolean'
              ? training.state.config.enabled
              : false;
        const restoredTrainingEnabled = savedTrainingEnabled ?? snapshotTrainingEnabled;
        if (savedTrainingEnabled == null) {
          try { localStorage.setItem(trainingEnabledStorageKey(user.uid), String(restoredTrainingEnabled)); } catch {}
        }
        setTrainingEnabledState(restoredTrainingEnabled);
        setTrainingLevel(Number(training.level) || 3);
        if (restoredTrainingColor === 'white' || restoredTrainingColor === 'black') setTrainingColorState(restoredTrainingColor);
        const savedValidationSetting = training.config?.opportunityValidationEnabled ?? training.state?.config?.opportunityValidationEnabled;
        const restoredValidationSetting = savedValidationSetting;
        if (typeof restoredValidationSetting === 'boolean') setOpportunityValidationEnabledState(restoredValidationSetting);
        setTrainingState(training.state && typeof training.state === 'object'
          ? {
              ...training.state,
              phase: PLAY_TRAINING_PHASE.IDLE,
              activeTurnKey: null,
              draft: null,
              config: { ...(training.state.config || {}), enabled: restoredTrainingEnabled },
            }
          : createInitialTrainingState({ enabled: restoredTrainingEnabled, level: Number(training.level) || 3 }));
        const fen = typeof game.fen === 'string' && game.fen ? game.fen : DEFAULT_FEN;
        let cachedWorkflow = null;
        try { cachedWorkflow = JSON.parse(localStorage.getItem(trainingDraftStorageKey(user?.uid, gameId)) || 'null'); } catch {}
        const cachedTurn = cachedWorkflow?.activeTurn;
        const cachedTurnIsRestorable = restoredTrainingEnabled
          && (!liveGamePresent || liveFen === fen)
          && cachedTurn?.draft
          && cachedTurn.originalFen === fen
          && ![PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(cachedTurn.phase);
        const savedDraft = cachedTurnIsRestorable ? cachedTurn.draft : training.state?.draft;
        const restoreSearchDraft = restoredTrainingEnabled
          && (isIncompleteSearchDraft(savedDraft) || (savedDraft?.searchStatus === 'finalized' && cachedTurnIsRestorable))
          && savedDraft.originalFen === fen
          && !!savedDraft.turnKey;
        if (restoreSearchDraft) {
          const restoredStudentDetectionEnabled = opportunityDetectionEnabledRef.current && (restoredValidationSetting ?? true);
          const restoredPhase = cachedTurnIsRestorable
            ? (cachedTurn.phase === PLAY_TRAINING_PHASE.EVALUATING ? PLAY_TRAINING_PHASE.DECISION : cachedTurn.phase)
            : PLAY_TRAINING_PHASE.SEARCH;
          setActiveTurn({
            ...(cachedTurnIsRestorable ? cachedTurn : {}),
            ...buildTrainingTurnContext({
              originalFen: savedDraft.originalFen,
              studentColor: savedDraft.studentColor,
              level: savedDraft.level,
              topicIds: savedDraft.topicIds,
              game: savedDraft.game,
              ply: savedDraft.ply,
              createdAt: savedDraft.createdAt,
            }),
            turnKey: savedDraft.turnKey,
            draft: savedDraft,
            phase: restoredPhase,
            opportunityValidationEnabled: restoredValidationSetting ?? true,
            studentOpportunityDetectionEnabled: restoredStudentDetectionEnabled,
            searchAnalysis: restoredStudentDetectionEnabled ? cachedTurn?.searchAnalysis || null : null,
            searchAccuracy: restoredStudentDetectionEnabled ? cachedTurn?.searchAccuracy || null : null,
            missedOpportunities: restoredStudentDetectionEnabled ? cachedTurn?.missedOpportunities || [] : [],
            missedAnalysisAvailable: restoredStudentDetectionEnabled && !!cachedTurn?.missedAnalysisAvailable,
          });
          setSearchBatch(restoredStudentDetectionEnabled
            ? (cachedTurnIsRestorable ? cachedWorkflow.searchBatch || null : null)
            : restoredPhase === PLAY_TRAINING_PHASE.SEARCH
              ? null
              : buildManualSubmissionBatch(savedDraft?.submissions || []));
        } else {
          setActiveTurn(null);
          setSearchBatch(null);
        }
        setDmIllegalAttempts(0); setDmStatus({ state: 'idle', message: '' });
        if (!liveGamePresent) {
          try { chessRef?.current?.load?.(fen); } catch {}
          try { if (typeof setAiMode === 'function' && game.aiMode) setAiMode(game.aiMode); } catch {}
          try { if (typeof setAiHumanColor === 'function' && game.aiHumanColor) setAiHumanColor(game.aiHumanColor); } catch {}
          try { if (typeof setOrientation === 'function' && (game.orientation === 'white' || game.orientation === 'black')) setOrientation(game.orientation); } catch {}
          try { if (typeof setClockState === 'function' && game.clockState) setClockState(game.clockState); } catch {}
          try { if (typeof setClockMinutesInput === 'function' && typeof game.clockMinutesInput === 'string') setClockMinutesInput(game.clockMinutesInput); } catch {}
          try { if (drawingsRef && Array.isArray(game.drawings)) drawingsRef.current = game.drawings; } catch {}
          try { if (groundRef?.current && Array.isArray(game.drawings)) groundRef.current.set({ drawable: { shapes: game.drawings } }); } catch {}
          try { if (typeof updateNotation === 'function') updateNotation(); } catch {}
          try { if (typeof updateGround === 'function') updateGround(); } catch {}
          try { if (typeof setSelectedMoveIndex === 'function') setSelectedMoveIndex(Number.isFinite(game.selectedMoveIndex) ? game.selectedMoveIndex : -1); } catch {}
          if (game.aiMode === 'vs' && typeof triggerAiMoveSoon === 'function') { try { triggerAiMoveSoon(); } catch {} }
        }
        setSyncOwner({ gameOwner: false, trainingOwner: false, stale: true, reason: 'restored-needs-takeover' });
        setSyncStatus({ state: 'restored-stale', message: 'Restored saved game. Take over to continue saving on this device.' });
      } catch {
        if (cancelled || !user?.uid) return;
        const cachedGameId = readLocalTrainingGameId(user.uid);
        const cachedScores = readLocalMoveScoreCache(user.uid, cachedGameId);
        let restoredScores = cachedScores.records;
        if (!cachedScores.authoritative && cachedGameId) {
          try {
            const mirroredScores = await loadPlayTrainingMirrorScores({ uid: user.uid, gameId: cachedGameId });
            let savedHistory = [];
            try {
              const boardSnapshot = JSON.parse(localStorage.getItem(`iq4u_play_fen_${user.uid}`) || 'null');
              savedHistory = Array.isArray(boardSnapshot?.moveHistory) ? boardSnapshot.moveHistory : [];
            } catch {}
            restoredScores = mergeMirroredMoveScores(restoredScores, mirroredScores, savedHistory, cachedGameId);
          } catch {}
        }
        if (!cachedScores.found && !restoredScores.length) return;
        restoreAttemptRef.current.done = true;
        if (cachedGameId) {
          localTrainingGameIdentityRef.current = { uid: user.uid, gameId: cachedGameId, generation: null };
          setLocalTrainingGameId(cachedGameId);
        }
        persistLocalMoveScoreCache(user.uid, cachedGameId, restoredScores);
        completedTurnKeysRef.current = new Set(restoredScores.map((record) => record.turnKey).filter(Boolean));
        completedTurnRecordsRef.current = restoredScores;
        setCompletedTurnRecords(restoredScores);
        setLastCompletedTurn(restoredScores[restoredScores.length - 1] || null);
        setGameSummary(computeGameSummary(restoredScores));
      }
    })();
    return () => { cancelled = true; };
  }, [user?.uid, currentRoom]);

  // Keep an immediate browser-local copy of the current workflow so a refresh
  // cannot outrun the debounced Firebase snapshot write.
  useEffect(() => {
    if (!user?.uid || currentRoom || !localTrainingGameId || !trainingEnabled) return;
    const key = trainingDraftStorageKey(user.uid, localTrainingGameId);
    if (localDraftRestoreRef.current === key) return;
    let cachedWorkflow = null;
    try { cachedWorkflow = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
    const cachedTurn = cachedWorkflow?.activeTurn;
    if (!cachedTurn?.draft || cachedTurn.originalFen !== currentFen || [PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(cachedTurn.phase)) return;
    localDraftRestoreRef.current = key;
    const studentDetectionEnabled = opportunityDetectionEnabledRef.current
      && isStudentOpportunityDetectionEnabled(cachedTurn);
    const restoredTurn = {
      ...cachedTurn,
      studentOpportunityDetectionEnabled: studentDetectionEnabled,
      searchAnalysis: studentDetectionEnabled ? cachedTurn.searchAnalysis || null : null,
      searchAccuracy: studentDetectionEnabled ? cachedTurn.searchAccuracy || null : null,
      missedOpportunities: studentDetectionEnabled ? cachedTurn.missedOpportunities || [] : [],
      missedAnalysisAvailable: studentDetectionEnabled && !!cachedTurn.missedAnalysisAvailable,
    };
    setActiveTurn(restoredTurn);
    setSearchBatch(studentDetectionEnabled
      ? (cachedWorkflow.searchBatch || null)
      : cachedTurn.phase === PLAY_TRAINING_PHASE.SEARCH
        ? null
        : buildManualSubmissionBatch(cachedTurn.draft.submissions || []));
    setTrainingState((prev) => ({ ...prev, phase: cachedTurn.phase || PLAY_TRAINING_PHASE.SEARCH, activeTurnKey: cachedTurn.turnKey, draft: cachedTurn.draft, updatedAt: Date.now() }));
  }, [user?.uid, currentRoom, localTrainingGameId, trainingEnabled, currentFen]);

  useEffect(() => {
    if (!user?.uid || currentRoom || !localTrainingGameId) return;
    const key = trainingDraftStorageKey(user.uid, localTrainingGameId);
    if (!activeTurn) return;
    if (!trainingEnabled || [PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(activeTurn.phase)) {
      try { localStorage.removeItem(key); } catch {}
      return;
    }
    try { localStorage.setItem(key, JSON.stringify({ activeTurn, searchBatch })); } catch {}
  }, [user?.uid, currentRoom, localTrainingGameId, trainingEnabled, activeTurn, searchBatch]);

  const takeOverTrainingOwnership = async () => {
    if (!user?.uid || currentRoom || !localTrainingGameId) return { ok: false, reason: 'not-local' };
    if (takeoverPendingRef.current) return { ok: false, reason: 'takeover-in-progress' };
    const retiredMarkerKey = `iq4u_play_retired_game_id_${user.uid}`;
    // Never hard-block Take Over on a local marker: always revalidate against the
    // server so a legitimate active/current game recovers and an obsolete marker
    // cannot suppress a legitimate recovery. The marker is advisory UI state only.
    takeoverPendingRef.current = true;
    setTakeoverPending(true);
    setSyncStatus({ state: 'taking-over', message: 'Taking over training ownership…' });
    if (pendingNewLocalGameClaimRef.current?.gameId === localTrainingGameId) {
      pendingNewLocalGameClaimRef.current = null;
    }
    localOwnerEpochRef.current += 1;
    gameSessionIdRef.current = createGameSessionId(); trainingSessionIdRef.current = createTrainingOwnerSessionId();
    try {
      const res = await takeOverLocalTrainingGame({ uid: user.uid, gameId: localTrainingGameId, gameSessionId: gameSessionIdRef.current, trainingSessionId: trainingSessionIdRef.current });
      if (res?.ok) {
        localTrainingGameIdentityRef.current = { uid: user.uid, gameId: localTrainingGameId,
          generation: res.snapshot?.meta?.retentionGeneration || localTrainingGameIdentityRef.current.generation || null };
        setLocalSessionEpoch((value) => value + 1);
        setSyncOwner({ gameOwner: true, trainingOwner: true, stale: false, reason: null });
        setSyncStatus({ state: 'owned', message: 'This device now owns the training game.' });
        // Verified recovery: clear any obsolete local retirement marker for this game.
        try { localStorage.removeItem(retiredMarkerKey); } catch {}
        scheduleLocalSave('takeover');
      }
      else setSyncStatus({ state: 'error', message: `Could not take over training ownership (${res?.reason || 'unknown result'}).` });
      return res;
    } catch (error) {
      const code = String(error?.code || 'unknown-error').replace(/^functions\//, '');
      const detail = String(error?.message || '').replace(/\s+/g, ' ').trim();
      const retiredLike = code === 'failed-precondition' && /retired|review-only/i.test(detail);
      const notCurrent = /no longer current/i.test(detail);
      if (retiredLike) {
        // Genuine server retirement/review-only. Record advisory marker for UI,
        // but Take Over always revalidates (no local early-return) and never
        // resurrects; a newer authoritative current game is recovered separately.
        try { localStorage.setItem(retiredMarkerKey, localTrainingGameId); } catch {}
        setSyncOwner({ gameOwner: false, trainingOwner: false, stale: true, reason: 'game-retired' });
        setSyncStatus({ state: 'error', message: 'This game was finalized or deleted. Start a new game, or take over again to revalidate.' });
        return { ok: false, reason: 'game-retired' };
      }
      // Never classify a transient / not-current / ownership / lock / generation /
      // network / auth error as retirement. Clear any stale marker for this id so
      // a legitimate current game is not permanently blocked; allow retry.
      try { localStorage.removeItem(retiredMarkerKey); } catch {}
      if (notCurrent) {
        setSyncStatus({ state: 'taking-over', message: 'Switching to your current active game…' });
        try {
          const current = await loadLocalTrainingGame({ uid: user.uid });
          const nextGid = current?.gameId || current?.snapshot?.meta?.gameId || null;
          if (nextGid && nextGid !== localTrainingGameId) {
            localTrainingGameIdentityRef.current = { uid: user.uid, gameId: nextGid,
              generation: current.snapshot?.meta?.retentionGeneration || null };
            try { localStorage.setItem(`iq4u_play_saved_game_id_${user.uid}`, nextGid); } catch {}
            setLocalTrainingGameId(nextGid);
            const retryRes = await takeOverLocalTrainingGame({ uid: user.uid, gameId: nextGid,
              gameSessionId: gameSessionIdRef.current, trainingSessionId: trainingSessionIdRef.current });
            if (retryRes?.ok) {
              localTrainingGameIdentityRef.current = { uid: user.uid, gameId: nextGid,
                generation: retryRes.snapshot?.meta?.retentionGeneration || localTrainingGameIdentityRef.current.generation || null };
              setLocalSessionEpoch((value) => value + 1);
              setSyncOwner({ gameOwner: true, trainingOwner: true, stale: false, reason: null });
              setSyncStatus({ state: 'owned', message: 'This device now owns the training game.' });
              try { localStorage.removeItem(retiredMarkerKey); } catch {}
              scheduleLocalSave('takeover');
              return retryRes;
            }
          }
        } catch {}
        setSyncStatus({ state: 'error', message: 'This game is no longer current. Refresh to load your current game.' });
      } else {
        setSyncStatus({ state: 'error', message: `Connection or ownership issue (${code}). Retry may recover your game.` });
      }
      return { ok: false, reason: error?.code || 'takeover-error' };
    } finally {
      takeoverPendingRef.current = false;
      setTakeoverPending(false);
    }
  };

  // Start/refresh eligible turn. Never mutates board.
  useEffect(() => {
    if (!trainingEnabled || trainingState.disqualified || gameEnded || !studentColor || !levelTopics.ok || !topicIds.length) return;
    if (activeTurn || syncOwner.stale) return; // do not auto-replace active workflow
    const fen = chessRef?.current?.fen?.();
    if (!fen) return;
    const fenTurnColor = sideToMove(fen);
    const activation = activationRef.current;
    const eligibility = isTrainingEligibleTurn({
      trainingEnabled,
      activation: { ...activation, fenLoadedStart: true },
      fenTurnColor,
      studentColor,
      hasFreshTurnContext: true,
    });
    if (!eligibility.eligible) return;
    const ply = Array.isArray(moveHistory) ? moveHistory.length : 0;
    const turnKey = buildTurnKey({ game: currentGame, ply, originalFen: fen });
    if (completedTurnKeysRef.current.has(turnKey)) return;
    const ctx = buildTrainingTurnContext({ originalFen: fen, studentColor, level: trainingLevel, topicIds, game: currentGame, ply });
    const draft = createSearchDraft({ ...ctx, turnKey });
    const nextTurn = {
      ...ctx,
      turnKey,
      draft,
      phase: PLAY_TRAINING_PHASE.SEARCH,
      opportunityValidationEnabled,
      studentOpportunityDetectionEnabled: opportunityDetectionEnabled && opportunityValidationEnabled,
    };
    setActiveTurn(nextTurn);
    dmStatusTurnKeyRef.current = turnKey;
    setSearchBatch(null);
    setDmIllegalAttempts(0);
    setDmStatus({ state: 'idle', message: '' });
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.SEARCH, activeTurnKey: turnKey, draft, activation, updatedAt: Date.now() }));
    setTrainingNotice('Move submission started for this position.');
  }, [trainingEnabled, trainingState.disqualified, gameEnded, studentColor, levelTopics.ok, topicIds, activeTurn, moveHistory, currentFen, currentGame, trainingLevel, chessRef, opportunityValidationEnabled, opportunityDetectionEnabled]);

  useEffect(() => {
    const turn = activeTurn;
    const activePhase = [PLAY_TRAINING_PHASE.SEARCH, PLAY_TRAINING_PHASE.SEARCH_RESULTS, PLAY_TRAINING_PHASE.DECISION].includes(turn?.phase);
    if (!trainingEnabled || !turn || !activePhase
      || !opportunityDetectionEnabled
      || !opportunityDetectionEnabledRef.current
      || !isStudentOpportunityDetectionEnabled(turn)
      || turn.searchAnalysis) return;

    const turnKey = turn.turnKey;
    const fen = turn.originalFen;
    const requestEpoch = ++opportunityAnalysisEpochRef.current;
    let cancelled = false;
    analyzePositionAsync({ fen, topics: levelTopics.topics || [], moveHistory })
      .then((analysis) => {
        const currentTurn = activeTurnRef.current;
        if (cancelled
          || requestEpoch !== opportunityAnalysisEpochRef.current
          || !opportunityDetectionEnabledRef.current
          || chessRef?.current?.fen?.() !== fen
          || !trainingEnabled
          || currentTurn?.turnKey !== turnKey
          || !isStudentOpportunityDetectionEnabled(currentTurn)) return;
        const submissions = currentTurn.draft?.submissions || [];
        const batch = validateSubmissionBatch({ fen, topics: levelTopics.topics || [], submissions, moveHistory, analysis });
        const accuracy = calculateSearchAccuracyForBatch(batch);
        const missedOpportunities = currentTurn.phase === PLAY_TRAINING_PHASE.SEARCH
          ? []
          : getMissedOpportunities(batch.analysis, submissions, levelTopics.topics || []);
        setSearchBatch(batch);
        setActiveTurn((previous) => previous?.turnKey === turnKey && isStudentOpportunityDetectionEnabled(previous)
          ? {
              ...previous,
              searchAnalysis: analysis,
              ...(accuracy ? { searchAccuracy: accuracy } : {}),
              ...(previous.phase !== PLAY_TRAINING_PHASE.SEARCH ? {
                missedOpportunities,
                missedAnalysisAvailable: !!analysis?.ok,
              } : {}),
            }
          : previous);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (requestEpoch === opportunityAnalysisEpochRef.current) opportunityAnalysisEpochRef.current += 1;
      cancelOpportunityAnalysis();
    };
  }, [trainingEnabled, activeTurn?.turnKey, activeTurn?.originalFen, activeTurn?.phase, activeTurn?.studentOpportunityDetectionEnabled, activeTurn?.opportunityValidationEnabled, opportunityDetectionEnabled, levelTopics.topics, moveHistory, chessRef]);

  // The completed turn remains visible while the opponent is to move. Once the
  // board returns to the selected side, clear that terminal turn so the normal
  // eligibility effect below can create a fresh search from opportunity one.
  useEffect(() => {
    if (!trainingEnabled || !activeTurn || activeTurn.phase !== PLAY_TRAINING_PHASE.COMPLETE) return;
    if (!currentFen || currentFen === activeTurn.originalFen || sideToMove(currentFen) !== studentColor) return;
    clearActiveTurnState({ notice: 'Your turn. Start with the first opportunity.' });
  }, [trainingEnabled, activeTurn, currentFen, studentColor]);

  // If board position diverges from active turn original FEN while in search/DM before execution, invalidate stale draft.
  useEffect(() => {
    if (!activeTurn) return;
    if (activeTurn.phase === PLAY_TRAINING_PHASE.COMPLETE || activeTurn.phase === PLAY_TRAINING_PHASE.EVALUATING) return;
    const fen = chessRef?.current?.fen?.();
    if (!fen || fen === activeTurn.originalFen) return;
    const ply = Array.isArray(moveHistory) ? moveHistory.length : 0;
    // Allow expected move-count change only after completed execution state is installed.
    if (ply !== appliedMoveCountRef.current && activeTurn.phase !== PLAY_TRAINING_PHASE.COMPLETE) {
      discardIncompleteDraft({ reason: 'position-changed', notice: 'Training turn cleared because the board position changed.' });
    }
  }, [currentFen, activeTurn, moveHistory, chessRef]);

  const scheduleSearchSubmissionValidation = ({ turnKey, revision } = {}) => {
    clearSearchValidationTimer();
    if (!opportunityDetectionEnabledRef.current) return;
    searchValidationTimerRef.current = setTimeout(() => {
      searchValidationTimerRef.current = null;
      const turn = activeTurnRef.current;
      if (!trainingEnabled || turn?.turnKey !== turnKey || turn?.phase !== PLAY_TRAINING_PHASE.SEARCH
        || turn?.draft?.revision !== revision || !turn?.draft || !turn.searchAnalysis
        || !opportunityDetectionEnabledRef.current || !isStudentOpportunityDetectionEnabled(turn)) return;

      const batch = validateSubmissionBatch({
        fen: turn.originalFen,
        topics: levelTopics.ok ? levelTopics.topics : [],
        submissions: turn.draft.submissions || [],
        moveHistory,
        analysis: turn.searchAnalysis,
      });
      const accuracy = calculateSearchAccuracyForBatch(batch);
      setSearchBatch(batch);
      setActiveTurn((previous) => previous?.turnKey === turnKey
        && previous?.phase === PLAY_TRAINING_PHASE.SEARCH
        && previous?.draft?.revision === revision
        ? { ...previous, ...(accuracy ? { searchAccuracy: accuracy } : {}) }
        : previous);
    }, 0);
  };

  const getGateDecision = ({ orig, dest, promotion = 'q', isRoom, boardConfig = false } = {}) => {
    if (!trainingEnabled) return { kind: 'allow' };
    const currentMover = sideToMove(chessRef?.current?.fen?.() || currentFen);
    if (currentMover !== studentColor) return { kind: 'allow' };
    if (syncOwner.stale) return { kind: 'block', reason: 'stale-owner', message: 'Take over this training session to continue.' };
    if (!activeTurn) return { kind: 'block', reason: 'training-turn-pending', message: 'Wait for the Decision Making panel to start your turn.' };
    if (activeTurn.studentColor && activeTurn.studentColor !== studentColor) return { kind: 'block', reason: 'training-color-mismatch' };
    if (activeTurn.phase === PLAY_TRAINING_PHASE.COMPLETE) return { kind: 'block', reason: 'training-turn-complete' };
    if (activeTurn.phase === PLAY_TRAINING_PHASE.DISQUALIFIED) return { kind: 'block', reason: 'training-disqualified' };
    if (activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH) {
      const studentDetectionEnabled = opportunityDetectionEnabledRef.current && isStudentOpportunityDetectionEnabled(activeTurn);
      if (!activeTurn.searchAnalysis && studentDetectionEnabled) {
        return { kind: 'block', reason: 'training-analysis-pending', message: 'Preparing move opportunities…' };
      }
      return {
        kind: 'capture-search',
        ...(boardConfig ? { allowFreeMoves: true } : {}),
        onCapture: () => {
          const currentTurn = activeTurnRef.current;
          if (!currentTurn?.draft || currentTurn.turnKey !== activeTurn.turnKey
            || currentTurn.phase !== PLAY_TRAINING_PHASE.SEARCH) return;
          const submission = captureSearchSubmission({
            originalFen: currentTurn.originalFen,
            topicId: currentTurn.draft.selectedTopicId || currentTurn.topicIds?.[0] || null,
            from: orig,
            to: dest,
            promotion,
            order: (currentTurn.draft.submissions?.length || 0) + 1,
          });
          if (!submission.chessLegal) {
            setTrainingNotice('Illegal Move');
            return;
          }
          const nextDraft = {
            ...currentTurn.draft,
            submissions: [...(currentTurn.draft.submissions || []), submission],
            updatedAt: Date.now(),
            revision: (Number(currentTurn.draft.revision) || 0) + 1,
          };
          const nextTurn = { ...currentTurn, draft: nextDraft };
          activeTurnRef.current = nextTurn;
          flushSync(() => setActiveTurn(nextTurn));
          const nextTrainingState = {
            ...trainingState,
            draft: nextDraft,
            phase: PLAY_TRAINING_PHASE.SEARCH,
            activeTurnKey: currentTurn.turnKey,
            updatedAt: Date.now(),
          };
          setTrainingState(nextTrainingState);
          if (currentRoom && user?.uid && !syncOwner.stale) {
            saveRoomTrainingState({
              uid: user.uid,
              roomId: currentRoom,
              trainingState: nextTrainingState,
              trainingSessionId: trainingSessionIdRef.current,
            }).then((result) => {
              if (!result?.ok) setSyncStatus({ state: 'error', message: `Could not save move submission (${result?.reason || result?.errorCode || 'unknown error'}).` });
            }).catch((error) => setSyncStatus({ state: 'error', message: `Could not save move submission (${error?.code || 'unknown error'}).` }));
          }
          if (opportunityDetectionEnabledRef.current && isStudentOpportunityDetectionEnabled(currentTurn) && currentTurn.searchAnalysis) {
            scheduleSearchSubmissionValidation({ turnKey: currentTurn.turnKey, revision: nextDraft.revision });
          }
          setTrainingNotice('Move added for review.');
        },
      };
    }
    if (activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH_RESULTS) {
      return { kind: 'block', reason: 'search-finalized', message: 'Finish Decision Making before making a move.' };
    }
    if (activeTurn.phase === PLAY_TRAINING_PHASE.DECISION || activeTurn.phase === PLAY_TRAINING_PHASE.EVALUATING || activeTurn.phase === 'dm-recovery') {
      return { kind: 'block', reason: 'dm-active', message: 'Choose a move in Decision Making, then press Done.' };
    }
    return { kind: 'allow' };
  };

  useEffect(() => {
    if (!trainingGateRef) return;
    trainingGateRef.current = trainingEnabled ? getGateDecision : null;
    try { updateGround?.(); } catch {}
    return () => {
      if (trainingGateRef?.current === getGateDecision) trainingGateRef.current = null;
    };
  }, [trainingGateRef, trainingEnabled, activeTurn, syncOwner.stale, studentColor, currentFen]);

  const setSelectedTopicId = (topicId) => {
    setActiveTurn((prev) => {
      if (!prev?.draft) return prev;
      const nextDraft = { ...prev.draft, selectedTopicId: topicId, updatedAt: Date.now() };
      setTrainingState((s) => ({ ...s, draft: nextDraft, updatedAt: Date.now() }));
      return { ...prev, draft: nextDraft };
    });
  };

  const removeSearchSubmissions = (submissionIds, notice = 'Move removed.') => {
    const ids = new Set((Array.isArray(submissionIds) ? submissionIds : [submissionIds]).filter(Boolean));
    if (!ids.size || ![PLAY_TRAINING_PHASE.SEARCH, PLAY_TRAINING_PHASE.SEARCH_RESULTS, PLAY_TRAINING_PHASE.DECISION].includes(activeTurn?.phase) || !activeTurn.draft) return;
    clearSearchValidationTimer();
    const nextDraft = {
      ...activeTurn.draft,
      submissions: (activeTurn.draft.submissions || []).filter((submission) => !ids.has(submission.submissionId)),
      updatedAt: Date.now(),
      revision: (Number(activeTurn.draft.revision) || 0) + 1,
    };
    let nextBatch = null;
    const studentDetectionEnabled = opportunityDetectionEnabledRef.current
      && isStudentOpportunityDetectionEnabled(activeTurn);
    if (studentDetectionEnabled) {
      const submissions = nextDraft.submissions || [];
      nextBatch = validateSubmissionBatch({ fen: activeTurn.originalFen, topics: levelTopics.ok ? levelTopics.topics : [], submissions, moveHistory, analysis: activeTurn.searchAnalysis });
      if (activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH_RESULTS) setSearchBatch(nextBatch);
    } else if (activeTurn.phase !== PLAY_TRAINING_PHASE.SEARCH) {
      nextBatch = buildManualSubmissionBatch(nextDraft.submissions || []);
      setSearchBatch(nextBatch);
    }
    const nextMissedOpportunities = studentDetectionEnabled && nextBatch
      ? getMissedOpportunities(nextBatch.analysis, nextDraft.submissions || [], levelTopics.topics || [])
      : null;
    const updatedSearchAccuracy = studentDetectionEnabled && nextBatch ? calculateSearchAccuracyForBatch(nextBatch) : null;
    setActiveTurn((prev) => {
      if (!prev?.draft || prev.turnKey !== activeTurn.turnKey) return prev;
      return {
        ...prev,
        draft: nextDraft,
        ...(studentDetectionEnabled && updatedSearchAccuracy ? { searchAccuracy: updatedSearchAccuracy } : { searchAccuracy: null }),
        ...(studentDetectionEnabled && nextMissedOpportunities ? {
          missedOpportunities: nextMissedOpportunities,
          missedAnalysisAvailable: !!nextBatch?.analysis?.ok,
        } : !studentDetectionEnabled ? { missedOpportunities: [], missedAnalysisAvailable: false } : {}),
      };
    });
    setTrainingState((state) => ({ ...state, draft: nextDraft, phase: activeTurn.phase, activeTurnKey: activeTurn.turnKey, updatedAt: Date.now() }));
    if (currentRoom && user?.uid && !syncOwner.stale) {
      saveRoomTrainingState({
        uid: user.uid,
        roomId: currentRoom,
        trainingState: { ...trainingState, phase: activeTurn.phase, activeTurnKey: activeTurn.turnKey, draft: nextDraft },
        trainingSessionId: trainingSessionIdRef.current,
      }).catch((error) => {
        console.error('[playTraining] Room candidate update failed', error?.code || error?.message || error);
        setSyncStatus({ state: 'error', message: `Could not sync candidate moves (${error?.code || 'unknown error'}).` });
      });
    }
    setTrainingNotice(notice);
  };

  const removeSearchSubmission = (submissionId) => removeSearchSubmissions([submissionId]);

  const finishAnalysis = () => {
    if (!activeTurn?.draft || activeTurn.phase !== PLAY_TRAINING_PHASE.SEARCH) return null;
    const submissions = activeTurn.draft.submissions || [];
    if (!submissions.some((submission) => submission?.chessLegal === true)) {
      setTrainingNotice('Add at least one legal move to continue.');
      return null;
    }
    clearSearchValidationTimer();
    const studentDetectionRequested = opportunityDetectionEnabledRef.current
      && isStudentOpportunityDetectionEnabled(activeTurn);
    const studentDetectionEnabled = studentDetectionRequested;
    const batch = studentDetectionEnabled
      ? validateSubmissionBatch({ fen: activeTurn.originalFen, topics: levelTopics.ok ? levelTopics.topics : [], submissions, moveHistory, analysis: activeTurn.searchAnalysis })
      : buildManualSubmissionBatch(submissions);
    setSearchBatch(batch);
    const finalizedDraft = { ...activeTurn.draft, searchStatus: 'finalized', finalizedAt: Date.now(), batchSummary: batch?.summary || null };
    const searchAccuracy = studentDetectionEnabled
      ? calculateSearchAccuracyForBatch(batch)
      : null;
    const missedOpportunities = studentDetectionEnabled
      ? getMissedOpportunities(batch?.analysis, submissions, levelTopics.topics || [])
      : [];
    const nextTurn = {
      ...activeTurn,
      studentOpportunityDetectionEnabled: studentDetectionEnabled,
      draft: finalizedDraft,
      missedOpportunities,
      missedAnalysisAvailable: studentDetectionEnabled && !!batch?.analysis?.ok,
      ...(searchAccuracy ? { searchAccuracy } : {}),
      phase: PLAY_TRAINING_PHASE.SEARCH_RESULTS,
    };
    setActiveTurn(nextTurn);
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.SEARCH_RESULTS, draft: finalizedDraft, activeTurnKey: nextTurn.turnKey, updatedAt: Date.now() }));
    setTrainingNotice(studentDetectionEnabled ? 'Opportunity validation results ready.' : 'Move submissions ready for review.');
    return batch;
  };

  const returnToSearch = () => {
    if (!activeTurn || activeTurn.phase !== PLAY_TRAINING_PHASE.SEARCH_RESULTS) return;
    const nextTurn = { ...activeTurn, phase: PLAY_TRAINING_PHASE.SEARCH };
    setActiveTurn(nextTurn);
    setSearchBatch(null);
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.SEARCH, activeTurnKey: nextTurn.turnKey, draft: nextTurn.draft, updatedAt: Date.now() }));
    setTrainingNotice('Add or change move submissions, then finish analysis again.');
  };

  const startDecisionMaking = () => {
    if (!activeTurn || activeTurn.phase !== PLAY_TRAINING_PHASE.SEARCH_RESULTS) return;
    if (!(activeTurn.draft?.submissions || []).some((submission) => submission?.chessLegal === true)) return;
    const nextTurn = { ...activeTurn, phase: PLAY_TRAINING_PHASE.DECISION };
    setActiveTurn(nextTurn);
    dmStatusTurnKeyRef.current = nextTurn.turnKey;
    setDmIllegalAttempts(0);
    setDmStatus({ state: 'idle', message: '' });
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.DECISION, activeTurnKey: nextTurn.turnKey, updatedAt: Date.now() }));
  };

  const invalidateActiveTurn = ({ reason = 'position-context-changed', notice = 'Training turn cleared because the position changed.' } = {}) => {
    if (!activeTurn) return;
    if (activeTurn.phase === PLAY_TRAINING_PHASE.COMPLETE) return;
    discardIncompleteDraft({ reason, notice });
  };

  const executeConfirmedMove = async ({ move, source, isRecovery = false } = {}) => {
    const normalized = normalizeChessMoveResult(move);
    if (!normalized || !activeTurn) return { ok: false, reason: 'invalid-move' };
    if (dmBusyRef.current) return { ok: false, reason: 'execution-pending' };

    const turn = activeTurn;
    const turnKey = turn.turnKey;
    const draft = turn.draft;
    const batch = searchBatch;
    const originalFen = turn.originalFen;
    const selectedSubmission = (draft?.submissions || []).find((submission) => submission.submissionId === source);
    const decisionTopic = levelTopics.topics?.find((topic) => topic.id === selectedSubmission?.topicId);
    const decisionCandidate = {
      from: normalized.from,
      to: normalized.to,
      promotion: normalized.promotion || null,
      san: normalized.san || selectedSubmission?.san || `${normalized.from}-${normalized.to}`,
      opportunityName: decisionTopic?.label || decisionTopic?.name || (isRecovery ? 'Recovery move' : selectedSubmission?.topicId || 'Student move'),
      topicId: selectedSubmission?.topicId || null,
      submissionId: selectedSubmission?.submissionId || null,
    };
    const moveUci = `${normalized.from}${normalized.to}${normalized.promotion || ''}`;
    dmBusyRef.current = true;
    dmStatusTurnKeyRef.current = turnKey;
    setActiveTurn((prev) => prev?.turnKey === turnKey ? { ...prev, phase: PLAY_TRAINING_PHASE.EVALUATING, decisionCandidate } : prev);
    setTrainingState((prev) => ({ ...prev, phase: PLAY_TRAINING_PHASE.EVALUATING, updatedAt: Date.now() }));
    setDmStatus({ state: 'evaluating', message: 'Move executes now; Stockfish scoring can finish afterward.' });

    let scoringPromise = null;
    let completedTurn = null;
    try {
      const legality = validateTrainingMove({ fen: originalFen, from: normalized.from, to: normalized.to, promotion: normalized.promotion || null });
      if (!legality.ok) {
        setDmStatus({ state: 'illegal', message: 'Illegal Move' });
        setTrainingNotice('Illegal Move');
        return { ok: false, reason: 'illegal-current-position' };
      }

      const prefetchEntry = decisionPrefetchRef.current?.key === `${turnKey}::${originalFen}`
        ? decisionPrefetchRef.current
        : null;
      if (prefetchEntry?.status === 'searching') prefetchEntry.status = 'selected';
      if (trainingGateRef) {
        trainingGateRef.current = () => ({ kind: 'allow-confirmed-dm', source, isRecovery });
      }
      const moveExecutionPromise = (async () => {
        if (currentRoom && typeof deps.executeRoomMove === 'function') {
          const roomResult = await deps.executeRoomMove({ orig: normalized.from, dest: normalized.to, promotion: normalized.promotion || 'q', trainingConfirmed: true });
          return { executed: !!roomResult?.ok, reason: roomResult?.reason || null };
        }
        if (typeof deps.executeLocalMove === 'function') {
          return { executed: !!deps.executeLocalMove(normalized.from, normalized.to, normalized.promotion || 'q') };
        }
        return { executed: false, reason: 'no-move-executor' };
      })().catch((error) => ({ executed: false, reason: error?.message || 'execution-failed' }))
        .finally(() => { if (trainingGateRef) trainingGateRef.current = null; });

      const rootEvaluationPromise = prefetchEntry?.result
        ? Promise.resolve(prefetchEntry.result)
        : prefetchEntry?.promise
          ? prefetchEntry.promise.then((result) => result || ({ fen: originalFen, ok: false, error: 'root-prefetch-no-result' }))
          : Promise.resolve(null);
      if (prefetchEntry?.lastProgress) {
        setDmStatus({ state: 'evaluating', message: `Stockfish root search depth ${prefetchEntry.lastProgress.depth}/${DECISION_EVALUATION_DEPTH}…` });
      }
      scoringPromise = rootEvaluationPromise.then((precomputedRootEvaluation) => evaluateDecisionMove({
        fen: originalFen,
        studentColor: sideToMove(originalFen),
        candidateMoveUci: moveUci,
        illegalAttempts: dmIllegalAttempts,
        depthLimit: DECISION_EVALUATION_DEPTH,
        winningAccuracyMode,
        evaluationRequestId: `${turnKey}::${originalFen}`,
        onProgress: (progress) => {
          if (dmStatusTurnKeyRef.current !== turnKey) return;
          const stage = progress.searchMoves?.length
            ? 'student-move search'
            : progress.fen === originalFen ? 'root search' : 'after-move search';
          setEngineAnalysisProgress(makeEngineProgressSnapshot(progress, {
            turnKey,
            originalFen,
            studentColor: sideToMove(originalFen),
            stage,
          }));
          setDmStatus({ state: 'evaluating', message: `Stockfish ${stage} depth ${progress.depth}/${DECISION_EVALUATION_DEPTH}…` });
        },
        precomputedRootEvaluation: precomputedRootEvaluation || null,
        coordinator: decisionCoordinatorRef.current,
      })).then((playScore) => ({ playScore })).catch((error) => ({ error }));

      const execution = await moveExecutionPromise;
      const executed = !!execution?.executed;
      if (!executed) {
        setTrainingNotice(execution?.reason ? `Could not execute move: ${execution.reason}` : 'Could not execute move.');
        setActiveTurn((prev) => prev?.turnKey === turnKey ? { ...prev, phase: PLAY_TRAINING_PHASE.DECISION } : prev);
        setTrainingState((prev) => prev.activeTurnKey === turnKey ? { ...prev, phase: PLAY_TRAINING_PHASE.DECISION, activeTurnKey: turnKey, updatedAt: Date.now() } : prev);
        setDmStatus({ state: 'error', message: 'Could not execute move.' });
        return { ok: false, reason: 'execution-failed' };
      }

      const makeEngineResult = ({ playScore = null, error = null, pending = false } = {}) => {
        const hasScore = Number.isFinite(playScore?.decisionMakingScore);
        const scoreError = error?.message
          || (playScore?.error ? `Play Stockfish evaluation failed: ${playScore.error}${playScore.timeoutPhase ? ` (${playScore.timeoutPhase})` : ''}` : null);
        return {
          ok: hasScore && playScore?.ok !== false,
          decisionScoreMethod: 'cpl-exp-v1',
          winningAccuracyCpl: playScore?.winningAccuracyCpl ?? null,
          winningAccuracyIsBest: playScore?.winningAccuracyIsBest ?? null,
          winningAccuracyStatus: playScore?.winningAccuracyStatus ?? null,
          winningAccuracyBestRawScore: playScore?.winningAccuracyBestRawScore ?? null,
          winningAccuracyStudentRawScore: playScore?.winningAccuracyStudentRawScore ?? null,
          winningAccuracyStudentDepth: playScore?.winningAccuracyStudentDepth ?? null,
          requestedDepth: playScore?.requestedDepth ?? playScore?.depthLimit ?? null,
          bestCompletedDepth: playScore?.bestCompletedDepth ?? null,
          bestReportedDepth: playScore?.bestReportedDepth ?? playScore?.bestDepth ?? null,
          studentCompletedDepth: playScore?.studentCompletedDepth ?? null,
          studentReportedDepth: playScore?.studentReportedDepth ?? playScore?.selectedDepth ?? null,
          cpl: playScore?.cpl ?? null,
          topMoveCpl: playScore?.topMoveCpl ?? null,
          studentMoveCpl: playScore?.studentMoveCpl ?? playScore?.cpl ?? null,
          bestMoveUci: playScore?.bestMoveUci || null,
          studentMoveUci: playScore?.candidateMoveUci || moveUci,
          bestMoveSan: playScore?.bestMoveSan || null,
          studentMoveSan: playScore?.studentMoveSan || legality.san || normalized.san || null,
          cplDifference: playScore?.cplDifference ?? null,
          qualityTag: playScore?.qualityTag ?? null,
          qualityTagStatus: playScore?.qualityTagStatus ?? null,
          qualityTagError: playScore?.qualityTagError ?? null,
          engineLossCp: playScore?.engineLossCp ?? null,
          qualityBestEvalCp: playScore?.qualityBestEvalCp ?? null,
          qualityStudentEvalCp: playScore?.qualityStudentEvalCp ?? null,
          qualityBestRawScore: playScore?.qualityBestRawScore ?? null,
          qualityStudentRawScore: playScore?.qualityStudentRawScore ?? null,
          qualityBestDepth: playScore?.qualityBestDepth ?? null,
          qualityStudentDepth: playScore?.qualityStudentDepth ?? null,
          qualitySearchDepthLimit: playScore?.qualitySearchDepthLimit ?? null,
          qualitySearchMode: playScore?.qualitySearchMode ?? null,
          sharedAnalysis: playScore?.analysis ?? null,
          consistencyError: playScore?.consistencyError ?? null,
          mateComparison: playScore?.mateComparison ?? null,
          winPercentBefore: playScore?.winPercentBefore ?? null,
          winPercentAfter: playScore?.winPercentAfter ?? null,
          winPercentLoss: playScore?.winPercentLoss ?? null,
          rawAccuracyBeforeClamping: playScore?.rawAccuracyBeforeClamping ?? null,
          bestEvaluationDepth: playScore?.bestEvaluationDepth ?? playScore?.best?.depth ?? null,
          playedEvaluationDepth: playScore?.playedEvaluationDepth ?? playScore?.selected?.depth ?? null,
          bestEvaluationPerspective: playScore?.bestEvaluationPerspective ?? playScore?.studentColor ?? null,
          playedEvaluationPerspective: playScore?.playedEvaluationPerspective ?? playScore?.studentColor ?? null,
          searchLimit: playScore?.searchLimit || (Number.isFinite(playScore?.depthLimit) ? 'depth' : null),
          bestEvaluationSource: playScore?.bestEvaluationSource ?? null,
          bestSearchDepthLimit: playScore?.bestSearchDepthLimit ?? null,
          playedSearchDepthLimit: playScore?.playedSearchDepthLimit ?? null,
          beforeEvalCp: playScore?.bestEvalCp ?? playScore?.best?.evalForStudentCp ?? null,
          afterEvalCp: playScore?.playedEvalCp ?? playScore?.selected?.evalForStudentCp ?? null,
          legalMoveCount: playScore?.legalMoveCount ?? null,
          decisionMakingScore: hasScore ? playScore.decisionMakingScore : null,
          decisionMakingScoreStatus: pending ? 'evaluating' : hasScore ? (playScore.decisionMakingScoreStatus || 'ok') : 'evaluation-failed',
          depth: playScore?.depth ?? null,
          error: scoreError,
        };
      };
      const dmResult = {
        candidateMoveUci: normalized.uci || moveUci,
        legality,
        engine: makeEngineResult({ pending: true }),
        recovery: isRecovery,
        decisionMove: {
          from: normalized.from,
          to: normalized.to,
          promotion: normalized.promotion || null,
          san: normalized.san || selectedSubmission?.san || legality.san || `${normalized.from}-${normalized.to}`,
          opportunityName: decisionTopic?.label || decisionTopic?.name || (isRecovery ? 'Recovery move' : selectedSubmission?.topicId || 'Student move'),
          submissionId: selectedSubmission?.submissionId || null,
        },
      };
      completedTurn = buildCompletedTurnRecord({ turn, draft, batch, dmResult });
      completedTurnKeysRef.current.add(turnKey);
      const currentRecords = completedTurnRecordsRef.current;
      const nextRecords = [...currentRecords.filter((record) => record.turnKey !== turnKey), completedTurn];
      completedTurnRecordsRef.current = nextRecords;
      setCompletedTurnRecords(nextRecords);
      setLastCompletedTurn((previous) => !previous || (completedTurn.completedAt || 0) >= (previous.completedAt || 0) ? completedTurn : previous);
      const nextSummary = computeGameSummary(nextRecords);
      setGameSummary(nextSummary);
      setTrainingState((prev) => prev.activeTurnKey === turnKey || prev.phase === PLAY_TRAINING_PHASE.EVALUATING ? ({
        ...prev,
        phase: PLAY_TRAINING_PHASE.COMPLETE,
        activeTurnKey: null,
        draft: null,
        completedTurnKeys: [...new Set([...(prev.completedTurnKeys || []), turnKey])],
        updatedAt: Date.now(),
      }) : prev);
      setDmStatus({ state: 'evaluating', message: 'Move executed. Stockfish is calculating this score.' });
      setActiveTurn((prev) => prev?.turnKey === turnKey ? {
        ...prev,
        phase: PLAY_TRAINING_PHASE.COMPLETE,
        completedTurn,
        ...(completedTurn.decision ? { decision: completedTurn.decision } : {}),
        ...(completedTurn.searchAccuracy ? { searchAccuracy: completedTurn.searchAccuracy } : {}),
      } : prev);
      appliedMoveCountRef.current = (Array.isArray(moveHistory) ? moveHistory.length : 0) + 1;

      if (currentRoom && user?.uid) {
        saveRoomTrainingState({ uid: user.uid, roomId: currentRoom, trainingState: { ...trainingState, config: { ...(trainingState.config || {}), enabled: !!trainingEnabled, level: trainingLevel, trainingColor, opportunityValidationEnabled }, completedTurns: Object.fromEntries(nextRecords.map((record) => [encodeURIComponent(String(record.turnKey)), record])), summary: nextSummary }, trainingSessionId: trainingSessionIdRef.current }).then((res) => {
          if (!res?.ok) setSyncStatus({ state: 'error', message: `Could not save training (${res?.errorCode || res?.reason || 'unknown error'}).` });
        }).catch((error) => setSyncStatus({ state: 'error', message: `Could not save training (${error?.code || 'unknown error'}).` }));
      }

      if (scoringPromise) {
        scoringPromise.then(({ playScore, error }) => {
          setEngineAnalysisProgress((previous) => previous?.turnKey === turnKey
            ? {
              ...previous,
              status: Number.isFinite(playScore?.decisionMakingScore) ? 'complete' : 'error',
              error: playScore?.winningAccuracyStatus && playScore.winningAccuracyStatus !== 'ok'
                ? playScore.winningAccuracyStatus
                : playScore?.error || error?.message || null,
              updatedAt: Date.now(),
            }
            : previous);
          const scoreDmResult = { ...dmResult, engine: makeEngineResult({ playScore, error }) };
          const rescored = {
            ...buildCompletedTurnRecord({ turn, draft, batch, dmResult: scoreDmResult }),
            completedAt: completedTurn.completedAt,
          };
          const previousRecords = completedTurnRecordsRef.current;
          const recordIndex = getScoredRecordReplacementIndex(previousRecords, turnKey, completedTurn);
          if (recordIndex < 0) return;
          const updatedRecords = previousRecords.slice();
          updatedRecords[recordIndex] = rescored;
          completedTurnRecordsRef.current = updatedRecords;
          setCompletedTurnRecords(updatedRecords);
          setLastCompletedTurn((previous) => {
            const latest = updatedRecords.reduce((best, record) => (record.completedAt || 0) > (best?.completedAt || 0) ? record : best, null);
            return latest && (!previous || (latest.completedAt || 0) >= (previous.completedAt || 0)) ? latest : previous;
          });
          setActiveTurn((previous) => previous?.turnKey === turnKey && previous.phase === PLAY_TRAINING_PHASE.COMPLETE
            ? { ...previous, completedTurn: rescored, ...(rescored.decision ? { decision: rescored.decision } : {}) }
            : previous);
          setGameSummary(computeGameSummary(updatedRecords));
          if (dmStatusTurnKeyRef.current === turnKey) {
            setDmStatus(Number.isFinite(playScore?.decisionMakingScore)
              ? { state: 'complete', message: `Move applied. Stockfish depth ${playScore.depth ?? '—'} score saved.` }
              : { state: 'error', message: playScore?.error === 'DM_EVAL_TIMEOUT'
                ? `Move executed; Stockfish stopped responding during depth-18 evaluation (${playScore.timeoutPhase || 'engine'}). Score unavailable.`
                : playScore?.error
                  ? `Move executed; Stockfish evaluation failed (${playScore.error}). Score unavailable.`
                  : 'Move executed; Stockfish could not produce a score.' });
          }
          if (currentRoom && user?.uid) {
            saveRoomTrainingDecisionScore({ uid: user.uid, roomId: currentRoom, turnKey, decision: rescored.decision, summary: computeGameSummary(updatedRecords), trainingSessionId: trainingSessionIdRef.current }).then((res) => {
              if (!res?.ok) setSyncStatus({ state: 'error', message: `Could not update decision score (${res?.errorCode || res?.reason || 'unknown error'}).` });
            }).catch((saveError) => setSyncStatus({ state: 'error', message: `Could not update decision score (${saveError?.code || 'unknown error'}).` }));
          }
        }).catch((error) => {
          console.error('[playTraining] Decision score publication failed', error?.code || error?.message || error);
          if (dmStatusTurnKeyRef.current === turnKey) {
            setDmStatus({ state: 'error', message: 'The move was played, but its score could not be published.' });
          }
          setSyncStatus({ state: 'error', message: `Could not publish decision score (${error?.code || 'unknown error'}).` });
        });
      }
      setTrainingNotice('Move executed.');
      return { ok: executed, completedTurn };
    } catch (err) {
      setDmStatus({ state: 'error', message: err?.message || 'Could not execute move.' });
      setActiveTurn((prev) => prev?.turnKey === turnKey ? { ...prev, phase: PLAY_TRAINING_PHASE.DECISION, decisionCandidate: null } : prev);
      setTrainingState((prev) => prev.activeTurnKey === turnKey ? { ...prev, phase: PLAY_TRAINING_PHASE.DECISION, updatedAt: Date.now() } : prev);
      return { ok: false, reason: err?.message || 'evaluation-error' };
    } finally {
      dmBusyRef.current = false;
    }
  };

  const chooseDecisionSubmission = async (submission, { executeLocalMove, executeRoomMove, recovery = false } = {}) => {
    if (!activeTurn || !submission) return { ok: false, reason: 'no-active-turn' };
    if (syncOwner.stale) return { ok: false, reason: 'stale-owner' };
    const isRecoveryFlow = !!recovery || activeTurn.phase === 'dm-recovery';
    if (!isRecoveryFlow && !(activeTurn.phase === PLAY_TRAINING_PHASE.DECISION || activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH_RESULTS)) {
      return { ok: false, reason: 'invalid-phase' };
    }
    if (activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH_RESULTS) startDecisionMaking();
    if (!submission.chessLegal) {
      setDmIllegalAttempts((n) => n + 1);
      setDmStatus({ state: 'illegal', message: 'Illegal Move' });
      setTrainingNotice('Illegal Move');
      return { ok: false, reason: 'illegal-dm-selection' };
    }
    return executeConfirmedMove({
      move: { from: submission.from, to: submission.to, promotion: submission.promotion || 'q', san: submission.san },
      source: submission.submissionId || 'decision',
      isRecovery: isRecoveryFlow,
      executeLocalMove,
      executeRoomMove,
    });
  };

  const submitRecoveryMove = async (move, helpers = {}) => {
    if (!activeTurn) return { ok: false, reason: 'no-active-turn' };
    if (syncOwner.stale) return { ok: false, reason: 'stale-owner' };
    setActiveTurn((prev) => prev ? { ...prev, phase: 'dm-recovery' } : prev);
    // Validate legality on clone from original FEN; never mutate live board.
    try {
      const legality = validateTrainingMove({ fen: chessRef?.current?.fen?.(), from: move.from, to: move.to, promotion: move.promotion || null });
      if (!legality.ok) throw new Error('Illegal Move');
    } catch {
      setDmIllegalAttempts((n) => n + 1);
      setDmStatus({ state: 'illegal', message: 'Illegal Move' });
      setActiveTurn((prev) => prev ? { ...prev, phase: 'dm-recovery' } : prev);
      return { ok: false, reason: 'illegal-recovery-move' };
    }
    return executeConfirmedMove({ move, source: 'dm-recovery', isRecovery: true, ...helpers });
  };

  // Only the configured student's moves receive notation scores. Training Mode
  // uses its dedicated decision workflow for student moves; opponent moves are
  // never analyzed for the student's accuracy display.
  const scoreCommittedMove = ({ originalFen, ply, move, isRoom = false } = {}) => {
    if (!originalFen || !move) return null;
    const moverColor = sideToMove(originalFen);
    if (moverColor !== studentColor || trainingEnabled) return null;
    const legality = validateTrainingMove({
      fen: originalFen,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
    });
    if (!legality.ok) return null;
    const normalized = normalizeChessMoveResult(move);
    if (!normalized) return null;
    const moveUci = normalized.uci || `${normalized.from}${normalized.to}${normalized.promotion || ''}`;
    const baseTurnKey = buildTurnKey({ game: currentGame, ply, originalFen });
    const turnKey = `auto:${baseTurnKey}:move:${moveUci}`;
    if (autoScoreTurnKeysRef.current.has(turnKey)) return null;
    autoScoreTurnKeysRef.current.add(turnKey);

    const turn = {
      ...buildTrainingTurnContext({
        originalFen,
        studentColor: moverColor,
        level: trainingLevel,
        topicIds: [],
        game: currentGame,
        ply,
      }),
      turnKey,
      scoreOnly: true,
      opportunityValidationEnabled: false,
    };
    const draft = {
      turnKey,
      game: currentGame,
      originalFen,
      studentColor: moverColor,
      level: trainingLevel,
      topicIds: [],
      submissions: [],
    };
    const decisionMove = {
      from: normalized.from,
      to: normalized.to,
      promotion: normalized.promotion || null,
      san: normalized.san || move.san || legality.san || `${normalized.from}-${normalized.to}`,
      opportunityName: 'Student move',
      submissionId: null,
    };
    const dmResult = {
      candidateMoveUci: moveUci,
      legality,
      decisionMove,
      engine: buildAutomaticScoreEngineResult({ pending: true, move: normalized }),
    };
    const before = completedTurnRecordsRef.current;
    const latestCompletedAt = before.reduce((latest, record) => Math.max(latest, Number(record?.completedAt) || 0), 0);
    const pendingRecord = {
      ...buildCompletedTurnRecord({ turn, draft, batch: null, dmResult }),
      isAutomaticScore: true,
      ply: Number.isFinite(Number(ply)) ? Number(ply) : null,
      completedAt: Math.max(Date.now(), latestCompletedAt + 1),
    };
    const pendingRecords = [...before.filter((record) => record.turnKey !== turnKey), pendingRecord];
    completedTurnRecordsRef.current = pendingRecords;
    setCompletedTurnRecords(pendingRecords);
    if (!isRoom) persistLocalSnapshot({ reason: 'move-score-pending' }).catch(() => {});
    setLastCompletedTurn((previous) => !previous || (pendingRecord.completedAt || 0) >= (previous.completedAt || 0) ? pendingRecord : previous);

    const requestEpoch = autoScoreEpochRef.current;
    const requestContext = autoScoreContextKey;
    const scoringRequestToken = {};
    autoScoreRequestsRef.current.set(turnKey, scoringRequestToken);
    const roomId = isRoom ? currentRoom : null;
    let roomSavePromise = Promise.resolve({ ok: true });
    if (roomId && user?.uid && !syncOwner.stale) {
      roomSavePromise = saveRoomTrainingCompletedTurn({
        uid: user.uid,
        roomId,
        turnKey,
        completedTurn: pendingRecord,
        trainingSessionId: trainingSessionIdRef.current,
      }).catch((error) => ({ ok: false, reason: error?.code || error?.message || 'save-error' }));
    }

    const evaluationRequestId = `${turnKey}::${moveUci}`;
    dmStatusTurnKeyRef.current = turnKey;
    setDmStatus({ state: 'evaluating', message: `Stockfish is scoring ${decisionMove.san}.` });
    const scoringPromise = evaluateDecisionMove({
      fen: originalFen,
      studentColor: moverColor,
      candidateMoveUci: moveUci,
      illegalAttempts: 0,
      depthLimit: DECISION_EVALUATION_DEPTH,
      winningAccuracyMode,
      evaluationRequestId,
      onProgress: (progress) => {
        if (requestEpoch !== autoScoreEpochRef.current
          || autoScoreContextRef.current !== requestContext
          || autoScoreRequestsRef.current.get(turnKey) !== scoringRequestToken) return;
        const stage = progress.searchMoves?.length
          ? 'student-move search'
          : progress.fen === originalFen ? 'root search' : 'after-move search';
        setEngineAnalysisProgress(makeEngineProgressSnapshot(progress, {
          turnKey,
          originalFen,
          studentColor: moverColor,
          stage,
        }));
        if (dmStatusTurnKeyRef.current === turnKey) {
          setDmStatus({ state: 'evaluating', message: `Stockfish ${stage} depth ${progress.depth}/${DECISION_EVALUATION_DEPTH}…` });
        }
      },
      coordinator: decisionCoordinatorRef.current,
    }).then((playScore) => ({ playScore })).catch((error) => ({ error }));

    scoringPromise.then(async ({ playScore, error }) => {
      if (requestEpoch !== autoScoreEpochRef.current
        || autoScoreContextRef.current !== requestContext
        || autoScoreRequestsRef.current.get(turnKey) !== scoringRequestToken) return;
      const currentRecords = completedTurnRecordsRef.current;
      const recordIndex = currentRecords.findIndex((record) => record.turnKey === turnKey);
      if (recordIndex < 0) return;
      const scoredDmResult = {
        ...dmResult,
        engine: buildAutomaticScoreEngineResult({ playScore, error, move: normalized }),
      };
      const scoredRecord = {
        ...buildCompletedTurnRecord({ turn, draft, batch: null, dmResult: scoredDmResult }),
        isAutomaticScore: true,
        ply: Number.isFinite(Number(ply)) ? Number(ply) : null,
        completedAt: pendingRecord.completedAt,
      };
      const nextRecords = currentRecords.slice();
      nextRecords[recordIndex] = scoredRecord;
      completedTurnRecordsRef.current = nextRecords;
      setCompletedTurnRecords(nextRecords);
      if (!roomId) {
        persistLocalSnapshot({ reason: 'move-score-complete' }).catch(() => {});
        const scoreGameId = localTrainingGameId || readLocalTrainingGameId(user?.uid);
        if (scoreGameId && Number.isFinite(Number(ply)) && scoredRecord?.decision && Number.isFinite(scoredRecord.decision.winningAccuracyCpl)) {
          saveFinalGameScoresCall({
            gameId: scoreGameId,
            scoresByPly: {
              [String(Number(ply))]: {
                winningAccuracyCpl: scoredRecord.decision.winningAccuracyCpl,
                qualityTag: scoredRecord.decision.qualityTag || null,
                studentColor: scoredRecord.studentColor || null,
                completedAt: scoredRecord.completedAt || Date.now(),
              },
            },
          }).then((result) => {
            if (result?.saved === false) {
              setSyncStatus({ state: 'error', message: `Could not save move score (${result.reason || 'not-saved'}).` });
            }
          }).catch((error) => {
            console.error('[playTraining] Move score persistence failed', error?.code || error?.message || error);
            setSyncStatus({ state: 'error', message: `Could not save move score (${error?.code || 'unknown error'}).` });
          });
        }
      }
      if (autoScoreRequestsRef.current.get(turnKey) === scoringRequestToken) autoScoreRequestsRef.current.delete(turnKey);
      setLastCompletedTurn((previous) => {
        const latest = nextRecords.reduce((best, record) => (record.completedAt || 0) > (best?.completedAt || 0) ? record : best, null);
        return latest && (!previous || (latest.completedAt || 0) >= (previous.completedAt || 0)) ? latest : previous;
      });
      if (dmStatusTurnKeyRef.current === turnKey) {
        setDmStatus(Number.isFinite(playScore?.decisionMakingScore)
          ? { state: 'complete', message: `${decisionMove.san} score saved.` }
          : { state: 'error', message: `Score unavailable for ${decisionMove.san}.` });
      }
      if (roomId && user?.uid && !syncOwner.stale) {
        const saved = await roomSavePromise;
        if (!saved?.ok) {
          setSyncStatus({ state: 'error', message: `Could not save move score (${saved?.reason || saved?.errorCode || 'unknown error'}).` });
          return;
        }
        saveRoomTrainingDecisionScore({
          uid: user.uid,
          roomId,
          turnKey,
          decision: scoredRecord.decision,
          trainingSessionId: trainingSessionIdRef.current,
        }).then((result) => {
          if (!result?.ok) setSyncStatus({ state: 'error', message: `Could not update move score (${result?.reason || result?.errorCode || 'unknown error'}).` });
        }).catch((saveError) => setSyncStatus({ state: 'error', message: `Could not update move score (${saveError?.code || 'unknown error'}).` }));
      }
    }).catch((error) => {
      if (requestEpoch !== autoScoreEpochRef.current
        || autoScoreContextRef.current !== requestContext
        || autoScoreRequestsRef.current.get(turnKey) !== scoringRequestToken) return;
      console.error('[playTraining] Automatic score publication failed', error?.code || error?.message || error);
      if (dmStatusTurnKeyRef.current === turnKey) {
        setDmStatus({ state: 'error', message: `The score for ${decisionMove.san} could not be published.` });
      }
      setSyncStatus({ state: 'error', message: `Could not publish move score (${error?.code || 'unknown error'}).` });
    });
    return turnKey;
  };

  const setTrainingEnabled = (enabled) => {
    const next = !!enabled;
    try { localStorage.setItem(trainingEnabledStorageKey(user?.uid), String(next)); } catch {}
    if (!next) {
      try { localStorage.removeItem(trainingDraftStorageKey(user?.uid, localTrainingGameId)); } catch {}
      discardIncompleteDraft({ reason: 'training-off', notice: 'Training turned off. Incomplete move submission discarded.' });
      setTrainingEnabledState(false);
      setTrainingState((prev) => ({ ...applyTrainingToggle(prev, { enabled: false }).state, updatedAt: Date.now() }));
      return;
    }
    // Turning Training Mode on always starts with opportunity validation enabled.
    // The student can still turn validation off manually afterward.
    setOpportunityValidationEnabledState(true);
    try { localStorage.setItem(`iq4u_training_opportunity_validation_v2_${user?.uid || 'anon'}`, 'true'); } catch {}
    setTrainingEnabledState(true);
    setTrainingState((prev) => ({
      ...applyTrainingToggle(prev, { enabled: true }).state,
      config: { ...(prev.config || {}), enabled: true, opportunityValidationEnabled: true },
      updatedAt: Date.now(),
    }));
    setTrainingNotice('Training enabled. A fresh search will start when eligible.');
  };

  const setTrainingColor = (color) => {
    const next = color === 'black' ? 'black' : 'white';
    if (activeTurn && activeTurn.studentColor !== next) clearActiveTurnState({ notice: 'Training side changed. Waiting for the selected side to move.' });
    setTrainingColorState(next);
    try { localStorage.setItem(`iq4u_training_color_v1_${user?.uid || 'anon'}`, next); } catch {}
    setTrainingNotice(`Training side: ${next === 'white' ? 'White' : 'Black'}.`);
    setTrainingState((prev) => ({ ...prev, config: { ...(prev.config || {}), enabled: !!trainingEnabled, level: trainingLevel, trainingColor: next, opportunityValidationEnabled }, updatedAt: Date.now() }));
    if (currentRoom && user?.uid && !syncOwner.stale) {
      saveRoomTrainingState({ uid: user.uid, roomId: currentRoom, trainingState: { ...trainingState, config: { ...(trainingState.config || {}), enabled: !!trainingEnabled, level: trainingLevel, trainingColor: next, opportunityValidationEnabled } }, trainingSessionId: trainingSessionIdRef.current }).then((res) => {
        if (!res?.ok) setSyncStatus({ state: 'error', message: `Could not save training (${res?.errorCode || res?.reason || 'unknown error'}).` });
      }).catch((error) => setSyncStatus({ state: 'error', message: `Could not save training (${error?.code || 'unknown error'}).` }));
    }
  };

  const setTrainingLevel = (level) => {
    const parsed = Math.floor(Number(level));
    const next = Math.max(1, Math.min(20, Number.isFinite(parsed) ? parsed : 1));
    if (next === trainingLevel) return;
    if (dmBusyRef.current) {
      setTrainingNotice('Finish the current move before changing the training level.');
      return;
    }

    const hasIncompleteTurn = activeTurn
      && activeTurn.phase !== PLAY_TRAINING_PHASE.COMPLETE
      && activeTurn.phase !== PLAY_TRAINING_PHASE.DISQUALIFIED;
    if (hasIncompleteTurn) {
      discardIncompleteDraft({
        reason: 'training-level-changed',
        notice: `Training Level ${next} selected. Starting a fresh opportunity list.`,
      });
    }

    setTrainingLevelState(next);
    setTrainingState((prev) => ({
      ...prev,
      config: { ...(prev.config || {}), enabled: !!trainingEnabled, level: next, trainingColor, opportunityValidationEnabled },
      updatedAt: Date.now(),
    }));
  };

  const setOpportunityValidationEnabled = (enabled) => {
    const next = !!enabled;
    setOpportunityValidationEnabledState(next);
    try { localStorage.setItem(`iq4u_training_opportunity_validation_v2_${user?.uid || 'anon'}`, String(next)); } catch {}
    setTrainingState((prev) => ({ ...prev, config: { ...(prev.config || {}), enabled: !!trainingEnabled, level: trainingLevel, opportunityValidationEnabled: next }, updatedAt: Date.now() }));
    if (activeTurn && (activeTurn.phase === PLAY_TRAINING_PHASE.SEARCH || (activeTurn.draft?.submissions?.length || 0) > 0)) {
      setTrainingNotice('Takes effect next analysis');
    }
    if (currentRoom && user?.uid && !syncOwner.stale) {
      saveRoomTrainingState({ uid: user.uid, roomId: currentRoom, trainingState: { ...trainingState, config: { ...(trainingState.config || {}), enabled: !!trainingEnabled, level: trainingLevel, opportunityValidationEnabled: next } }, trainingSessionId: trainingSessionIdRef.current }).then((res) => {
        if (!res?.ok) setSyncStatus({ state: 'error', message: `Could not save training (${res?.errorCode || res?.reason || 'unknown error'}).` });
      }).catch((error) => setSyncStatus({ state: 'error', message: `Could not save training (${error?.code || 'unknown error'}).` }));
    }
  };

  useEffect(() => {
    try { localStorage.setItem(`iq4u_training_opportunity_validation_v2_${user?.uid || 'anon'}`, String(opportunityValidationEnabled)); } catch {}
  }, [opportunityValidationEnabled, user?.uid]);

  // Publish decision-making data through the existing live-board stream.
  // Decision fields are scoped to their own turnKey (no cross-turn carry-over).
  useEffect(() => {
    if (!user?.uid) return;
    const activeVisibleTurn = trainingEnabled && activeTurn && ![PLAY_TRAINING_PHASE.COMPLETE, PLAY_TRAINING_PHASE.DISQUALIFIED].includes(activeTurn.phase)
      ? activeTurn
      : null;
    // The completed record list is restored from the saved game after refresh.
    // Use its last record as a fallback so the Admin mirror is republished with
    // the most recent score even when training has since been switched off.
    const latestCompletedTurn = completedTurnRecords[completedTurnRecords.length - 1] || lastCompletedTurn;
    const scoresByPly = Object.fromEntries(completedTurnRecords.flatMap((record) => {
      if (record?.studentColor !== trainingColor) return [];
      const keyPly = String(record?.turnKey || '').match(/:ply:(\d+):/);
      const ply = Number.isFinite(Number(record?.ply)) ? Number(record.ply) : Number(keyPly?.[1]);
      const score = record?.decision || null;
      return Number.isInteger(ply) && ply >= 0 && Number.isFinite(score?.winningAccuracyCpl)
        ? [[String(ply), {
            turnKey: record.turnKey,
            game: record.game || currentGame,
            studentColor: record.studentColor,
            winningAccuracyCpl: score.winningAccuracyCpl,
            qualityTag: score.qualityTag || null,
            completedAt: record.completedAt || 0,
          }]]
        : [];
    }));
    const completedSnapshot = trainingEnabled
      ? (activeTurn?.phase === PLAY_TRAINING_PHASE.COMPLETE ? activeTurn.completedTurn || latestCompletedTurn : latestCompletedTurn)
      : latestCompletedTurn;
    const activeSubmissions = activeVisibleTurn?.draft?.submissions || [];
    const activeBatch = activeVisibleTurn && searchBatch?.fen === activeVisibleTurn.originalFen ? searchBatch : null;
    // Submissions/results stay with the visible turn; the previous completed
    // snapshot may only supply a decision for its own turn. A new turn never
    // inherits the previous turn's decisionMove/scores as its own assessment.
    const visibleTurn = activeVisibleTurn;
    const completedTurn = activeSubmissions.length > 0 ? null : completedSnapshot;
    const decisionTurn = resolveCompletedTurnForDecision({ visibleTurn, completedTurn });
    const scoreTurn = visibleTurn?.completedTurn || visibleTurn || completedSnapshot || lastCompletedTurn;
    const scoreSearchAccuracy = visibleTurn?.searchAccuracy || scoreTurn?.searchAccuracy || null;
    const currentTurnDecision = resolveCurrentTurnDecision({ visibleTurn, completedTurn: decisionTurn });
    const visibleSubmissions = visibleTurn
      ? visibleTurn.draft?.submissions || []
      : completedTurn?.rawSubmissions || completedTurn?.submissions || [];
    const topicById = new Map((levelTopics.topics || []).map((topic) => [topic.id, topic.label || topic.name || topic.id]));
    const resultsBySubmissionId = new Map((activeBatch?.results || completedTurn?.submissions || []).map((result) => [result.submissionId || result.submission?.submissionId, result]));
    const currentTopicId = visibleTurn?.decisionCandidate?.topicId
      || visibleTurn?.draft?.selectedTopicId
      || completedTurn?.decisionMove?.topicId
      || visibleSubmissions[visibleSubmissions.length - 1]?.topicId
      || visibleTurn?.topicIds?.[0]
      || null;
    const currentTopic = (levelTopics.topics || []).find((topic) => topic.id === currentTopicId);
    const phase = visibleTurn?.phase || (completedTurn
      ? completedTurn.isAutomaticScore && completedTurn.decision?.dmScoreStatus === 'evaluating'
        ? PLAY_TRAINING_PHASE.EVALUATING
        : PLAY_TRAINING_PHASE.COMPLETE
      : null);
    const currentTopicName = currentTopic?.label || currentTopic?.name || currentTopicId || null;
    const analysisTurnKey = visibleTurn?.turnKey || completedTurn?.turnKey || null;
    const mirroredEngineAnalysis = engineAnalysisProgress?.turnKey === analysisTurnKey ? engineAnalysisProgress : null;
    const stageName = ({
      [PLAY_TRAINING_PHASE.SEARCH]: 'Opportunity Search',
      [PLAY_TRAINING_PHASE.SEARCH_RESULTS]: 'Review',
      [PLAY_TRAINING_PHASE.DECISION]: 'Decision Making',
      [PLAY_TRAINING_PHASE.EVALUATING]: 'Decision Making · Evaluating',
      'dm-recovery': 'Decision Making · Recovery',
      [PLAY_TRAINING_PHASE.COMPLETE]: 'Completed',
      [PLAY_TRAINING_PHASE.DISQUALIFIED]: 'Disqualified',
    })[phase] || (trainingEnabled ? 'Waiting for student turn' : 'Training off');
    const stageLabel = scoreTurn?.isAutomaticScore
      ? (currentTurnDecision?.dmScoreStatus === 'evaluating' ? 'Scoring move' : 'Move score ready')
      : currentTopicName && [PLAY_TRAINING_PHASE.SEARCH, PLAY_TRAINING_PHASE.SEARCH_RESULTS, PLAY_TRAINING_PHASE.DECISION, PLAY_TRAINING_PHASE.EVALUATING, 'dm-recovery'].includes(phase)
        ? `${stageName} · ${currentTopicName}`
        : stageName;
    const session = {
      enabled: !!trainingEnabled,
      opportunityValidationEnabled: !!opportunityValidationEnabled,
      studentOpportunityDetectionEnabled: visibleTurn
        ? isStudentOpportunityDetectionEnabled(visibleTurn)
        : completedTurn
          ? isStudentOpportunityDetectionEnabled(completedTurn)
          : opportunityDetectionEnabled && !!opportunityValidationEnabled,
      trainingColor,
      gameId: currentRoom || localTrainingGameId || null,
      roomId: currentRoom || null,
      level: (visibleTurn?.level ?? completedTurn?.level ?? trainingLevel) || 1,
      originalFen: visibleTurn?.originalFen || completedTurn?.originalFen || null,
      phase,
      stageLabel,
      turnKey: visibleTurn?.turnKey || completedTurn?.turnKey || null,
      engineAnalysis: mirroredEngineAnalysis,
      opportunities: (visibleTurn?.topicIds || completedTurn?.topicIds || []).map((topicId) => ({ id: topicId, name: topicById.get(topicId) || topicId })),
      currentOpportunity: currentTopicId ? {
        id: currentTopicId,
        name: currentTopicName,
      } : null,
      submissions: visibleSubmissions.map((submission) => ({
        ...submission,
        resultStatus: submission.resultStatus || resultsBySubmissionId.get(submission.submissionId)?.status || null,
        opportunityName: topicById.get(submission.topicId) || submission.topicId || 'Opportunity'
      })),
      decisionMove: decisionTurn?.decisionMove || null,
      decisionCandidate: visibleTurn?.decisionCandidate || null,
      scoreOnly: !!scoreTurn?.isAutomaticScore,
      decisionOriginalFen: decisionTurn?.originalFen
        || (visibleTurn?.decisionCandidate ? visibleTurn.originalFen : null),
      decisionTurnKey: decisionTurn?.turnKey
        || (visibleTurn?.decisionCandidate ? visibleTurn.turnKey : null),
      scoresByPly,
      scores: scoreTurn ? {
        searchAccuracy: scoreSearchAccuracy,
        decisionScoreMethod: currentTurnDecision?.decisionScoreMethod ?? null,
        winningAccuracyCpl: currentTurnDecision?.winningAccuracyCpl ?? null,
        winningAccuracyIsBest: currentTurnDecision?.winningAccuracyIsBest ?? null,
        winningAccuracyStatus: currentTurnDecision?.winningAccuracyStatus ?? null,
        winningAccuracyBestRawScore: currentTurnDecision?.winningAccuracyBestRawScore ?? null,
        winningAccuracyStudentRawScore: currentTurnDecision?.winningAccuracyStudentRawScore ?? null,
        winningAccuracyStudentDepth: currentTurnDecision?.winningAccuracyStudentDepth ?? null,
        requestedDepth: currentTurnDecision?.requestedDepth ?? null,
        bestCompletedDepth: currentTurnDecision?.bestCompletedDepth ?? null,
        bestReportedDepth: currentTurnDecision?.bestReportedDepth ?? null,
        studentCompletedDepth: currentTurnDecision?.studentCompletedDepth ?? null,
        studentReportedDepth: currentTurnDecision?.studentReportedDepth ?? null,
        decisionMakingAccuracy: currentTurnDecision?.dmScore ?? null,
        cpl: currentTurnDecision?.cpl ?? null,
        topMoveCpl: currentTurnDecision?.topMoveCpl ?? null,
        studentMoveCpl: currentTurnDecision?.studentMoveCpl ?? currentTurnDecision?.cpl ?? null,
        bestMoveUci: currentTurnDecision?.bestMoveUci ?? null,
        studentMoveUci: currentTurnDecision?.studentMoveUci ?? null,
        bestMoveSan: currentTurnDecision?.bestMoveSan ?? null,
        studentMoveSan: currentTurnDecision?.studentMoveSan ?? null,
        qualityTag: currentTurnDecision?.qualityTag ?? null,
        qualityTagStatus: currentTurnDecision?.qualityTagStatus ?? null,
        qualityTagError: currentTurnDecision?.qualityTagError ?? null,
        engineLossCp: currentTurnDecision?.engineLossCp ?? null,
        qualityBestEvalCp: currentTurnDecision?.qualityBestEvalCp ?? null,
        qualityStudentEvalCp: currentTurnDecision?.qualityStudentEvalCp ?? null,
        qualityBestRawScore: currentTurnDecision?.qualityBestRawScore ?? null,
        qualityStudentRawScore: currentTurnDecision?.qualityStudentRawScore ?? null,
        qualityBestDepth: currentTurnDecision?.qualityBestDepth ?? null,
        qualityStudentDepth: currentTurnDecision?.qualityStudentDepth ?? null,
        qualitySearchDepthLimit: currentTurnDecision?.qualitySearchDepthLimit ?? null,
        qualitySearchMode: currentTurnDecision?.qualitySearchMode ?? null,
        sharedAnalysis: currentTurnDecision?.sharedAnalysis ?? null,
        consistencyError: currentTurnDecision?.consistencyError ?? null,
        mateComparison: currentTurnDecision?.mateComparison ?? null,
        winPercentBefore: currentTurnDecision?.winPercentBefore ?? null,
        winPercentAfter: currentTurnDecision?.winPercentAfter ?? null,
        winPercentLoss: currentTurnDecision?.winPercentLoss ?? null,
        rawAccuracyBeforeClamping: currentTurnDecision?.rawAccuracyBeforeClamping ?? null,
        bestEvaluationDepth: currentTurnDecision?.bestEvaluationDepth ?? null,
        playedEvaluationDepth: currentTurnDecision?.playedEvaluationDepth ?? null,
        bestEvaluationPerspective: currentTurnDecision?.bestEvaluationPerspective ?? null,
        playedEvaluationPerspective: currentTurnDecision?.playedEvaluationPerspective ?? null,
        searchLimit: currentTurnDecision?.searchLimit ?? null,
        bestEvaluationSource: currentTurnDecision?.bestEvaluationSource ?? null,
        bestSearchDepthLimit: currentTurnDecision?.bestSearchDepthLimit ?? null,
        playedSearchDepthLimit: currentTurnDecision?.playedSearchDepthLimit ?? null,
        beforeEvalCp: currentTurnDecision?.beforeEvalCp ?? null,
        afterEvalCp: currentTurnDecision?.afterEvalCp ?? null,
        legalMoveCount: currentTurnDecision?.legalMoveCount ?? null,
        decisionDepth: currentTurnDecision?.depth ?? null,
        cplDifference: currentTurnDecision?.cplDifference ?? currentTurnDecision?.cpl ?? null,
        decisionStatus: currentTurnDecision?.dmScoreStatus
          || (visibleTurn?.phase === PLAY_TRAINING_PHASE.EVALUATING ? 'evaluating' : null),
        decisionError: currentTurnDecision?.dmScoreError || null,
      } : null,
      updatedAt: Date.now(),
    };
    if (!trainingMirrorWriterRef.current) {
      trainingMirrorWriterRef.current = createLatestSnapshotWriter(({ uid: writeUid, session: snapshot }) => writePlayTrainingMirror({ uid: writeUid, session: snapshot }).catch((error) => {
        console.error('[playTraining] Admin mirror write failed', error?.code || error?.message || error);
        setSyncStatus({ state: 'error', message: `Could not sync Training with Admin (${error?.code || 'unknown error'}).` });
      }));
    }
    trainingMirrorWriterRef.current({ uid: user.uid, session });
  }, [user?.uid, currentRoom, localTrainingGameId, trainingEnabled, trainingLevel, opportunityDetectionEnabled, opportunityValidationEnabled, trainingColor, activeTurn, searchBatch, lastCompletedTurn, completedTurnRecords, engineAnalysisProgress, levelTopics.topics]);

  // Listen for teacher deletions. The student state remains the source of truth:
  // apply the requested removal here, then local/room persistence and the mirror update.
  useEffect(() => {
    if (!user?.uid) {
      setAdminRemovalRequests({});
      return;
    }
    let cancelled = false;
    let unsubscribe = null;
    listenPlayTrainingSubmissionRemovals({ uid: user.uid, callback: setAdminRemovalRequests })
      .then((stop) => {
        if (cancelled) stop?.();
        else unsubscribe = stop;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      try { unsubscribe?.(); } catch {}
    };
  }, [user?.uid]);

  useEffect(() => {
    const requestEntries = Object.entries(adminRemovalRequests || {});
    if (!requestEntries.length || !user?.uid) return;
    const gameId = currentRoom || localTrainingGameId;
    if (!gameId) return;

    const toAcknowledge = [];
    const submissionIds = new Set();
    for (const [requestId, request] of requestEntries) {
      if (!request || processedAdminRemovalIdsRef.current.has(requestId)) continue;
      if (request.gameId !== gameId) {
        processedAdminRemovalIdsRef.current.add(requestId);
        toAcknowledge.push(requestId);
        continue;
      }
      if (!activeTurn) continue;
      if (request.turnKey !== activeTurn.turnKey || !trainingEnabled || !['search', 'search-results', 'decision'].includes(activeTurn.phase)) {
        processedAdminRemovalIdsRef.current.add(requestId);
        toAcknowledge.push(requestId);
        continue;
      }
      processedAdminRemovalIdsRef.current.add(requestId);
      toAcknowledge.push(requestId);
      submissionIds.add(request.submissionId);
    }
    if (!toAcknowledge.length) return;

    if (submissionIds.size && activeTurn?.draft) removeSearchSubmissions([...submissionIds], 'Move removed by your teacher.');

    Promise.allSettled(toAcknowledge.map((requestId) => acknowledgePlayTrainingSubmissionRemoval({ uid: user.uid, requestId })));
  }, [adminRemovalRequests, user?.uid, currentRoom, localTrainingGameId, activeTurn, trainingEnabled, syncOwner.stale, trainingState, trainingLevel, trainingColor, opportunityValidationEnabled]);

  const markFenLoadedStart = (fen) => {
    resetTrainingForNewGame({ fenLoadedStart: true, keepIdentity: true });
    setTrainingNotice(fen ? 'Loaded position: training can activate on the first eligible student turn.' : '');
  };

  return {
    trainingEnabled,
    trainingLevel,
    trainingColor,
    setTrainingColor,
    opportunityDetectionEnabled,
    setOpportunityDetectionEnabled,
    opportunityValidationEnabled,
    setOpportunityValidationEnabled,
    scoreCommittedMove,
    setTrainingLevel,
    setTrainingEnabled,
    trainingState,
    studentColor,
    activeTurn,
    phase: activeTurn?.phase || trainingState.phase || PLAY_TRAINING_PHASE.IDLE,
    searchBatch,
    dmIllegalAttempts,
    dmStatus,
    lastCompletedTurn,
    completedTurnRecords,
    gameSummary,
    syncStatus,
    syncOwner,
    trainingNotice,
    trainingSessionId: trainingSessionIdRef.current,
    gameSessionId: gameSessionIdRef.current,
    localTrainingGameId,
    currentRoom: currentRoom || null,
    panelOpen,
    setPanelOpen,
    isIncompleteSearchDraft: !!activeTurn && isIncompleteSearchDraft(activeTurn.draft),
    allDecisionSubmissionsIllegal: false,
    disqualified: !!trainingState.disqualified,
    levelTopics,
    startNewLocalTrainingGame,
    markFenLoadedStart,
    resetTrainingForNewGame,
    discardIncompleteDraft,
    clearActiveTurnState,
    invalidateActiveTurn,
    setSelectedTopicId,
    removeSearchSubmission,
    finishAnalysis,
    returnToSearch,
    startDecisionMaking,
    chooseDecisionSubmission,
    submitRecoveryMove,
    getGateDecision,
    persistLocalSnapshot,
    takeOverTrainingOwnership,
    takeoverPending,
  };
}

export default usePlayTraining;
