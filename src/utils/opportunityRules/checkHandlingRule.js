import {
  SUBMISSION_STATUS,
  configErrorResult,
  okResult,
  pendingDefinitionResult,
  randomIncorrectResult,
  wrongCategoryResult,
} from './ruleContract.js';
import {
  assessSubmissionLegality,
  cloneFromFen,
  makeOpportunityId,
  topicMeta,
} from './chessHelpers.js';

/**
 * Check Handling / `Is Our King in Check` (same concept, one scoring identity).
 * Rule ID `check-handling`.
 *
 * Confirmed behavior (§5.3/§6.2) — no invented conditions:
 * 1) Inspect whether student's own king is currently in check in original FEN.
 * 2) If in check, identify legal moves that resolve the check.
 * 3) Only those legal check-resolving moves qualify as correct submissions.
 * 4) If not in check, no applicable check-handling opportunity for that position.
 * 5) Never mutate the actual board during Opportunity Search.
 */
export const checkHandlingRule = {
  topicId: 'check-handling',

  analyzePosition({ fen, topic }) {
    const meta = topicMeta(topic);
    const chess = cloneFromFen(fen);
    if (!chess) {
      return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
    }
    if (!chess.inCheck()) {
      // Step 4: not in check => no applicable check-handling opportunity.
      return { ...meta, opportunities: [], actualCount: 0, actualOpportunitiesKnown: true, inCheck: false };
    }
    // Step 2/3: in check, legal moves from this position are check-resolving moves.
    const moves = chess.moves({ verbose: true });
    const opportunities = moves.map((m) => ({
      opportunityId: makeOpportunityId(meta.topicId, m),
      topicId: meta.topicId,
      from: m.from,
      to: m.to,
      promotion: m.promotion || null,
      san: m.san,
      piece: m.piece,
      canonicalMoveKey: `${m.from}${m.to}${m.promotion ? String(m.promotion).toLowerCase() : ''}`,
      reason: 'legal-check-resolving-move',
    }));
    return { ...meta, opportunities, actualCount: opportunities.length, actualOpportunitiesKnown: true, inCheck: true };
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
    if (analysis.reason === 'invalid-fen') return configErrorResult({ ...meta, reason: 'invalid-fen', submission });
    if (!analysis.inCheck) {
      return wrongCategoryResult({
        ...meta,
        reason: 'king-not-in-check',
        message: 'Our king is not in check, so this topic has no check-handling move here.',
        chessLegal: true,
        matchedOpportunityId: null,
        submission,
        correctSan: legality.san,
      });
    }
    const match = analysis.opportunities.find((o) => o.canonicalMoveKey === `${legality.from}${legality.to}${legality.promotion ? String(legality.promotion).toLowerCase() : ''}`);
    if (!match) {
      // Should not occur because legal moves are resolving moves when in check, but be explicit.
      return wrongCategoryResult({
        ...meta,
        reason: 'not-check-resolving-move',
        message: 'This move does not resolve check against our king.',
        chessLegal: true,
        matchedOpportunityId: null,
        submission,
        correctSan: legality.san,
      });
    }
    return okResult({
      ...meta,
      reason: 'legal-check-resolving-move',
      message: 'Correct: this move resolves check against our king.',
      chessLegal: true,
      matchedOpportunityId: match.opportunityId,
      matchedOpportunity: match,
      submission,
      correctSan: legality.san,
    });
  },
};
