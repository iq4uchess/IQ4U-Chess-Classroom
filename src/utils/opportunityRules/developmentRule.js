import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { allowsPinnedPieceOpportunity, assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

const FILES = 'abcdefgh';
const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });
const HOME_SQUARES = Object.freeze({
  w: Object.freeze({ q: ['d1'], r: ['a1', 'h1'], n: ['b1', 'g1'], b: ['c1', 'f1'] }),
  b: Object.freeze({ q: ['d8'], r: ['a8', 'h8'], n: ['b8', 'g8'], b: ['c8', 'f8'] }),
});
const CENTRAL_KNIGHT_SQUARES = new Set(['d4', 'd5', 'e4', 'e5', 'd6', 'e6']);
const FILE_RAYS = Object.freeze([[0, 1], [0, -1]]);
const RANK_RAYS = Object.freeze([[1, 0], [-1, 0]]);
const DIAGONAL_RAYS = Object.freeze([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
const QUEEN_PRIMARY_RAYS = Object.freeze([...FILE_RAYS, ...DIAGONAL_RAYS]);

function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

function pieceValue(piece) {
  return PIECE_VALUES[piece?.type || piece] || 0;
}

function squareOffset(square, df, dr) {
  const file = FILES.indexOf(square?.[0]);
  const rank = Number(square?.[1]) - 1;
  const nextFile = file + df;
  const nextRank = rank + dr;
  if (file < 0 || rank < 0 || nextFile < 0 || nextFile > 7 || nextRank < 0 || nextRank > 7) return null;
  return `${FILES[nextFile]}${nextRank + 1}`;
}

function countEmptyRay(chess, square, [df, dr]) {
  let count = 0;
  let next = squareOffset(square, df, dr);
  while (next && !chess.get(next)) {
    count += 1;
    next = squareOffset(next, df, dr);
  }
  return count;
}

function maxEmptyRay(chess, square, directions) {
  return directions.reduce((best, direction) => Math.max(best, countEmptyRay(chess, square, direction)), 0);
}

function queenActivityAt(chess, square) {
  return {
    primaryRay: maxEmptyRay(chess, square, QUEEN_PRIMARY_RAYS),
    rankRay: maxEmptyRay(chess, square, RANK_RAYS),
  };
}

function queenActivityThreshold(chess, square) {
  const activity = queenActivityAt(chess, square);
  if (activity.primaryRay >= 4) return { qualifies: true, type: 'primary-ray', ...activity };
  if (activity.rankRay >= 5) return { qualifies: true, type: 'rank-fallback', ...activity };
  return { qualifies: false, type: null, ...activity };
}

function rookFileActivity(chess, square) {
  return maxEmptyRay(chess, square, FILE_RAYS);
}

function rookFileType(chess, square, color) {
  let own = 0;
  let opponent = 0;
  for (let rank = 1; rank <= 8; rank += 1) {
    const piece = chess.get(`${square[0]}${rank}`);
    if (piece?.type !== 'p') continue;
    if (piece.color === color) own += 1;
    else opponent += 1;
  }
  if (own === 0 && opponent === 0) return 'open';
  if (own === 0) return 'semi-open';
  return 'closed';
}

function homeSquares(color, pieceType) {
  return HOME_SQUARES[color]?.[pieceType] || [];
}

function historyShowsHomePieceMoved(moveHistory, homeSquare) {
  return Array.isArray(moveHistory) && moveHistory.some((entry) => (
    entry && typeof entry === 'object' && String(entry.from || '').toLowerCase() === homeSquare
  ));
}

function isHomePiece(chess, square, pieceType, color) {
  const piece = chess.get(square);
  return !!piece && piece.type === pieceType && piece.color === color && homeSquares(color, pieceType).includes(square);
}

function isSleepingPiece(chess, square, pieceType, color, moveHistory = []) {
  if (!isHomePiece(chess, square, pieceType, color) || historyShowsHomePieceMoved(moveHistory, square)) return false;
  if (pieceType === 'q') return !queenActivityThreshold(chess, square).qualifies;
  if (pieceType === 'r') return rookFileActivity(chess, square) < 2;
  return pieceType === 'n' || pieceType === 'b';
}

function isCastlingMove(move) {
  return !!move?.flags?.match?.(/[kq]/) || /^O-O/.test(move?.san || '');
}

function captureSquare(move) {
  return move?.flags?.includes?.('e') ? `${move.to[0]}${move.from[1]}` : move?.to;
}

function findMove(chess, from, to, promotion = '') {
  return chess.moves({ verbose: true }).find((move) => (
    move.from === from
      && move.to === to
      && String(move.promotion || '') === String(promotion || '')
  )) || null;
}

function withActivityTurn(chess, color) {
  const parts = chess.fen().split(' ');
  parts[1] = color;
  // This is a same-position mobility estimate for a later turn. An en-passant
  // right belongs only to the immediately responding side, so do not carry it
  // into this hypothetical activity scan.
  parts[3] = '-';
  return cloneFromFen(parts.join(' '));
}

function exchangeBalance(chess, targetSquare) {
  const target = chess.get(targetSquare);
  if (!target) return 0;
  const captures = chess.moves({ verbose: true }).filter((move) => (
    !!move.captured && captureSquare(move) === targetSquare
  ));
  let best = 0;
  for (const move of captures) {
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      if (!played) continue;
      const promotionGain = move.promotion
        ? pieceValue(move.promotion) - pieceValue('p')
        : 0;
      const gain = pieceValue(target) + promotionGain - exchangeBalance(next, move.to);
      best = Math.max(best, gain);
    } catch {
      // chess.js legal moves are authoritative; ignore malformed SEE branches.
    }
  }
  return best;
}

function forcedCaptureGain(chess, targetSquare) {
  const target = chess.get(targetSquare);
  if (!target) return null;
  const captures = chess.moves({ verbose: true }).filter((move) => (
    !!move.captured && captureSquare(move) === targetSquare
  ));
  if (!captures.length) return null;
  let best = -Infinity;
  for (const move of captures) {
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      if (!played) continue;
      const promotionGain = move.promotion
        ? pieceValue(move.promotion) - pieceValue('p')
        : 0;
      const gain = pieceValue(target) + promotionGain - exchangeBalance(next, move.to);
      best = Math.max(best, gain);
    } catch {
      // Ignore malformed candidates.
    }
  }
  return Number.isFinite(best) ? best : null;
}

