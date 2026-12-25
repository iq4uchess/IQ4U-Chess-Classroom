import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

const FILES = 'abcdefgh';

function boardSquares() {
  return [...FILES].flatMap((file) => Array.from({ length: 8 }, (_, index) => `${file}${index + 1}`));
}

function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

function withTurn(chess, color) {
  const parts = chess.fen().split(' ');
  parts[1] = color;
  return cloneFromFen(parts.join(' '));
}

const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });

function pieceValue(piece) {
  return PIECE_VALUES[piece?.type || piece] || 0;
}

function exchangeBalance(chess, targetSquare) {
  const captures = chess.moves({ verbose: true }).filter((move) => (
    move.to === targetSquare && !!move.captured
  ));
  let best = 0;
  for (const move of captures) {
    const capturedValue = pieceValue(chess.get(targetSquare));
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      if (!played) continue;
      best = Math.max(best, capturedValue - exchangeBalance(next, targetSquare));
    } catch {
      // Ignore malformed candidates; chess.js legal moves are authoritative.
    }
  }
  return best;
}

function captureSee(chess, move) {
  const capturedValue = pieceValue(chess.get(move.to));
  const after = cloneFromFen(chess.fen());
  if (!after) return null;
  try {
    const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    if (!played) return null;
    return capturedValue - exchangeBalance(after, move.to);
  } catch {
    return null;
  }
}

function castlingRestrictions(chess, moveHistory = []) {
  const sanMoves = (Array.isArray(moveHistory) ? moveHistory : [])
    .map((move) => String(move?.san || move?.notation || move || '').trim().toUpperCase());
  const restrictions = {
    kingSide: sanMoves.some((san) => san === 'O-O' || san === '0-0'),
    queenSide: sanMoves.some((san) => san === 'O-O-O' || san === '0-0-0'),
  };
  if (!sanMoves.length) {
    const kingSquare = boardSquares().find((square) => chess.get(square)?.type === 'k' && chess.get(square)?.color === chess.turn());
    restrictions.kingSide = ['g1', 'g8'].includes(kingSquare);
    restrictions.queenSide = ['c1', 'c8'].includes(kingSquare);
  }
  return restrictions;
}

function isCastledKingPawn(square, restrictions) {
  const file = square?.[0];
  if (restrictions.kingSide && ['f', 'g', 'h'].includes(file)) return true;
  if (restrictions.queenSide && ['a', 'b', 'c'].includes(file)) return true;
  return false;
}

function landingSafe(chess, square, opponentColor) {
  const opponent = withTurn(chess, opponentColor);
  if (!opponent) return false;
  return opponent.moves({ verbose: true })
    .filter((move) => move.to === square && !!move.captured)
    .every((move) => {
      const see = captureSee(opponent, move);
      return see != null && see < 0;
    });
}

function makeOpportunity(topicId, move, topicMetaValue) {
  return {
    opportunityId: makeOpportunityId(topicId, move),
    topicId,
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    san: move.san,
    piece: move.piece,
    flags: move.flags || '',
    canonicalMoveKey: `${move.from}${move.to}${move.promotion ? String(move.promotion).toLowerCase() : ''}`,
    advanceRank: Number(move.to[1]),
    reason: 'maximum-safe-pawn-advance',
    ...topicMetaValue,
  };
}

function findBestPawnMove(fen, moveHistory) {
  const chess = cloneFromFen(fen);
  if (!chess) return null;
  const color = chess.turn();
  const opponentColor = oppositeColor(color);
  const restrictions = castlingRestrictions(chess, moveHistory);
  const candidates = chess.moves({ verbose: true })
    .filter((move) => move.piece === 'p' && !move.captured)
    .filter((move) => !isCastledKingPawn(move.from, restrictions))
    .filter((move) => {
      const after = cloneFromFen(fen);
      if (!after) return false;
      try {
        after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
        return landingSafe(after, move.to, opponentColor);
      } catch {
        return false;
      }
    });
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    const rankA = Number(a.to[1]);
    const rankB = Number(b.to[1]);
    const rankDifference = color === 'w' ? rankB - rankA : rankA - rankB;
    if (rankDifference) return rankDifference;
    const promotionValues = { q: 4, r: 3, b: 2, n: 1 };
    const promotionDifference = (promotionValues[b.promotion] || 0) - (promotionValues[a.promotion] || 0);
    if (promotionDifference) return promotionDifference;
    return `${a.from}${a.to}${a.promotion || ''}`.localeCompare(`${b.from}${b.to}${b.promotion || ''}`);
  });
  return candidates[0];
}

export const pawnSpacingAdvantageRule = {
  topicId: 'pawn-spacing-advantage',

  analyzePosition({ fen, topic, moveHistory }) {
    const meta = topicMeta(topic);
    const move = findBestPawnMove(fen, moveHistory);
    if (!move) return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: true };
    return { ...meta, opportunities: [makeOpportunity(meta.topicId, move, {})], actualCount: 1, actualOpportunitiesKnown: true };
  },

  validateSubmission({ fen, topic, submission, moveHistory }) {
    const meta = topicMeta(topic);
    const legality = assessSubmissionLegality(fen, submission);
    if (!legality.chessLegal) {
      return {
        ...meta,
        status: SUBMISSION_STATUS.ILLEGAL,
        reason: legality.reason || 'illegal-move',
        message: legality.message || 'This move is not legal in the current position.',
        chessLegal: false,
        matchedOpportunityId: null,
        submission,
      };
    }
    const bestMove = findBestPawnMove(fen, moveHistory);
    const matches = bestMove
      && bestMove.from === legality.from
      && bestMove.to === legality.to
      && String(bestMove.promotion || '') === String(legality.promotion || '');
    if (!matches) {
      return randomIncorrectResult({
        ...meta,
        reason: legality.move?.piece !== 'p' || legality.move?.captured ? 'not-safe-maximum-pawn-advance' : 'not-selected-pawn-advance',
        message: 'This move is legal but is not the selected safe maximum pawn advance.',
        chessLegal: true,
        matchedOpportunityId: null,
        submission,
        correctSan: legality.san,
      });
    }
    const opportunity = makeOpportunity(meta.topicId, bestMove, {});
    return okResult({
      ...meta,
      reason: 'maximum-safe-pawn-advance',
      message: 'Correct: this is the selected safe maximum pawn advance.',
      chessLegal: true,
      matchedOpportunityId: opportunity.opportunityId,
      matchedOpportunity: opportunity,
      submission,
      correctSan: legality.san,
    });
  },
};

