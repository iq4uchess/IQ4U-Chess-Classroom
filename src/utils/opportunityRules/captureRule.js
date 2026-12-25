import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { allowsPinnedPieceOpportunity, assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });

function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

function movePieceValue(move) {
  return PIECE_VALUES[move.promotion || move.piece] || 0;
}

function captureSquare(move) {
  // In en passant, the captured pawn is not on the move destination square.
  return move.flags?.includes?.('e') ? `${move.to[0]}${move.from[1]}` : move.to;
}

function findMatchingMove(chess, move) {
  return chess.moves({ verbose: true }).find((candidate) => (
    candidate.from === move.from
      && candidate.to === move.to
      && String(candidate.promotion || '') === String(move.promotion || '')
  )) || null;
}

/**
 * Static Exchange Evaluation on one destination square. The side to move may
 * decline the exchange (score 0), or choose its best legal capture on the
 * square. This keeps pinned attackers and illegal king recaptures out.
 */
function exchangeBalance(chess, targetSquare) {
  const captures = chess.moves({ verbose: true }).filter((move) => (
    move.to === targetSquare && !!move.captured
  ));
  let best = 0;
  for (const move of captures) {
    const capturedValue = PIECE_VALUES[chess.get(targetSquare)?.type] || 0;
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || undefined,
      });
      if (!played) continue;
      best = Math.max(best, capturedValue - exchangeBalance(next, targetSquare));
    } catch {
      // Ignore a malformed candidate; chess.js legal moves are authoritative.
    }
  }
  return best;
}

function calculateSee(chess, move) {
  const capturedValue = PIECE_VALUES[chess.get(captureSquare(move))?.type || move.captured] || 0;
  const after = cloneFromFen(chess.fen());
  if (!after) return null;
  try {
    const played = after.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion || undefined,
    });
    if (!played) return null;
    const promotionGain = move.promotion
      ? (PIECE_VALUES[move.promotion] || 0) - PIECE_VALUES.p
      : 0;
    return capturedValue + promotionGain - exchangeBalance(after, move.to);
  } catch {
    return null;
  }
}

/**
 * Inspect the opponent's immediate legal replies after a capture. The reply
 * SEE is measured on every capture target, not only the capturing move's
 * landing square, so discovered attacks on other material are included.
 */
function inspectImmediateReplies(chess) {
  let bestCaptureReply = null;
  let bestCaptureReplyGain = 0;
  let immediateMate = false;

  for (const reply of chess.moves({ verbose: true })) {
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({ from: reply.from, to: reply.to, promotion: reply.promotion || undefined });
      if (!played) continue;
      if (next.isCheckmate()) immediateMate = true;
    } catch {
      continue;
    }

    if (!reply.captured) continue;
    const replyGain = calculateSee(chess, reply);
    if (Number.isFinite(replyGain) && replyGain > bestCaptureReplyGain) {
      bestCaptureReplyGain = replyGain;
      bestCaptureReply = reply;
    }
  }

  return { bestCaptureReply, bestCaptureReplyGain, immediateMate };
}

function classifyCapture(fen, move) {
  const chess = cloneFromFen(fen);
  if (!chess || !move) return null;
  const legalMove = findMatchingMove(chess, move);
  if (!legalMove || !legalMove.captured) return null;
  if (!allowsPinnedPieceOpportunity(chess, legalMove)) {
    return { qualifies: false, reason: 'pinned-piece-without-discovered-attack' };
  }

  const capturedSquare = captureSquare(legalMove);
  const movingColor = chess.turn();
  const opponentColor = oppositeColor(movingColor);
  const capturedValue = PIECE_VALUES[legalMove.captured] || 0;
  const capturingValue = movePieceValue(legalMove);
  const beforeCaptureDefenders = chess.attackers(capturedSquare, opponentColor);
  const see = calculateSee(chess, legalMove);
  const initialCaptureGain = capturedValue + (legalMove.promotion
    ? (PIECE_VALUES[legalMove.promotion] || 0) - PIECE_VALUES.p
    : 0);
  const after = cloneFromFen(chess.fen());
  let friendlyDefenderSquares = [];
  let enemyAttackerSquares = [];
  let legalRecaptureSquares = [];
  let replyAnalysis = { bestCaptureReply: null, bestCaptureReplyGain: 0, immediateMate: false };
  if (after) {
    try {
      after.move({ from: legalMove.from, to: legalMove.to, promotion: legalMove.promotion || undefined });
      friendlyDefenderSquares = after.attackers(legalMove.to, movingColor);
      enemyAttackerSquares = after.attackers(legalMove.to, opponentColor);
      legalRecaptureSquares = after.moves({ verbose: true })
        .filter((response) => response.to === legalMove.to && !!response.captured)
        .map((response) => response.from);
      replyAnalysis = inspectImmediateReplies(after);
    } catch {
      // Keep the optional analysis fields empty.
    }
  }
  const netSee = initialCaptureGain - replyAnalysis.bestCaptureReplyGain;

  return {
    legalMove,
    capturedSquare,
    defenderSquares: beforeCaptureDefenders,
    defended: beforeCaptureDefenders.length > 0,
    friendlyDefenderSquares,
    enemyAttackerSquares,
    legalRecaptureSquares,
    capturedValue,
    capturingValue,
    see,
    initialCaptureGain,
    opponentBestReply: replyAnalysis.bestCaptureReply,
    opponentReplyGain: replyAnalysis.bestCaptureReplyGain,
    immediateMate: replyAnalysis.immediateMate,
    netSee,
    qualifies: !replyAnalysis.immediateMate && netSee >= 0,
    reason: replyAnalysis.immediateMate
      ? 'allows-immediate-checkmate'
      : netSee < 0
        ? 'negative-see-capture'
        : 'capture-survives-immediate-reply',
  };
}