function inspectMove(chess, move) {
  const after = cloneFromFen(chess.fen());
  if (!after) return null;
  try {
    const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    if (!played) return null;
    const opponentCaptureGain = forcedCaptureGain(after, move.to);
    const see = opponentCaptureGain == null ? null : -opponentCaptureGain;
    return {
      after,
      played,
      see,
      seeSafetyMargin: opponentCaptureGain == null ? Number.POSITIVE_INFINITY : -opponentCaptureGain,
      safe: opponentCaptureGain == null || opponentCaptureGain <= 0,
    };
  } catch {
    return null;
  }
}

function safeLegalDestinations(chess, square, color, cache) {
  const side = withActivityTurn(chess, color);
  if (!side) return new Set();
  const key = `${side.fen()}::${square}`;
  if (cache.has(key)) return cache.get(key);
  const destinations = new Set();
  const moves = side.moves({ verbose: true }).filter((move) => (
    move.from === square && !isCastlingMove(move) && !move.promotion
  ));
  for (const move of moves) {
    const inspected = inspectMove(side, move);
    if (inspected?.safe) destinations.add(move.to);
  }
  cache.set(key, destinations);
  return destinations;
}

function mobilityGain(chess, after, from, to, color, cache) {
  const beforeSquares = safeLegalDestinations(chess, from, color, cache);
  const afterSquares = safeLegalDestinations(after, to, color, cache);
  return {
    before: beforeSquares.size,
    after: afterSquares.size,
    gain: afterSquares.size - beforeSquares.size,
  };
}

function isForwardRank(color, from, to) {
  const fromRank = Number(from?.[1]);
  const toRank = Number(to?.[1]);
  return color === 'w' ? toRank > fromRank : toRank < fromRank;
}

function uciFor(move) {
  return `${move.from}${move.to}${move.promotion || ''}`;
}

function makeCandidate(move, inspected, details) {
  return {
    move: inspected.played,
    category: details.category,
    priority: details.priority,
    priorityTier: details.priority,
    mobilityBefore: details.mobilityBefore,
    mobilityAfter: details.mobilityAfter,
    mobilityGain: details.mobilityGain,
    see: inspected.see,
    seeSafetyMargin: inspected.seeSafetyMargin,
    tieBreak: details.tieBreak || 0,
    fileActivity: details.fileActivity || null,
    queenRayPreference: details.queenRayPreference || null,
    diagonalGain: details.diagonalGain ?? null,
    activityTargets: details.activityTargets || [],
    reason: details.reason,
    uci: uciFor(move),
  };
}

