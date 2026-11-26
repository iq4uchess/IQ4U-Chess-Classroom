import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

/**
 * `Check` — giving check to the opponent's king.
 * Distinct from `check-handling` (responding to our own king in check) and
 * future `checkmate`. Separate rule ID/validation logic; never merged.
 *
 * A correct `Check` opportunity must be legal, give check, and leave the
 * checking piece on a safe landing square. Safety is evaluated by checking
 * whether the opponent has a legal move that captures the checking piece.
 */
function analyzeCheckMove(fen, move) {
  const clone = cloneFromFen(fen);
  if (!clone) return null;
  try {
    const played = clone.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    if (!played || !clone.inCheck()) return null;

    // After the move, the opponent is the side to move. Legal responses
    // correctly exclude pinned pieces and illegal king captures.
    const landingSquareUnsafe = clone.moves({ verbose: true }).some((response) => response.to === move.to);
    if (landingSquareUnsafe) return null;
    return played;
  } catch {
    return null;
  }
}

export const checkRule = {
  topicId: 'check',

  analyzePosition({ fen, topic }) {
    const meta = topicMeta(topic);
    const chess = cloneFromFen(fen);
    if (!chess) {
      return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
    }
    const moves = chess.moves({ verbose: true });
    const opportunities = [];
    for (const m of moves) {
      const played = analyzeCheckMove(fen, m);
      if (!played) continue;
      opportunities.push({
        opportunityId: makeOpportunityId(meta.topicId, m),
        topicId: meta.topicId,
        from: m.from,
        to: m.to,
        promotion: m.promotion || null,
        san: played.san,
        piece: played.piece,
        canonicalMoveKey: `${m.from}${m.to}${m.promotion ? String(m.promotion).toLowerCase() : ''}`,
        reason: 'gives-check-to-opponent-king',
      });
    }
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
    const analysis = this.analyzePosition({ fen, topic });
    if (analysis.reason === 'invalid-fen') {
      return { ...meta, status: SUBMISSION_STATUS.CONFIG_ERROR, reason: 'invalid-fen', chessLegal: false, submission };
    }
    const key = `${legality.from}${legality.to}${legality.promotion ? String(legality.promotion).toLowerCase() : ''}`;
    const match = analysis.opportunities.find((o) => o.canonicalMoveKey === key);
    if (!match) {
      return randomIncorrectResult({
        ...meta,
        reason: 'does-not-give-check',
        message: 'This move does not give check to the opponent king.',
        chessLegal: true,
        matchedOpportunityId: null,
        submission,
        correctSan: legality.san,
      });
    }
    return okResult({
      ...meta,
      reason: 'gives-check-to-opponent-king',
      message: 'Correct: this move gives check to the opponent king.',
      chessLegal: true,
      matchedOpportunityId: match.opportunityId,
      matchedOpportunity: match,
      submission,
      correctSan: legality.san,
    });
  },
};
