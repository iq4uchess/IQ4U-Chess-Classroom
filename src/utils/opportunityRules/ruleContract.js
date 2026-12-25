/**
 * Opportunity rule contracts/taxonomy (Phase 2).
 *
 * Statuses align with plan §5.2/§11: correct, wrong-category, random-incorrect, illegal.
 * Deterministic per-attempt classification priority for scoring helpers:
 * 1) illegal chess legality => `illegal` (weight 2)
 * 2) wrong for topic / random incorrect => `wrong-category` or `random-incorrect` (weight 1)
 * 3) correct => no wrong penalty
 */

export const SUBMISSION_STATUS = Object.freeze({
  CORRECT: 'correct',
  WRONG_CATEGORY: 'wrong-category',
  RANDOM_INCORRECT: 'random-incorrect',
  ILLEGAL: 'illegal',
  CONFIG_ERROR: 'config-error',
  PENDING_DEFINITION: 'pending-definition',
});

export const WRONG_PENALTY_WEIGHT = Object.freeze({
  [SUBMISSION_STATUS.ILLEGAL]: 2,
  [SUBMISSION_STATUS.WRONG_CATEGORY]: 1,
  [SUBMISSION_STATUS.RANDOM_INCORRECT]: 1,
  [SUBMISSION_STATUS.CORRECT]: 0,
  [SUBMISSION_STATUS.CONFIG_ERROR]: 0,
  [SUBMISSION_STATUS.PENDING_DEFINITION]: 0,
});

export function classifyAttemptPenalty(submissionResult) {
  const status = submissionResult?.status;
  if (status === SUBMISSION_STATUS.ILLEGAL) {
    return { status, weight: 2, bucket: 'illegal' };
  }
  if (status === SUBMISSION_STATUS.WRONG_CATEGORY) {
    return { status, weight: 1, bucket: 'randomWrong' };
  }
  if (status === SUBMISSION_STATUS.RANDOM_INCORRECT) {
    return { status, weight: 1, bucket: 'randomWrong' };
  }
  return { status: status || SUBMISSION_STATUS.CONFIG_ERROR, weight: 0, bucket: 'none' };
}

export function okResult(base) {
  return {
    status: SUBMISSION_STATUS.CORRECT,
    reason: 'matched-opportunity',
    message: 'This move matches an opportunity for this topic.',
    matchedOpportunityId: null,
    correctSan: null,
    ...base,
  };
}

export function wrongCategoryResult(base) {
  return {
    status: SUBMISSION_STATUS.WRONG_CATEGORY,
    reason: 'wrong-category',
    message: 'This move does not match this topic.',
    matchedOpportunityId: null,
    ...base,
  };
}

export function randomIncorrectResult(base) {
  return {
    status: SUBMISSION_STATUS.RANDOM_INCORRECT,
    reason: 'random-incorrect',
    message: 'This move does not match an opportunity for this topic.',
    matchedOpportunityId: null,
    ...base,
  };
}

export function illegalResult(base) {
  return {
    status: SUBMISSION_STATUS.ILLEGAL,
    reason: 'illegal-move',
    message: 'This move is not legal in the current position.',
    matchedOpportunityId: null,
    chessLegal: false,
    ...base,
  };
}

export function configErrorResult(base) {
  return {
    status: SUBMISSION_STATUS.CONFIG_ERROR,
    reason: 'unknown-topic',
    message: 'This topic is not configured.',
    matchedOpportunityId: null,
    ...base,
  };
}

export function pendingDefinitionResult(base) {
  return {
    status: SUBMISSION_STATUS.PENDING_DEFINITION,
    reason: 'pending-detection-definition',
    message: 'Detection for this topic is not available yet.',
    matchedOpportunityId: null,
    actualOpportunitiesKnown: false,
    ...base,
  };
}