function candidateTieBreak(chess, pieceType, destination, color, extra = {}) {
  if (pieceType === 'n') return CENTRAL_KNIGHT_SQUARES.has(destination) ? 1 : 0;
  if (pieceType === 'r') {
    const fileType = rookFileType(chess, destination, color);
    return fileType === 'open' ? 2 : fileType === 'semi-open' ? 1 : 0;
  }
  if (pieceType === 'q') return extra.queenRayPreference === 'primary' ? 2 : 1;
  if (pieceType === 'b') return extra.diagonalGain || 0;
  return extra.tieBreak || 0;
}

function sliderPieces(chess, color) {
  const sliders = [];
  for (let rank = 1; rank <= 8; rank += 1) {
    for (const file of FILES) {
      const square = `${file}${rank}`;
      const piece = chess.get(square);
      if (piece?.color === color && ['q', 'r', 'b'].includes(piece.type)) {
        sliders.push({ square, type: piece.type });
      }
    }
  }
  return sliders;
}

function pawnUnlockCandidate(chess, move, color, moveHistory, priority, cache) {
  const inspected = inspectMove(chess, move);
  if (!inspected?.safe) return null;
  const activityTargets = [];
  let mobilityBefore = 0;
  let mobilityAfter = 0;
  let tieBreak = 0;

  for (const slider of sliderPieces(chess, color)) {
    const sleeping = isSleepingPiece(chess, slider.square, slider.type, color, moveHistory);
    if (priority === 1 ? !sleeping : sleeping) continue;
    const before = safeLegalDestinations(chess, slider.square, color, cache);
    const after = safeLegalDestinations(inspected.after, slider.square, color, cache);
    const gain = after.size - before.size;
    mobilityBefore += before.size;
    mobilityAfter += after.size;
    if (gain <= 0) continue;
    activityTargets.push({ square: slider.square, piece: slider.type, gain });
    tieBreak += candidateTieBreak(inspected.after, slider.type, slider.square, color, {
      queenRayPreference: slider.type === 'q' && queenActivityThreshold(inspected.after, slider.square).type === 'primary-ray' ? 'primary' : 'rank',
      diagonalGain: slider.type === 'b' ? gain : 0,
    });
  }

  const totalGain = mobilityAfter - mobilityBefore;
  if (!activityTargets.length || totalGain < 1) return null;
  const targetLabels = activityTargets.map((target) => `${target.piece}@${target.square} +${target.gain}`).join(', ');
  return makeCandidate(move, inspected, {
    category: 'pawn-unlocks-slider',
    priority,
    mobilityBefore,
    mobilityAfter,
    mobilityGain: totalGain,
    tieBreak,
    activityTargets,
    reason: `pawn opens safe activity for ${targetLabels}`,
  });
}

function directSleepingCandidate(chess, move, piece, color, cache) {
  const inspected = inspectMove(chess, move);
  if (!inspected?.safe) return null;
  const activity = mobilityGain(chess, inspected.after, move.from, move.to, color, cache);
  let category;
  let reason;
  let tieBreak = 0;
  let fileActivity = null;
  let queenRayPreference = null;
  let diagonalGain = null;

  if (piece.type === 'q') {
    const destinationActivity = queenActivityThreshold(inspected.after, move.to);
    if (!destinationActivity.qualifies || activity.gain < 2) return null;
    category = 'sleeping-queen';
    queenRayPreference = destinationActivity.type === 'primary-ray' ? 'primary' : 'rank-fallback';
    tieBreak = candidateTieBreak(inspected.after, 'q', move.to, color, { queenRayPreference });
    reason = `sleeping queen gains ${activity.gain} safe squares; ${queenRayPreference} threshold`;
  } else if (piece.type === 'r') {
    if (rookFileActivity(inspected.after, move.to) < 2 || activity.gain < 1) return null;
    category = 'sleeping-rook';
    fileActivity = rookFileType(inspected.after, move.to, color);
    tieBreak = candidateTieBreak(inspected.after, 'r', move.to, color);
    reason = `sleeping rook gains ${activity.gain} safe squares; ${fileActivity} file`;
  } else if (piece.type === 'n') {
    if (activity.gain < 1) return null;
    category = 'sleeping-knight';
    tieBreak = candidateTieBreak(inspected.after, 'n', move.to, color);
    reason = `sleeping knight gains ${activity.gain} safe squares${tieBreak ? '; central landing' : ''}`;
  } else if (piece.type === 'b') {
    if (activity.gain < 1) return null;
    category = 'sleeping-bishop';
    diagonalGain = activity.gain;
    tieBreak = candidateTieBreak(inspected.after, 'b', move.to, color, { diagonalGain });
    reason = `sleeping bishop gains ${diagonalGain} safe diagonal squares`;
  } else {
    return null;
  }

  return makeCandidate(move, inspected, {
    category,
    priority: 1,
    mobilityBefore: activity.before,
    mobilityAfter: activity.after,
    mobilityGain: activity.gain,
    tieBreak,
    fileActivity,
    queenRayPreference,
    diagonalGain,
    reason,
  });
}

