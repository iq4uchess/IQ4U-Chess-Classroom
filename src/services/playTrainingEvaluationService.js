import { Chess } from 'chess.js';
import {
  PLAY_TRAINING_DM_EVAL_DEFAULTS,
  parseUciInfoLine,
  parseUciBestmoveLine,
  buildEvaluationCommands,
  runUciEvaluation,
  createTrainingEvaluationCoordinator,
} from '../engine/stockfish/consumers/trainingAdapter.js';

export {
  PLAY_TRAINING_DM_EVAL_DEFAULTS,
  parseUciInfoLine,
  parseUciBestmoveLine,
  buildEvaluationCommands,
  runUciEvaluation,
  createTrainingEvaluationCoordinator,
};

/**
 * Opportunity Training — Decision Making evaluator (Phase 5).
 *
 * DM-only, isolated from Play AI (`playEngineService`) and Opportunity Search
 * (Phase 2 rule engine). Uses Stockfish via the LOCKED shared worker factory only
 * through this controlled wrapper/coordinator. Search/validation must never import
 * this module.
 *
 * The legacy Win%-based mode remains available to PlayOnline. Play opts into its
 * isolated CPL-based Winning Accuracy mode; Decision Making Quality continues to
 * use the existing root/after-move analysis below. Illegal moves are blocked before
 * evaluation and do not receive a score penalty.
 */

export const RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL = Object.freeze([
  { cpl: 0, score: 100 },
  { cpl: 50, score: 90 },
  { cpl: 100, score: 75 },
  { cpl: 200, score: 45 },
  { cpl: 400, score: 15 },
  { cpl: 600, score: 0 },
]);

