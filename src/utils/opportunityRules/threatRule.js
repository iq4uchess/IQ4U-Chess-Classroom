import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { allowsPinnedPieceOpportunity, assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });

function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

function pieceValue(piece) {
  return PIECE_VALUES[piece?.type || piece] || 0;
}

function withTurn(chess, color) {
  const parts = chess.fen().split(' ');
  parts[1] = color;
  return cloneFromFen(parts.join(' '));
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

function findMove(chess, from, to, promotion = '') {
  return chess.moves({ verbose: true }).find((move) => (
    move.from === from
      && move.to === to
      && String(move.promotion || '') === String(promotion || '')
  )) || null;
}

function captureSquare(move) {
  return move.flags?.includes?.('e') ? `${move.to[0]}${move.from[1]}` : move.to;
}

function getFreeCaptureTargets(chess) {
  const movingColor = chess.turn();
  const opponentColor = oppositeColor(movingColor);
  return new Set(chess.moves({ verbose: true })
    .filter((move) => !!move.captured)
    .filter((move) => chess.get(captureSquare(move))?.type !== 'k')
    .filter((move) => chess.attackers(captureSquare(move), opponentColor).length === 0)
    .map((move) => captureSquare(move)));
}

function calculateCaptureSee(chess, move) {
  const targetPiece = chess.get(move.to);
  const capturedValue = pieceValue(targetPiece);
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

function getProfitableMajorPieceCaptureKeys(chess, movingColor) {
  const opponentTurn = withTurn(chess, oppositeColor(movingColor));
  if (!opponentTurn) return new Set();
  return new Set(opponentTurn.moves({ verbose: true }).filter((move) => {
    if (!move.captured) return false;
    const capturedPiece = opponentTurn.get(captureSquare(move));
    // Threat moves should not count as safe opportunities when they leave a
    // freely capturable minor or major piece behind. SEE allows exchanges
    // where the opponent's capturing piece can be recaptured.
    if (!capturedPiece || !['n', 'b', 'r', 'q'].includes(capturedPiece.type)) return false;
    return calculateCaptureSee(opponentTurn, move) > 0;
  }).map((move) => `${move.from}:${captureSquare(move)}`));
}

function analyzeThreatTargets(position, attackerSquare, movingColor, freeCaptureTargets) {
  const attacker = position?.get(attackerSquare);
  if (!attacker || attacker.color !== movingColor) return [];
  const opponentColor = oppositeColor(movingColor);
  const moverTurn = withTurn(position, movingColor);
  const opponentTurn = withTurn(position, opponentColor);
  if (!moverTurn || !opponentTurn) return [];

  const legalTargetMoves = moverTurn.moves({ verbose: true }).filter((candidate) => (
    candidate.from === attackerSquare && !!candidate.captured
  ));
  const landingRecaptures = opponentTurn.moves({ verbose: true }).filter((response) => (
    response.to === attackerSquare && !!response.captured
  ));
  const landingSafe = landingRecaptures.length === 0;
  const landingSee = landingSafe ? 0 : -exchangeBalance(opponentTurn, attackerSquare);
  const targets = [];

  for (const targetMove of legalTargetMoves) {
    const targetPiece = position.get(targetMove.to);
    if (!targetPiece || targetPiece.color === movingColor || targetPiece.type === 'k') continue;
    // Keep the existing Threat-only suppression for currently free captures.
    // Capture and Exchange detection and scoring are owned by captureRule.js.
    if (freeCaptureTargets.has(targetMove.to)) continue;

    const targetValue = pieceValue(targetPiece);
    const attackingValue = pieceValue(attacker);
    const defenderSquares = position.attackers(targetMove.to, opponentColor);
    const defended = defenderSquares.length > 0;
    const targetSee = defended && attackingValue > targetValue
      ? calculateCaptureSee(moverTurn, targetMove)
      : null;
    const targetSeeAcceptable = targetSee == null || targetSee >= 0;
    if (landingSee < 0 || !targetSeeAcceptable) continue;

    targets.push({
      square: targetMove.to,
      piece: targetPiece.type,
      value: targetValue,
      defended,
      defenderSquares,
      attackingValue,
      landingSafe,
      landingSee,
      targetSee,
      reason: targetSee != null || !landingSafe ? 'threat-see-nonnegative' : 'legal-safe-threat',
    });
  }
  return targets;
}

function analyzeThreatMove(fen, move, freeCaptureTargets = new Set()) {
  const before = cloneFromFen(fen);
  if (!before || !move) return null;
  const legalMove = findMove(before, move.from, move.to, move.promotion);
  if (!legalMove) return null;
  if (!allowsPinnedPieceOpportunity(before, legalMove)) return null;
  const movingColor = before.turn();
  // Snapshot valid threats from this exact piece before it moves. Comparing
  // validated target opportunities (rather than raw attacks) lets a previously
  // unsafe attack count if this move makes it safe, while preventing an old
  // threat from being counted again merely because the piece moved along its ray.
  const existingTargets = new Set(analyzeThreatTargets(
    before,
    legalMove.from,
    movingColor,
    freeCaptureTargets,
  ).map((target) => target.square));
  const after = cloneFromFen(fen);
  if (!after) return null;
  const existingProfitableCaptures = getProfitableMajorPieceCaptureKeys(before, movingColor);

  try {
    const played = after.move({ from: legalMove.from, to: legalMove.to, promotion: legalMove.promotion || undefined });
    if (!played) return null;
    const newProfitableCaptures = getProfitableMajorPieceCaptureKeys(after, movingColor);
    if ([...newProfitableCaptures].some((key) => !existingProfitableCaptures.has(key))) return null;
    const targets = analyzeThreatTargets(after, legalMove.to, movingColor, freeCaptureTargets)
      .filter((target) => !existingTargets.has(target.square));

    if (!targets.length) return null;
    return { played, targets };
  } catch {
    return null;
  }
}

function makeThreatOpportunity(topicId, move, analysis) {
  return {
    opportunityId: makeOpportunityId(topicId, move),
    topicId,
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    san: analysis.played.san,
    piece: analysis.played.piece,
    canonicalMoveKey: `${move.from}${move.to}${move.promotion ? String(move.promotion).toLowerCase() : ''}`,
    targets: analysis.targets,
    reason: analysis.targets.some((target) => target.reason === 'threat-see-nonnegative')
      ? 'threat-see-nonnegative'
      : 'legal-safe-threat',
  };
}

export const threatRule = {
  topicId: 'threat',

  analyzePosition({ fen, topic }) {
    const meta = topicMeta(topic);
    const chess = cloneFromFen(fen);
    if (!chess) {
      return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
    }
    const freeCaptureTargets = getFreeCaptureTargets(chess);
    const opportunities = chess.moves({ verbose: true })
      .map((move) => ({ move, analysis: analyzeThreatMove(fen, move, freeCaptureTargets) }))
      .filter(({ analysis }) => !!analysis)
      .map(({ move, analysis }) => makeThreatOpportunity(meta.topicId, move, analysis));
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
    const source = cloneFromFen(fen);
    const freeCaptureTargets = source ? getFreeCaptureTargets(source) : new Set();
    const analysis = analyzeThreatMove(fen, legality.move, freeCaptureTargets);
    if (!analysis) {
      return randomIncorrectResult({
        ...meta,
        reason: 'does-not-threaten-piece',
        message: 'This legal move does not create a valid threat to an opponent piece.',
        chessLegal: true,
        matchedOpportunityId: null,
        submission,
        correctSan: legality.san,
      });
    }
    const opportunity = makeThreatOpportunity(meta.topicId, legality.move, analysis);
    return okResult({
      ...meta,
      reason: opportunity.reason,
      message: 'Correct: this move creates a valid threat to an opponent piece.',
      chessLegal: true,
      matchedOpportunityId: opportunity.opportunityId,
      matchedOpportunity: opportunity,
      submission,
      correctSan: legality.san,
    });
  },
};