function developedMinorCandidate(chess, move, piece, color, cache) {
  const inspected = inspectMove(chess, move);
  if (!inspected?.safe) return null;
  const activity = mobilityGain(chess, inspected.after, move.from, move.to, color, cache);
  if (activity.gain < 1) return null;

  if (piece.type === 'n') {
    if (!CENTRAL_KNIGHT_SQUARES.has(move.to) || !isForwardRank(color, move.from, move.to)) return null;
    return makeCandidate(move, inspected, {
      category: 'developed-knight-improvement',
      priority: 2,
      mobilityBefore: activity.before,
      mobilityAfter: activity.after,
      mobilityGain: activity.gain,
      tieBreak: 1,
      reason: `developed knight advances to ${move.to} and gains ${activity.gain} safe squares`,
    });
  }

  if (piece.type === 'b') {
    return makeCandidate(move, inspected, {
      category: 'developed-bishop-improvement',
      priority: 2,
      mobilityBefore: activity.before,
      mobilityAfter: activity.after,
      mobilityGain: activity.gain,
      diagonalGain: activity.gain,
      tieBreak: activity.gain,
      reason: `developed bishop gains ${activity.gain} safe diagonal squares`,
    });
  }
  return null;
}

function candidateComparator(a, b) {
  const mobilityOrder = b.mobilityGain - a.mobilityGain;
  if (mobilityOrder) return mobilityOrder;
  const tieBreakOrder = b.tieBreak - a.tieBreak;
  if (tieBreakOrder) return tieBreakOrder;
  const aMargin = a.seeSafetyMargin ?? Number.POSITIVE_INFINITY;
  const bMargin = b.seeSafetyMargin ?? Number.POSITIVE_INFINITY;
  if (aMargin !== bMargin) {
    if (aMargin === Number.POSITIVE_INFINITY) return -1;
    if (bMargin === Number.POSITIVE_INFINITY) return 1;
    return bMargin - aMargin;
  }
  return a.uci.localeCompare(b.uci);
}

function selectOne(candidates) {
  if (!candidates.length) return [];
  return [candidates.slice().sort(candidateComparator)[0]];
}

function isCandidateMove(move) {
  return !!move && !move.captured && !move.promotion && !isCastlingMove(move);
}

