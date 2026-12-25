import { SUBMISSION_STATUS, pendingDefinitionResult } from './ruleContract.js';
import { assessSubmissionLegality, topicMeta } from './chessHelpers.js';

/**
 * Generic pending-definition rule for topics whose detailed detection definitions
 * are not yet supplied. Used for Capture, Capture and Exchange, Threat, Check,
 * Development, and Pawn Spacing Advantage opportunity *discovery* where conditions
 * must not be invented (Phase 2 scope constraint).
 *
 * It still:
 * - preserves topic identity/label/scoring identity metadata
 * - assesses chess legality of submissions on cloned original FEN (never mutates board)
 * - reports deterministic pending-definition status (actual opportunities unknown)
 * - exposes submissionLimitPerPosition from config for UI/workflow enforcement
 */
export function makePendingDefinitionRule(topicId, { conceptNote } = {}) {
  return {
    topicId,

    analyzePosition({ topic }) {
      const meta = topicMeta(topic);
      return {
        ...meta,
        opportunities: [],
        actualCount: null,
        actualOpportunitiesKnown: false,
        pendingDefinition: true,
        reason: 'pending-detection-definition',
        message: conceptNote || 'Detection for this topic is not available yet.',
      };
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
          actualOpportunitiesKnown: false,
          pendingDefinition: true,
          submission,
        };
      }
      return pendingDefinitionResult({
        ...meta,
        reason: 'pending-detection-definition',
        message: conceptNote || 'Detection for this topic is not available yet, so this move cannot be validated as an opportunity match.',
        chessLegal: true,
        correctSan: legality.san,
        matchedOpportunityId: null,
        submission,
      });
    },
  };
}
