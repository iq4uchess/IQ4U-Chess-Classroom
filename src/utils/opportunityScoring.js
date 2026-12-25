import { SUBMISSION_STATUS, classifyAttemptPenalty } from './opportunityRules/ruleContract.js';

/**
 * Opportunity Training scoring (Phase 3) — pure utilities.
 *
 * Implements EXACT restored Opportunity Search formula (§11.3):
 *   BaseScore = (UniqueCorrectFound / ActualOpportunityCount) × 100
 *   Penalty   = ((RandomWrongAttempts × 1) + (IllegalAttempts × 2)) / ActualOpportunityCount × 100
 *   PositionScore = max(0, BaseScore - Penalty)
 *
 * - No configurable search penalty scale.
 * - One attempt receives exactly one classification (§11.1/Phase 2).
 * - Duplicate correct submissions do not inflate the same actual opportunity (§11.2):
 *   unique by matchedOpportunityId.
 * - Zero-actual positions excluded from valid-position average; their wrong attempts
 *   are normalized against TotalValidActualOpportunities and subtracted at game level.
 * - Entire game with no valid positions is unresolved (no unapproved fallback denominator).
 */

function clampScore(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

function toNonNegativeInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

/** Accuracy for one opportunity-search position; illegal attempts carry double weight. */
export function calculateSearchAccuracy({
  actualOpportunityCount,
  uniqueCorrectFound,
  randomWrongAttempts = 0,
  illegalAttempts = 0,
  actualOpportunitiesKnown = true,
} = {}) {
  const wrong = toNonNegativeInt(randomWrongAttempts);
  const illegal = toNonNegativeInt(illegalAttempts);
  const actualKnown = actualOpportunitiesKnown !== false && actualOpportunityCount != null;
  if (!actualKnown) {
    return {
      available: false,
      accuracy: null,
      uniqueCorrectFound: toNonNegativeInt(uniqueCorrectFound),
      actualOpportunityCount: null,
      randomWrongAttempts: wrong,
      illegalAttempts: illegal,
      unavailableReason: 'actual-opportunities-unknown',
    };
  }

  const total = toNonNegativeInt(actualOpportunityCount);
  const correct = Math.min(total, toNonNegativeInt(uniqueCorrectFound));
  if (total === 0) {
    return {
      available: false,
      accuracy: null,
      uniqueCorrectFound: correct,
      actualOpportunityCount: total,
      randomWrongAttempts: wrong,
      illegalAttempts: illegal,
      weightedAttemptCount: wrong + (illegal * 2),
      unavailableReason: 'no-opportunities',
    };
  }

  const weightedAttemptCount = wrong + (illegal * 2);
  const baseAccuracy = (correct / total) * 100;
  const penalty = (weightedAttemptCount / total) * 100;
  return {
    available: true,
    accuracy: Math.round(Math.max(0, baseAccuracy - penalty) * 10) / 10,
    uniqueCorrectFound: correct,
    actualOpportunityCount: total,
    randomWrongAttempts: wrong,
    illegalAttempts: illegal,
    weightedAttemptCount,
    denominator: total,
    unavailableReason: null,
  };
}

const SEARCH_ACCURACY_EXCLUDED_TOPIC_IDS = new Set(['development', 'pawn-spacing-advantage']);

/** Score submitted search moves against the precomputed position opportunity list. */
export function calculateSearchAccuracyForBatch(batch) {
  const analysis = batch?.analysis;
  const topicResults = Array.isArray(analysis?.topics)
    ? analysis.topics
    : Object.values(analysis?.opportunitiesByTopic || {});
  const scoredTopics = topicResults.filter((topic) => (
    !SEARCH_ACCURACY_EXCLUDED_TOPIC_IDS.has(topic.topicId || topic.id)
    && topic.actualOpportunitiesKnown !== false
    && topic.actualCount != null
  ));
  const actualOpportunityCount = scoredTopics.reduce((total, topic) => total + (Number(topic.actualCount) || 0), 0);
  const scoredOpportunities = scoredTopics.flatMap((topic) => (topic.opportunities || []).map((opportunity) => ({
    ...opportunity,
    topicId: opportunity.topicId || topic.topicId || topic.id,
  })));
  const results = batch?.results || [];
  const uniqueCorrectIds = new Set();
  let randomWrongAttempts = 0;
  let illegalAttempts = 0;

  for (const result of results) {
    const submission = result.submission || {};
    // These topics remain visible in the training workflow, but are outside the
    // agreed Search Accuracy denominator and must not add score penalties either.
    if (SEARCH_ACCURACY_EXCLUDED_TOPIC_IDS.has(submission.topicId || result.topicId)) continue;
    const submittedLegality = typeof submission.chessLegal === 'boolean'
      ? submission.chessLegal
      : typeof submission.original?.chessLegal === 'boolean'
        ? submission.original.chessLegal
        : null;
    if (submittedLegality === false || (submittedLegality == null && result.status === SUBMISSION_STATUS.ILLEGAL)) {
      illegalAttempts += 1;
      continue;
    }
    const from = String(submission.from || '').toLowerCase();
    const to = String(submission.to || '').toLowerCase();
    const promotion = String(submission.promotion || '').toLowerCase();
    const san = String(submission.san || '').trim();
    const matchesSubmittedMove = (opportunity) => {
      const acceptedMoves = Array.isArray(opportunity.acceptableMoves) && opportunity.acceptableMoves.length
        ? opportunity.acceptableMoves
        : [opportunity];
      return acceptedMoves.some((move) => (
        (from && to
          && String(move.from || '').toLowerCase() === from
          && String(move.to || '').toLowerCase() === to
          && String(move.promotion || '').toLowerCase() === promotion)
        || (san && String(move.san || '').trim() === san)
      ));
    };
    const matchingOpportunities = scoredOpportunities.filter(matchesSubmittedMove);
    const matchedOpportunity = matchingOpportunities.find((opportunity) => opportunity.topicId === submission.topicId);
    if (matchedOpportunity) {
      // One legal board move can satisfy separate topic opportunities. Credit
      // every scored opportunity for that move once the submitted topic itself
      // validates, instead of requiring the student to enter the same move twice.
      matchingOpportunities.forEach((opportunity) => {
        uniqueCorrectIds.add(opportunity.opportunityId || `${opportunity.topicId}:${opportunity.from}${opportunity.to}`);
      });
    } else {
      randomWrongAttempts += 1;
    }
  }
  return calculateSearchAccuracy({
    actualOpportunityCount,
    uniqueCorrectFound: uniqueCorrectIds.size,
    randomWrongAttempts,
    illegalAttempts,
    actualOpportunitiesKnown: scoredTopics.length > 0,
  });
}

function normalizeStatus(result) {
  if (typeof result === 'string') return result;
  return result?.status ?? result?.result?.status ?? null;
}

function normalizeMatchedOpportunityId(result) {
  if (!result || typeof result !== 'object') return null;
  return result.matchedOpportunityId ?? result.result?.matchedOpportunityId ?? null;
}

/**
 * Count wrong attempts for one position with deterministic one-attempt-one-classification.
 * Accepts:
 * - Phase 2 submission results (`status`, optional `penalty` from classifyAttemptPenalty)
 * - plain status strings
 * - explicit pre-counts `{ randomWrongAttempts, illegalAttempts }` (trusted structural input)
 */
export function classifyPositionAttempts(attemptsOrCounts = []) {
  if (
    attemptsOrCounts &&
    !Array.isArray(attemptsOrCounts) &&
    typeof attemptsOrCounts === 'object' &&
    ('randomWrongAttempts' in attemptsOrCounts || 'illegalAttempts' in attemptsOrCounts)
  ) {
    return {
      randomWrongAttempts: toNonNegativeInt(attemptsOrCounts.randomWrongAttempts),
      illegalAttempts: toNonNegativeInt(attemptsOrCounts.illegalAttempts),
    };
  }

  const attempts = Array.isArray(attemptsOrCounts) ? attemptsOrCounts : [];
  let randomWrongAttempts = 0;
  let illegalAttempts = 0;

  for (const attempt of attempts) {
    const status = normalizeStatus(attempt);
    if (!status) continue;
    if (status === SUBMISSION_STATUS.CORRECT) continue;

    // Deterministic priority: illegal chess legality => weight 2; else wrong => weight 1.
    const penalty =
      attempt && typeof attempt === 'object' && attempt.penalty?.bucket
        ? attempt.penalty
        : classifyAttemptPenalty({ status });
    if (penalty.bucket === 'illegal') illegalAttempts += 1;
    else if (penalty.bucket === 'randomWrong') randomWrongAttempts += 1;
  }

  return { randomWrongAttempts, illegalAttempts };
}

/**
 * §11.2: unique actual opportunities correctly matched, by stable opportunity identity.
 * Accepts array of correct results/IDs or precomputed unique count.
 */
export function countUniqueCorrectFound(correctMatchesOrCount, actualOpportunityCount) {
  const cap = Math.max(0, toNonNegativeInt(actualOpportunityCount));
  if (typeof correctMatchesOrCount === 'number') {
    return Math.min(cap, Math.max(0, toNonNegativeInt(correctMatchesOrCount)));
  }
  const list = Array.isArray(correctMatchesOrCount) ? correctMatchesOrCount : [];
  const ids = new Set();
  for (const item of list) {
    if (typeof item === 'string' && item) {
      ids.add(item);
      continue;
    }
    const status = normalizeStatus(item);
    if (status && status !== SUBMISSION_STATUS.CORRECT) continue;
    const id = normalizeMatchedOpportunityId(item);
    if (id) ids.add(String(id));
  }
  return Math.min(cap, ids.size);
}

/**
 * Exact per-position Opportunity Search score (§11.3/§11.4).
 */
export function scoreOpportunitySearchPosition(input = {}) {
  const actualOpportunityCount = input.actualOpportunityCount ?? input.actualCount;
  const actualKnown = input.actualOpportunitiesKnown !== false && actualOpportunityCount != null;
  const actualCount = toNonNegativeInt(actualOpportunityCount);

  if (!actualKnown) {
    return {
      kind: 'position',
      actualOpportunitiesKnown: false,
      actualOpportunityCount: null,
      includedInValidAverage: false,
      uniqueCorrectFound: 0,
      randomWrongAttempts: 0,
      illegalAttempts: 0,
      baseScore: null,
      penalty: null,
      positionScore: null,
      zeroOpportunityPenaltyContribution: null,
      unavailableReason: 'actual-opportunities-unknown',
    };
  }

  const { randomWrongAttempts, illegalAttempts } = classifyPositionAttempts(
    input.attempts ?? {
      randomWrongAttempts: input.randomWrongAttempts,
      illegalAttempts: input.illegalAttempts,
    }
  );

  if (actualCount <= 0) {
    return {
      kind: 'position',
      actualOpportunitiesKnown: true,
      actualOpportunityCount: 0,
      includedInValidAverage: false,
      uniqueCorrectFound: 0,
      randomWrongAttempts,
      illegalAttempts,
      baseScore: null,
      penalty: null,
      positionScore: null,
      zeroOpportunityPenaltyContribution: {
        randomWrongAttempts,
        illegalAttempts,
        weightedWrongAttempts: randomWrongAttempts * 1 + illegalAttempts * 2,
      },
    };
  }

  const uniqueCorrectFound = countUniqueCorrectFound(
    input.uniqueCorrectFound ?? input.correctMatches ?? input.correctSubmissions,
    actualCount
  );

  const baseScore = (uniqueCorrectFound / actualCount) * 100;
  const weightedWrongAttempts = randomWrongAttempts * 1 + illegalAttempts * 2;
  const penalty = (weightedWrongAttempts / actualCount) * 100;
  const positionScore = clampScore(baseScore - penalty);

  return {
    kind: 'position',
    actualOpportunitiesKnown: true,
    actualOpportunityCount: actualCount,
    includedInValidAverage: true,
    uniqueCorrectFound,
    randomWrongAttempts,
    illegalAttempts,
    weightedWrongAttempts,
    baseScore: clampScore(baseScore),
    penalty: Math.max(0, penalty),
    positionScore,
    zeroOpportunityPenaltyContribution: null,
  };
}

/**
 * Game-level Opportunity Search score (§11.3/§11.6).
 * No unapproved fallback when there are no valid positions.
 */
export function scoreOpportunitySearchGame(positionInputs = []) {
  const positions = Array.isArray(positionInputs) ? positionInputs.map(scoreOpportunitySearchPosition) : [];
  const validPositions = positions.filter((p) => p.includedInValidAverage);
  const zeroPositions = positions.filter((p) => p.actualOpportunitiesKnown && p.actualOpportunityCount === 0);
  const unknownPositions = positions.filter((p) => !p.actualOpportunitiesKnown);

  const totalValidActualOpportunities = validPositions.reduce((sum, p) => sum + p.actualOpportunityCount, 0);
  const zeroPosRandomWrongAttempts = zeroPositions.reduce((sum, p) => sum + p.randomWrongAttempts, 0);
  const zeroPosIllegalAttempts = zeroPositions.reduce((sum, p) => sum + p.illegalAttempts, 0);
  const zeroWeightedWrongAttempts = zeroPosRandomWrongAttempts * 1 + zeroPosIllegalAttempts * 2;

  let opportunitySearchScore = null;
  let available = true;
  let unavailableReason = null;
  let validPositionAverage = null;
  let zeroOpportunityPenalty = 0;

  if (validPositions.length === 0) {
    // §11.3/§11.5: unresolved pending approval when denominator undefined. No unapproved Q/scale.
    available = false;
    unavailableReason =
      zeroWeightedWrongAttempts > 0
        ? 'no-valid-positions-unresolved-fallback'
        : 'no-valid-positions';
  } else {
    validPositionAverage = validPositions.reduce((sum, p) => sum + p.positionScore, 0) / validPositions.length;
    zeroOpportunityPenalty =
      totalValidActualOpportunities > 0
        ? (zeroWeightedWrongAttempts / totalValidActualOpportunities) * 100
        : 0; // guarded by validPositions.length > 0
    opportunitySearchScore = clampScore(validPositionAverage - zeroOpportunityPenalty);
  }

  return {
    kind: 'game-opportunity-search',
    available,
    unavailableReason,
    opportunitySearchScore,
    positionCount: positions.length,
    validPositionCount: validPositions.length,
    zeroOpportunityPositionCount: zeroPositions.length,
    unknownPositionCount: unknownPositions.length,
    totalValidActualOpportunities,
    validPositionAverage: validPositionAverage == null ? null : clampScore(validPositionAverage),
    zeroOpportunityPenalty: Math.max(0, zeroOpportunityPenalty),
    zeroPosRandomWrongAttempts,
    zeroPosIllegalAttempts,
    positions,
    formula: {
      perPosition: 'BaseScore=(UniqueCorrectFound/ActualOpportunityCount)*100; Penalty=((RandomWrongAttempts*1)+(IllegalAttempts*2))/ActualOpportunityCount*100; PositionScore=max(0,BaseScore-Penalty)',
      gameLevel: 'ValidPositionAverage=average(valid PositionScores); ZeroOpportunityPenalty=((ZeroPosRandomWrongAttempts*1)+(ZeroPosIllegalAttempts*2))/TotalValidActualOpportunities*100; OpportunitySearchScore=max(0,ValidPositionAverage-ZeroOpportunityPenalty)',
      noAdditionalPenaltyScale: true,
    },
  };
}

/**
 * Decision Making score input model (Phase 3).
 * Pure aggregation only: accepts completed valid turn DM scores already produced by
 * later phases. CPL conversion and illegal DM attempt numeric penalty are NOT applied
 * here (awaiting approval / Phase 5) — this avoids inventing formulas.
 */
export function scoreDecisionMakingGame(turnInputs = []) {
  const turns = Array.isArray(turnInputs) ? turnInputs : [];
  const completed = [];
  for (const turn of turns) {
    if (!turn || typeof turn !== 'object') continue;
    if (turn.completed === false || turn.excluded === true) continue;
    const raw = turn.decisionMakingScore ?? turn.dmScore ?? turn.score;
    if (turn.available === false) {
      completed.push({ available: false, reason: turn.unavailableReason || 'dm-score-unavailable' });
      continue;
    }
    if (raw == null) {
      // Missing component: keep explicit, do not silently coerce to 0.
      completed.push({ available: false, reason: 'dm-score-missing' });
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      completed.push({ available: false, reason: 'dm-score-invalid' });
      continue;
    }
    completed.push({ available: true, score: clampScore(n) });
  }

  const valid = completed.filter((t) => t.available);
  if (valid.length === 0) {
    return {
      kind: 'game-decision-making',
      available: false,
      unavailableReason: 'no-completed-valid-dm-turns',
      decisionMakingScore: null,
      completedTurnCount: completed.length,
      validTurnCount: 0,
      turns: completed,
    };
  }

  const decisionMakingScore = clampScore(valid.reduce((sum, t) => sum + t.score, 0) / valid.length);
  return {
    kind: 'game-decision-making',
    available: true,
    unavailableReason: null,
    decisionMakingScore,
    completedTurnCount: completed.length,
    validTurnCount: valid.length,
    turns: completed,
  };
}

/**
 * Overall = 0.5 * OpportunitySearch + 0.5 * DecisionMaking.
 * Missing/unavailable components: mark Overall unavailable with explicit reason;
 * do not silently average with zero.
 */
export function scoreOverallGame({
  opportunitySearch,
  decisionMaking,
  opportunitySearchScore,
  decisionMakingScore,
} = {}) {
  const os =
    opportunitySearch && typeof opportunitySearch === 'object'
      ? opportunitySearch
      : opportunitySearchScore != null
        ? { available: true, opportunitySearchScore }
        : { available: false, unavailableReason: 'opportunity-search-missing' };
  const dm =
    decisionMaking && typeof decisionMaking === 'object'
      ? decisionMaking
      : decisionMakingScore != null
        ? { available: true, decisionMakingScore }
        : { available: false, unavailableReason: 'decision-making-missing' };

  const osScore = os.available ? Number(os.opportunitySearchScore) : NaN;
  const dmScore = dm.available ? Number(dm.decisionMakingScore) : NaN;
  const osOk = Number.isFinite(osScore);
  const dmOk = Number.isFinite(dmScore);

  if (!os.available || !osOk || !dm.available || !dmOk) {
    return {
      kind: 'game-overall',
      available: false,
      unavailableReason: !os.available || !osOk
        ? `opportunity-search-unavailable:${os.unavailableReason || 'unknown'}`
        : `decision-making-unavailable:${dm.unavailableReason || 'unknown'}`,
      overallScore: null,
      opportunitySearch: os,
      decisionMaking: dm,
      formula: '0.5*OpportunitySearch + 0.5*DecisionMaking',
    };
  }

  return {
    kind: 'game-overall',
    available: true,
    unavailableReason: null,
    overallScore: clampScore(0.5 * clampScore(osScore) + 0.5 * clampScore(dmScore)),
    opportunitySearch: os,
    decisionMaking: dm,
    formula: '0.5*OpportunitySearch + 0.5*DecisionMaking',
  };
}

export function scoreTrainingGame({ positions = [], decisionMakingTurns = [] } = {}) {
  const opportunitySearch = scoreOpportunitySearchGame(positions);
  const decisionMaking = scoreDecisionMakingGame(decisionMakingTurns);
  const overall = scoreOverallGame({ opportunitySearch, decisionMaking });
  return { opportunitySearch, decisionMaking, overall };
}

export const opportunityScoring = {
  clampScore,
  classifyAttemptPenalty,
  classifyPositionAttempts,
  countUniqueCorrectFound,
  scoreOpportunitySearchPosition,
  scoreOpportunitySearchGame,
  scoreDecisionMakingGame,
  scoreOverallGame,
  scoreTrainingGame,
};

export default opportunityScoring;