function analyzePositionInternal(fen, moveHistory = []) {
  const chess = cloneFromFen(fen);
  if (!chess) return null;
  const color = chess.turn();
  const legalMoves = chess.moves({ verbose: true })
    .filter((move) => allowsPinnedPieceOpportunity(chess, move));
  const activityCache = new Map();
  const priorityOne = [];

  // Priority 1: direct moves by sleeping home-square pieces.
  for (const move of legalMoves) {
    if (!isCandidateMove(move)) continue;
    const piece = chess.get(move.from);
    if (!piece || !['q', 'r', 'n', 'b'].includes(piece.type)) continue;
    if (!isSleepingPiece(chess, move.from, piece.type, color, moveHistory)) continue;
    const candidate = directSleepingCandidate(chess, move, piece, color, activityCache);
    if (candidate) priorityOne.push(candidate);
  }

  // A quiet pawn move also belongs to Priority 1 when it unlocks a sleeping
  // Queen, Rook, or Bishop and increases that slider's safe legal activity.
  for (const move of legalMoves) {
    if (!isCandidateMove(move) || chess.get(move.from)?.type !== 'p') continue;
    const candidate = pawnUnlockCandidate(chess, move, color, moveHistory, 1, activityCache);
    if (candidate) priorityOne.push(candidate);
  }
  if (priorityOne.length) return selectOne(priorityOne);

  const priorityTwo = [];
  // Priority 2 direct moves: only already-developed Knights and Bishops.
  for (const move of legalMoves) {
    if (!isCandidateMove(move)) continue;
    const piece = chess.get(move.from);
    if (!piece || !['n', 'b'].includes(piece.type)) continue;
    if (isSleepingPiece(chess, move.from, piece.type, color, moveHistory)) continue;
    const candidate = developedMinorCandidate(chess, move, piece, color, activityCache);
    if (candidate) priorityTwo.push(candidate);
  }

  // A quiet pawn move can improve an already-active slider only when Priority 1
  // produced no eligible move anywhere in the position.
  for (const move of legalMoves) {
    if (!isCandidateMove(move) || chess.get(move.from)?.type !== 'p') continue;
    const candidate = pawnUnlockCandidate(chess, move, color, moveHistory, 2, activityCache);
    if (candidate) priorityTwo.push(candidate);
  }
  return selectOne(priorityTwo);
}

function makeOpportunity(topicId, candidate) {
  const move = candidate.move;
  return {
    opportunityId: makeOpportunityId(topicId, move),
    topicId,
    from: move.from,
    to: move.to,
    promotion: null,
    san: move.san,
    piece: move.piece,
    canonicalMoveKey: `${move.from}${move.to}`,
    category: candidate.category,
    priority: candidate.priority,
    priorityTier: candidate.priorityTier,
    dangerSquare: null,
    see: candidate.see,
    seeSafetyMargin: candidate.seeSafetyMargin,
    mobilityBefore: candidate.mobilityBefore,
    mobilityAfter: candidate.mobilityAfter,
    mobilityGain: candidate.mobilityGain,
    fileActivity: candidate.fileActivity,
    queenRayPreference: candidate.queenRayPreference,
    diagonalGain: candidate.diagonalGain,
    activityTargets: candidate.activityTargets,
    reason: candidate.reason,
  };
}

function selectedMoveSummary(opportunity) {
  if (!opportunity) return null;
  return {
    san: opportunity.san,
    uci: `${opportunity.from}${opportunity.to}${opportunity.promotion || ''}`,
    priorityTier: opportunity.priorityTier,
    reason: opportunity.reason,
  };
}

export const developmentRule = {
  topicId: 'development',

  analyzePosition({ fen, topic, moveHistory } = {}) {
    const meta = topicMeta(topic);
    if (!cloneFromFen(fen)) {
      return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
    }
    const selected = analyzePositionInternal(fen, moveHistory) || [];
    const opportunities = selected.map((candidate) => makeOpportunity(meta.topicId, candidate));
    return {
      ...meta,
      opportunities,
      actualCount: opportunities.length,
      actualOpportunitiesKnown: true,
      selectedDevelopmentMove: selectedMoveSummary(opportunities[0]),
    };
  },

  validateSubmission({ fen, topic, submission, moveHistory } = {}) {
    const meta = topicMeta(topic);
    const legality = assessSubmissionLegality(fen, submission);
    if (!legality.chessLegal) {
      return { ...meta, status: SUBMISSION_STATUS.ILLEGAL, reason: legality.reason || 'illegal-move', message: legality.message || 'This move is not legal in the current position.', chessLegal: false, matchedOpportunityId: null, submission };
    }
    const candidates = analyzePositionInternal(fen, moveHistory) || [];
    const match = candidates.find(({ move }) => (
      move.from === legality.from
      && move.to === legality.to
      && String(move.promotion || '') === String(legality.promotion || '')
    ));
    if (!match) {
      return randomIncorrectResult({ ...meta, reason: 'not-selected-development-move', message: 'This legal move is not the selected best Development opportunity for this position.', chessLegal: true, matchedOpportunityId: null, submission, correctSan: legality.san });
    }
    const opportunity = makeOpportunity(meta.topicId, match);
    return okResult({ ...meta, reason: match.reason, message: `Correct: ${match.san} is the selected Priority ${match.priorityTier} Development opportunity.`, chessLegal: true, matchedOpportunityId: opportunity.opportunityId, matchedOpportunity: opportunity, submission, correctSan: legality.san });
  },
};