export function clampScore(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

export function fenSideToMove(fen) {
  const turn = String(fen || '').trim().split(/\s+/)[1];
  return turn === 'b' ? 'b' : 'w';
}

export function studentPerspectiveSign(studentColor, fen) {
  const student = studentColor === 'black' || studentColor === 'b' ? 'b' : 'w';
  const stm = fenSideToMove(fen);
  return student === stm ? 1 : -1;
}

export function normalizeEvalToStudentCp(score, { studentColor, fen, mateCp = PLAY_TRAINING_DM_EVAL_DEFAULTS.mateCp } = {}) {
  if (!score || typeof score !== 'object') return null;
  const sign = studentPerspectiveSign(studentColor, fen);
  if (score.type === 'cp' && Number.isFinite(Number(score.value))) {
    return sign * Number(score.value);
  }
  if (score.type === 'mate' && Number.isFinite(Number(score.value))) {
    const mate = Number(score.value);
    const towardStudentMate = mate > 0 ? 1 : -1;
    const distance = Math.min(99, Math.max(0, Math.abs(mate)));
    return sign * towardStudentMate * (mateCp - distance * 100);
  }
  return null;
}

export function normalizeRawScoreToStudent(score, { studentColor, fen } = {}) {
  if (!score || typeof score !== 'object' || !Number.isFinite(Number(score.value))) return null;
  const sign = studentPerspectiveSign(studentColor, fen);
  if (score.type === 'cp') return { type: 'cp', value: sign * Number(score.value) };
  if (score.type === 'mate') return { type: 'mate', value: sign * Number(score.value) };
  return null;
}

export function computeCpl(bestEvalForStudentCp, selectedEvalForStudentCp) {
  if (!Number.isFinite(bestEvalForStudentCp) || !Number.isFinite(selectedEvalForStudentCp)) return null;
  return Math.max(0, bestEvalForStudentCp - selectedEvalForStudentCp);
}

function makeMovePosition(fen, uci) {
  const match = String(uci || '').match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
  if (!match) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from: match[1].toLowerCase(), to: match[2].toLowerCase(), ...(match[3] ? { promotion: match[3].toLowerCase() } : {}) });
    if (!move) return null;
    return {
      fen: chess.fen(),
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion || ''}`,
      checkmate: chess.isCheckmate(),
      draw: chess.isDraw() || chess.isStalemate(),
    };
  } catch {
    return null;
  }
}

function canonicalizeUciMove(uci) {
  const match = String(uci || '').trim().match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
  return match ? `${match[1]}${match[2]}${match[3] || ''}`.toLowerCase() : null;
}

export function centipawnsToWinPercent(cp) {
  if (!Number.isFinite(cp)) return null;
  const boundedCp = Math.max(-1000, Math.min(1000, cp));
  return 100 / (1 + Math.exp(-0.00368208 * boundedCp));
}

export function lichessMoveAccuracy(winPercentBefore, winPercentAfter) {
  if (!Number.isFinite(winPercentBefore) || !Number.isFinite(winPercentAfter)) return null;
  const winPercentLoss = Math.max(0, winPercentBefore - winPercentAfter);
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * winPercentLoss) - 3.166924740191411 + 1;
  return {
    rawAccuracyBeforeClamping: raw,
    accuracy: Math.round(clampScore(raw) * 10) / 10,
    winPercentLoss,
  };
}

export const DECISION_QUALITY_THRESHOLDS = Object.freeze({
  excellentMaxCp: 20,
  goodMaxCp: 50,
  inaccuracyMaxCp: 100,
  mistakeMaxCp: 200,
});

// Calibration constants for Play's CPL-based Winning Accuracy; not universal standards.
export const WINNING_ACCURACY_CONFIG = Object.freeze({
  cpLossScale: 250,
  mateDistanceCplPerMove: 100,
  mateOutcomeLossCpl: 1000,
});

function validMateDistance(score) {
  return score?.type === 'mate' && Number.isInteger(Number(score.value)) && Number(score.value) !== 0
    ? Number(score.value)
    : null;
}

/** CPL comparison for scores already normalized to the student's perspective. */
export function compareWinningAccuracyEvaluations(bestRaw, studentRaw, { isBest = false } = {}) {
  if (isBest) return { cpl: 0, accuracy: 100, isBest: true };
  if (!bestRaw || !studentRaw) return null;
  let cpl = null;
  if (bestRaw.type === 'cp' && studentRaw.type === 'cp'
    && Number.isFinite(Number(bestRaw.value)) && Number.isFinite(Number(studentRaw.value))) {
    cpl = Math.max(0, Number(bestRaw.value) - Number(studentRaw.value));
  } else if (bestRaw.type === 'mate' && studentRaw.type === 'mate') {
    const bestMate = validMateDistance(bestRaw);
    const studentMate = validMateDistance(studentRaw);
    if (bestMate == null || studentMate == null) return null;
    if (bestMate > 0 && studentMate > 0) {
      cpl = Math.max(0, studentMate - bestMate) * WINNING_ACCURACY_CONFIG.mateDistanceCplPerMove;
    } else if (bestMate < 0 && studentMate < 0) {
      cpl = Math.max(0, Math.abs(bestMate) - Math.abs(studentMate)) * WINNING_ACCURACY_CONFIG.mateDistanceCplPerMove;
    } else if (bestMate > 0 && studentMate < 0) {
      cpl = WINNING_ACCURACY_CONFIG.mateOutcomeLossCpl;
    } else if (bestMate < 0 && studentMate > 0) {
      cpl = 0;
    }
  } else if (bestRaw.type === 'cp' && studentRaw.type === 'mate') {
    const studentMate = validMateDistance(studentRaw);
    if (studentMate == null) return null;
    cpl = studentMate < 0 ? WINNING_ACCURACY_CONFIG.mateOutcomeLossCpl : 0;
  } else if (bestRaw.type === 'mate' && studentRaw.type === 'cp') {
    // A CP score cannot confirm that a mate found by the unrestricted search
    // has been avoided or preserved, so this transition is unresolved.
    return null;
  }
  if (!Number.isFinite(cpl) || cpl < 0) return null;
  return {
    cpl,
    accuracy: Math.max(0, Math.min(100, 100 * Math.exp(-cpl / WINNING_ACCURACY_CONFIG.cpLossScale))),
    isBest: false,
  };
}

export function classifyDecisionMove({ legalMoveCount, studentMoveUci, bestMoveUci, engineLossCp, mateComparison = null, thresholds = DECISION_QUALITY_THRESHOLDS } = {}) {
  if (legalMoveCount === 1) return 'Forced';
  if (typeof studentMoveUci === 'string' && typeof bestMoveUci === 'string' && studentMoveUci === bestMoveUci) return 'Best';
  if (mateComparison?.qualityTag) return mateComparison.qualityTag;
  if (!Number.isFinite(engineLossCp) || engineLossCp < 0) return null;
  if (engineLossCp <= thresholds.excellentMaxCp) return 'Excellent';
  if (engineLossCp <= thresholds.goodMaxCp) return 'Good';
  if (engineLossCp <= thresholds.inaccuracyMaxCp) return 'Inaccuracy';
  if (engineLossCp <= thresholds.mistakeMaxCp) return 'Mistake';
  return 'Blunder';
}

function freezeAnalysisValue(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeAnalysisValue(child);
  return Object.freeze(value);
}

function normalizedAnalysisScore(score, { studentColor, fen } = {}) {
  const raw = normalizeRawScoreToStudent(score, { studentColor, fen });
  if (!raw) return null;
  return { ...raw, value: Number(raw.value) };
}

export function buildSharedMoveAnalysis({
  originalFen,
  afterMoveFen,
  studentColor,
  studentMoveUci,
  studentMoveSan,
  bestMoveUci,
  bestMoveSan,
  bestEvaluationRaw,
  playedEvaluationRaw,
  bestEvaluationDepth,
  playedEvaluationDepth,
  legalMoveCount,
  bestPv,
  playedPv,
  searchDepth,
} = {}) {
  const cpl = bestEvaluationRaw?.type === 'cp' && playedEvaluationRaw?.type === 'cp'
    ? computeCpl(bestEvaluationRaw.value, playedEvaluationRaw.value)
    : null;
  return freezeAnalysisValue({
    originalFen,
    afterMoveFen,
    studentColor: studentColor === 'black' || studentColor === 'b' ? 'black' : 'white',
    studentMoveUci: studentMoveUci || null,
    studentMoveSan: studentMoveSan || null,
    bestMoveUci: bestMoveUci || null,
    bestMoveSan: bestMoveSan || null,
    bestEvaluationRaw: bestEvaluationRaw || null,
    playedEvaluationRaw: playedEvaluationRaw || null,
    bestEvaluationPerspective: studentColor === 'black' || studentColor === 'b' ? 'black' : 'white',
    playedEvaluationPerspective: studentColor === 'black' || studentColor === 'b' ? 'black' : 'white',
    bestEvaluationDepth: Number.isFinite(bestEvaluationDepth) ? bestEvaluationDepth : null,
    playedEvaluationDepth: Number.isFinite(playedEvaluationDepth) ? playedEvaluationDepth : null,
    legalMoveCount: Number.isFinite(legalMoveCount) ? legalMoveCount : null,
    bestPv: Array.isArray(bestPv) ? bestPv.slice() : [],
    playedPv: Array.isArray(playedPv) ? playedPv.slice() : [],
    cpl,
    searchDepth: Number.isFinite(searchDepth) ? searchDepth : null,
  });
}

function evaluationRawToWinCp(raw) {
  if (!raw || !Number.isFinite(Number(raw.value))) return null;
  if (raw.type === 'cp') return Number(raw.value);
  if (raw.type === 'mate') {
    const distance = Math.min(99, Math.max(0, Math.abs(Number(raw.value))));
    return (Number(raw.value) >= 0 ? 1 : -1) * (PLAY_TRAINING_DM_EVAL_DEFAULTS.mateCp - distance * 100);
  }
  return null;
}

export function calculateWinningAccuracyFromAnalysis(analysis) {
  if (!analysis) return null;
  const beforeCp = evaluationRawToWinCp(analysis.bestEvaluationRaw);
  const afterCp = evaluationRawToWinCp(analysis.playedEvaluationRaw);
  const winPercentBefore = centipawnsToWinPercent(beforeCp);
  const winPercentAfter = centipawnsToWinPercent(afterCp);
  const result = lichessMoveAccuracy(winPercentBefore, winPercentAfter);
  return result ? { ...result, winPercentBefore, winPercentAfter, accuracy: result.accuracy } : null;
}

export function classifyMateComparison(bestRaw, playedRaw) {
  if (bestRaw?.type !== 'mate' && playedRaw?.type !== 'mate') return null;
  if (bestRaw?.type !== 'mate' || playedRaw?.type !== 'mate') {
    if (bestRaw?.type === 'mate' && Number(bestRaw.value) > 0) {
      return { qualityTag: playedRaw?.type === 'mate' && Number(playedRaw.value) < 0 ? 'Blunder' : 'Mistake', description: 'A forced mate for the student was lost.' };
    }
    if (playedRaw?.type === 'mate' && Number(playedRaw.value) < 0) {
      return { qualityTag: 'Blunder', description: 'The move allows a forced mate against the student.' };
    }
    return { qualityTag: 'Excellent', description: 'The move improves the mate outcome for the student.' };
  }

  const bestMate = Number(bestRaw.value);
  const playedMate = Number(playedRaw.value);
  if (bestMate > 0 && playedMate < 0) return { qualityTag: 'Blunder', description: 'The move changes a forced student win into a forced loss.' };
  if (bestMate < 0 && playedMate > 0) return { qualityTag: 'Excellent', description: 'The move turns a forced loss into a forced student win.' };
  if (bestMate > 0 && playedMate > 0 && Math.abs(playedMate) > Math.abs(bestMate)) {
    return { qualityTag: 'Inaccuracy', description: 'The student still has a forced win, but mate takes longer.' };
  }
  if (bestMate < 0 && playedMate < 0 && Math.abs(playedMate) < Math.abs(bestMate)) {
    return { qualityTag: 'Blunder', description: 'The move allows the opponent to checkmate sooner.' };
  }
  return { qualityTag: 'Excellent', description: 'Mate outcome is equivalent or improved.' };
}

export function calculateDecisionQualityFromAnalysis(analysis, thresholds = DECISION_QUALITY_THRESHOLDS) {
  if (!analysis) return { qualityTag: null, engineLossCp: null, cpl: null, mateComparison: null };
  const mateComparison = classifyMateComparison(analysis.bestEvaluationRaw, analysis.playedEvaluationRaw);
  const cpl = analysis.bestEvaluationRaw?.type === 'cp' && analysis.playedEvaluationRaw?.type === 'cp'
    ? computeCpl(analysis.bestEvaluationRaw.value, analysis.playedEvaluationRaw.value)
    : null;
  const engineLossCp = cpl;
  const qualityTag = classifyDecisionMove({
    legalMoveCount: analysis.legalMoveCount,
    studentMoveUci: analysis.studentMoveUci,
    bestMoveUci: analysis.bestMoveUci,
    engineLossCp,
    mateComparison,
    thresholds,
  });
  return { qualityTag, engineLossCp, cpl, mateComparison };
}

function countLegalMoves(fen) {
  try { return new Chess(fen).moves().length; } catch { return null; }
}

export function interpolatePiecewise(cpl, breakpoints = []) {
  if (!Number.isFinite(cpl)) return null;
  const pts = (Array.isArray(breakpoints) ? breakpoints : [])
    .map((p) => ({ cpl: Number(p.cpl), score: Number(p.score) }))
    .filter((p) => Number.isFinite(p.cpl) && Number.isFinite(p.score))
    .sort((a, b) => a.cpl - b.cpl);
  if (!pts.length) return null;
  if (cpl <= pts[0].cpl) return clampScore(pts[0].score);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (cpl <= b.cpl) {
      const span = b.cpl - a.cpl;
      if (span <= 0) return clampScore(b.score);
      const t = (cpl - a.cpl) / span;
      return clampScore(a.score + (b.score - a.score) * t);
    }
  }
  return clampScore(pts[pts.length - 1].score);
}

export function applyIllegalDmAttemptPenalty(score, { illegalAttempts = 0, penalty } = {}) {
  if (!Number.isFinite(score)) return { score: null, applied: false, reason: 'score-unavailable' };
  const attempts = Math.max(0, Math.floor(Number(illegalAttempts) || 0));
  if (attempts <= 0) return { score: clampScore(score), applied: false, attempts: 0 };
  if (!penalty || typeof penalty !== 'object') {
    return { score: clampScore(score), applied: false, attempts, reason: 'dm-illegal-penalty-pending-approval' };
  }
  if (penalty.mode === 'fixed-per-attempt' && Number.isFinite(Number(penalty.points))) {
    const points = Math.max(0, Number(penalty.points));
    return { score: clampScore(score - attempts * points), applied: true, attempts, mode: 'fixed-per-attempt', points };
  }
  if (penalty.mode === 'multiplicative-per-attempt' && Number.isFinite(Number(penalty.factor))) {
    const factor = Math.max(0, Math.min(1, Number(penalty.factor)));
    return { score: clampScore(score * Math.pow(factor, attempts)), applied: true, attempts, mode: 'multiplicative-per-attempt', factor };
  }
  return { score: clampScore(score), applied: false, attempts, reason: 'unsupported-dm-illegal-penalty-config' };
}

export async function evaluateDecisionMove({
  fen,
  studentColor,
  candidateMoveUci,
  depthLimit = PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit,
  precomputedRootEvaluation = null,
  illegalAttempts = 0,
  coordinator = null,
  runEvaluation = runUciEvaluation,
  evaluationOptions = {},
  winningAccuracyMode = 'win-probability',
  evaluationRequestId = null,
  onProgress = null,
  recovery = false,
} = {}) {
  if (!fen || typeof fen !== 'string') {
    return { ok: false, error: 'missing-original-fen', recovery: !!recovery };
  }
  if (!candidateMoveUci || typeof candidateMoveUci !== 'string') {
    return { ok: false, error: 'missing-candidate-move', recovery: !!recovery };
  }

  const requestedDepth = Math.max(1, Math.floor(Number(depthLimit) || PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit));
  const candidateMoveUciInput = canonicalizeUciMove(candidateMoveUci);
  const candidatePosition = candidateMoveUciInput ? makeMovePosition(fen, candidateMoveUciInput) : null;
  if (!candidatePosition) return { ok: false, error: 'candidate-move-invalid', recovery: !!recovery };
  // Rebuild from chess.js's legal move result; this drops stray promotion
  // suffixes on non-pawn moves while retaining real promotion choices.
  const normalizedCandidateMoveUci = candidatePosition.uci;
  const legalMoveCount = countLegalMoves(fen);
  // A turn-start root search is authoritative, including an incomplete result;
  // never repeat the original-position search after the student chooses.
  const hasRootResultForPosition = !!precomputedRootEvaluation;
  const evalBestPromise = hasRootResultForPosition
    ? Promise.resolve(precomputedRootEvaluation)
    : coordinator
      ? coordinator.evaluate({ fen, depthLimit: requestedDepth, evaluationRequestId, onProgress, ...evaluationOptions })
      : runEvaluation({ fen, depthLimit: requestedDepth, evaluationRequestId, onProgress, ...evaluationOptions });
  const evalBest = await evalBestPromise;
  const rawBestMoveUci = evalBest?.bestmove || evalBest?.info?.bestmove || null;
  const bestMoveUciInput = canonicalizeUciMove(rawBestMoveUci);
  const bestPosition = bestMoveUciInput ? makeMovePosition(fen, bestMoveUciInput) : null;
  const bestMoveUci = bestPosition?.uci || null;
  const bestDepth = Number(evalBest?.info?.depth);
  const bestRaw = normalizedAnalysisScore(evalBest?.info?.score, { studentColor, fen });
  const rootSearchCanScore = evalBest?.ok === true && !evalBest?.partial && !evalBest?.cancelled
    && evalBest?.fen === fen && evalBest?.depthLimit === requestedDepth
    && Number(evalBest?.info?.depth) === requestedDepth && !!bestPosition && !!bestRaw
    && (!Array.isArray(evalBest?.searchMoves) || evalBest.searchMoves.length === 0)
    && (evaluationRequestId == null || evalBest?.evaluationRequestId === evaluationRequestId);
  const exactBestMove = rootSearchCanScore && !!bestMoveUci && bestMoveUci === normalizedCandidateMoveUci;
  const evalPlayedPromise = winningAccuracyMode === 'cpl' && !rootSearchCanScore
    ? Promise.resolve({ ok: false, fen: candidatePosition.fen, error: evalBest?.error || 'winning-accuracy-best-search-invalid' })
    : coordinator
      ? coordinator.evaluate({ fen: candidatePosition.fen, depthLimit: requestedDepth, evaluationRequestId, onProgress, ...evaluationOptions })
      : runEvaluation({ fen: candidatePosition.fen, depthLimit: requestedDepth, evaluationRequestId, onProgress, ...evaluationOptions });
  const evalPlayed = await evalPlayedPromise;
  const playedDepth = Number(evalPlayed?.info?.depth);
  const playedRaw = normalizedAnalysisScore(evalPlayed?.info?.score, { studentColor, fen: candidatePosition.fen });
  const playedSearchCanScore = evalPlayed?.ok === true && !evalPlayed?.partial && !evalPlayed?.cancelled
    && evalPlayed?.fen === candidatePosition.fen && evalPlayed?.depthLimit === requestedDepth
    && playedDepth === requestedDepth && !!playedRaw
    && (!Array.isArray(evalPlayed?.searchMoves) || evalPlayed.searchMoves.length === 0)
    && (evaluationRequestId == null || evalPlayed?.evaluationRequestId === evaluationRequestId);
  const perspective = studentColor === 'black' || studentColor === 'b' ? 'black' : 'white';

  let consistencyError = null;
  if (evalBest?.fen !== fen || evalPlayed?.fen !== candidatePosition.fen) consistencyError = 'analysis-position-mismatch';
  else if (evalBest?.ok === false || evalPlayed?.ok === false || !bestRaw || !playedRaw || !bestMoveUci || !bestPosition) consistencyError = 'analysis-incomplete';
  else if (bestDepth !== requestedDepth || playedDepth !== requestedDepth || bestDepth !== playedDepth) consistencyError = 'analysis-depth-mismatch';
  else if (!Number.isFinite(legalMoveCount)) consistencyError = 'analysis-perspective-or-legal-count-missing';

  let winningAccuracyError = null;
  if (winningAccuracyMode === 'cpl') {
    if (evalBest?.error) winningAccuracyError = evalBest.error;
    else if (!rootSearchCanScore || !bestMoveUci) winningAccuracyError = 'winning-accuracy-best-search-invalid';
    else if ((evaluationRequestId != null && evalBest?.evaluationRequestId !== evaluationRequestId)
      || evalBest?.depthLimit !== requestedDepth || bestDepth !== requestedDepth) winningAccuracyError = 'winning-accuracy-best-search-mismatch';
    else if (!exactBestMove && evalPlayed?.error) winningAccuracyError = evalPlayed.error;
    else if (!exactBestMove && !playedSearchCanScore) winningAccuracyError = 'winning-accuracy-student-search-invalid';
  }

  const analysis = buildSharedMoveAnalysis({
    originalFen: fen,
    afterMoveFen: candidatePosition.fen,
    studentColor,
    studentMoveUci: normalizedCandidateMoveUci,
    studentMoveSan: candidatePosition.san,
    bestMoveUci,
    bestMoveSan: bestPosition?.san || null,
    bestEvaluationRaw: bestRaw,
    playedEvaluationRaw: playedRaw,
    bestEvaluationDepth: bestDepth,
    playedEvaluationDepth: playedDepth,
    legalMoveCount,
    bestPv: evalBest?.info?.pv || [],
    playedPv: evalPlayed?.info?.pv || [],
    searchDepth: requestedDepth,
  });

  // Both metric calculators consume this same immutable analysis object.
  const analysisIsConsistent = !consistencyError;
  const accuracy = winningAccuracyMode === 'cpl'
    ? winningAccuracyError ? null : compareWinningAccuracyEvaluations(bestRaw, playedRaw, { isBest: exactBestMove })
    : analysisIsConsistent ? calculateWinningAccuracyFromAnalysis(analysis) : null;
  const quality = analysisIsConsistent ? calculateDecisionQualityFromAnalysis(analysis) : { qualityTag: null, engineLossCp: null, cpl: null, mateComparison: null };
  const winningAccuracy = accuracy?.accuracy ?? null;
  const bestEvalForStudentCp = evaluationRawToWinCp(analysis?.bestEvaluationRaw);
  const playedEvalForStudentCp = evaluationRawToWinCp(analysis?.playedEvaluationRaw);
  const qualityBestEvalCp = analysis?.bestEvaluationRaw?.type === 'cp' ? analysis.bestEvaluationRaw.value : null;
  const qualityStudentEvalCp = analysis?.playedEvaluationRaw?.type === 'cp' ? analysis.playedEvaluationRaw.value : null;
  const statusMessage = (winningAccuracyMode === 'cpl' ? winningAccuracyError : consistencyError) || (!accuracy ? 'winning-accuracy-unavailable' : null);

  return {
    ok: winningAccuracyMode === 'cpl' ? !!accuracy : analysisIsConsistent && !!accuracy,
    phase: 'decision-making',
    recovery: !!recovery,
    fen,
    studentColor: perspective,
    candidateMoveUci: normalizedCandidateMoveUci,
    bestMoveUci,
    bestMoveSan: bestPosition?.san || null,
    studentMoveSan: candidatePosition.san || null,
    depthLimit: requestedDepth,
    analysis,
    consistencyError,
    best: {
      bestmove: bestMoveUci,
      eval: evalBest?.info?.score || null,
      evalForStudentCp: bestEvalForStudentCp,
      depth: Number.isFinite(bestDepth) ? bestDepth : null,
      ok: !!evalBest?.ok,
      error: evalBest?.error || null,
      timeoutPhase: evalBest?.timeoutPhase || null,
      pv: evalBest?.info?.pv || [],
    },
    selected: {
      bestmove: normalizedCandidateMoveUci,
      eval: evalPlayed?.info?.score || null,
      evalForStudentCp: playedEvalForStudentCp,
      depth: Number.isFinite(playedDepth) ? playedDepth : null,
      ok: !!evalPlayed?.ok,
      error: evalPlayed?.error || null,
      timeoutPhase: evalPlayed?.timeoutPhase || null,
      pv: evalPlayed?.info?.pv || [],
    },
    cpl: analysis?.cpl ?? null,
    topMoveCpl: null,
    studentMoveCpl: analysis?.cpl ?? null,
    cplDifference: null,
    depth: analysis?.bestEvaluationDepth ?? null,
    comparisonDepth: analysis ? Math.min(analysis.bestEvaluationDepth, analysis.playedEvaluationDepth) : null,
    bestDepth: Number.isFinite(bestDepth) ? bestDepth : null,
    selectedDepth: Number.isFinite(playedDepth) ? playedDepth : null,
    topMoveDepth: null,
    decisionMakingScore: winningAccuracy,
    winningAccuracyCpl: winningAccuracyMode === 'cpl' ? accuracy?.cpl ?? null : null,
    winningAccuracyIsBest: winningAccuracyMode === 'cpl' ? exactBestMove : null,
    winningAccuracyStatus: winningAccuracyMode === 'cpl' ? (accuracy ? 'ok' : winningAccuracyError || 'winning-accuracy-unavailable') : null,
    winningAccuracyBestRawScore: winningAccuracyMode === 'cpl' && !winningAccuracyError ? bestRaw : null,
    winningAccuracyStudentRawScore: winningAccuracyMode === 'cpl' && !winningAccuracyError && playedSearchCanScore ? playedRaw : null,
    winningAccuracyStudentDepth: winningAccuracyMode === 'cpl' && playedSearchCanScore ? playedDepth : null,
    qualityTag: quality.qualityTag,
    qualityTagStatus: analysisIsConsistent ? 'ok' : consistencyError,
    qualityTagError: consistencyError,
    engineLossCp: quality.engineLossCp,
    qualityBestEvalCp,
    qualityStudentEvalCp,
    qualityBestRawScore: analysis?.bestEvaluationRaw ?? null,
    qualityStudentRawScore: analysis?.playedEvaluationRaw ?? null,
    qualityBestDepth: analysis?.bestEvaluationDepth ?? null,
    qualityStudentDepth: analysis?.playedEvaluationDepth ?? null,
    qualitySearchDepthLimit: requestedDepth,
    qualitySearchMode: 'fixed-depth-shared-analysis',
    mateComparison: quality.mateComparison,
    decisionMakingScoreStatus: winningAccuracy == null
      ? (statusMessage || (winningAccuracyMode === 'cpl' ? 'winning-accuracy-unavailable' : 'win-percent-unavailable'))
      : 'ok',
    error: winningAccuracyMode === 'cpl'
      ? winningAccuracyError || (!accuracy ? evalBest?.error || evalPlayed?.error || null : null)
      : consistencyError || evalBest?.error || evalPlayed?.error || null,
    timeoutPhase: winningAccuracyMode === 'cpl'
      ? evalBest?.timeoutPhase || evalPlayed?.timeoutPhase || null
      : evalBest?.timeoutPhase || evalPlayed?.timeoutPhase || null,
    winPercentBefore: accuracy?.winPercentBefore ?? null,
    winPercentAfter: accuracy?.winPercentAfter ?? null,
    winPercentLoss: accuracy?.winPercentLoss ?? null,
    rawAccuracyBeforeClamping: accuracy?.rawAccuracyBeforeClamping ?? null,
    bestEvalCp: winningAccuracyMode === 'cpl'
      ? (!winningAccuracyError && bestRaw?.type === 'cp' ? bestRaw.value : null)
      : bestEvalForStudentCp,
    playedEvalCp: winningAccuracyMode === 'cpl'
      ? (!winningAccuracyError && playedSearchCanScore && playedRaw?.type === 'cp' ? playedRaw.value : null)
      : playedEvalForStudentCp,
    bestEvaluationPerspective: perspective,
    playedEvaluationPerspective: perspective,
    bestEvaluationDepth: Number.isFinite(bestDepth) ? bestDepth : null,
    playedEvaluationDepth: Number.isFinite(playedDepth) ? playedDepth : null,
    bestSearchDepthLimit: requestedDepth,
    playedSearchDepthLimit: requestedDepth,
    requestedDepth,
    bestCompletedDepth: rootSearchCanScore ? bestDepth : null,
    bestReportedDepth: Number.isFinite(bestDepth) ? bestDepth : null,
    studentCompletedDepth: playedSearchCanScore ? playedDepth : null,
    studentReportedDepth: Number.isFinite(playedDepth) ? playedDepth : null,
    bestEvaluationSource: hasRootResultForPosition ? 'pre-choice fixed-depth root search' : 'decision fixed-depth root search',
    searchLimit: 'depth',
    legalMoveCount,
    illegalAttempts: Math.max(0, Math.floor(Number(illegalAttempts) || 0)),
    dmIllegalPenalty: { applied: false, reason: 'illegal-choices-not-penalized' },
  };
}

export async function evaluateLegalRecoveryMove(options = {}) {
  // DM all-illegal dead-end recovery: legal continuation is evaluated for DM/game
  // continuation; caller must not add it retroactively as Opportunity Search discovery.
  return evaluateDecisionMove({ ...options, recovery: true });
}

export const playTrainingEvaluationService = {
  PLAY_TRAINING_DM_EVAL_DEFAULTS,
  WINNING_ACCURACY_CONFIG,
  RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL,
  DECISION_QUALITY_THRESHOLDS,
  clampScore,
  centipawnsToWinPercent,
  lichessMoveAccuracy,
  fenSideToMove,
  studentPerspectiveSign,
  normalizeEvalToStudentCp,
  normalizeRawScoreToStudent,
  computeCpl,
  compareWinningAccuracyEvaluations,
  buildSharedMoveAnalysis,
  calculateWinningAccuracyFromAnalysis,
  classifyMateComparison,
  calculateDecisionQualityFromAnalysis,
  interpolatePiecewise,
  applyIllegalDmAttemptPenalty,
  parseUciInfoLine,
  parseUciBestmoveLine,
  buildEvaluationCommands,
  runUciEvaluation,
  createTrainingEvaluationCoordinator,
  evaluateDecisionMove,
  evaluateLegalRecoveryMove,
};

export default playTrainingEvaluationService;