function makeCaptureOpportunity(topicId, move, classification) {
  return {
    opportunityId: makeOpportunityId(topicId, move),
    topicId,
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    san: move.san,
    piece: move.piece,
    captured: move.captured,
    capturedPiece: move.captured,
    flags: move.flags || '',
    canonicalMoveKey: `${move.from}${move.to}${move.promotion ? String(move.promotion).toLowerCase() : ''}`,
    capturedSquare: classification.capturedSquare,
    defended: classification.defended,
    defenderSquares: classification.defenderSquares,
    capturingValue: classification.capturingValue,
    capturedValue: classification.capturedValue,
    reason: classification.reason,
    see: classification.see,
    netSee: classification.netSee,
    opponentReplyGain: classification.opponentReplyGain,
    opponentBestReply: classification.opponentBestReply ? {
      from: classification.opponentBestReply.from,
      to: classification.opponentBestReply.to,
      san: classification.opponentBestReply.san,
    } : null,
    immediateMate: classification.immediateMate,
    friendlyDefenderSquares: classification.friendlyDefenderSquares,
    enemyAttackerSquares: classification.enemyAttackerSquares,
    legalRecaptureSquares: classification.legalRecaptureSquares,
  };
}

export function createCaptureRule(topicId) {
  return {
    topicId,

    analyzePosition({ fen, topic }) {
      const meta = topicMeta(topic);
      const chess = cloneFromFen(fen);
      if (!chess) {
        return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
      }
      const opportunities = chess.moves({ verbose: true })
        .filter((move) => !!move.captured)
        .map((move) => ({ move, classification: classifyCapture(fen, move) }))
        .filter(({ classification }) => classification?.qualifies)
        .map(({ move, classification }) => makeCaptureOpportunity(meta.topicId, move, classification));
      return { ...meta, opportunities, actualCount: opportunities.length, actualOpportunitiesKnown: true };
    },

    validateSubmission({ fen, topic, submission }) {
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
      if (!legality.move?.captured) {
        return randomIncorrectResult({
          ...meta,
          reason: 'does-not-capture',
          message: 'This legal move does not capture an opponent piece.',
          chessLegal: true,
          matchedOpportunityId: null,
          submission,
          correctSan: legality.san,
        });
      }
      const classification = classifyCapture(fen, legality.move);
      if (!classification?.qualifies) {
        return randomIncorrectResult({
          ...meta,
          reason: classification?.reason || 'unsafe-after-opponent-reply',
          message: classification?.reason === 'pinned-piece-without-discovered-attack'
            ? 'A pinned piece only qualifies here when its move reveals a discovered attack or gives double check.'
            : classification?.immediateMate
              ? 'This capture allows an immediate checkmate.'
              : 'This capture loses material to the opponent’s best immediate reply.',
          see: classification?.see ?? null,
          netSee: classification?.netSee ?? null,
          opponentReplyGain: classification?.opponentReplyGain ?? null,
          opponentBestReply: classification?.opponentBestReply || null,
          chessLegal: true,
          matchedOpportunityId: null,
          submission,
          correctSan: legality.san,
        });
      }
      const opportunity = makeCaptureOpportunity(meta.topicId, legality.move, classification);
      return okResult({
        ...meta,
        reason: classification.reason,
        message: 'Correct: this is an undefended, equal-value, or higher-value capture.',
        chessLegal: true,
        matchedOpportunityId: opportunity.opportunityId,
        matchedOpportunity: opportunity,
        submission,
        correctSan: legality.san,
      });
    },
  };
}

export const captureRule = createCaptureRule('capture');
export const captureAndExchangeRule = createCaptureRule('capture-and-exchange');

