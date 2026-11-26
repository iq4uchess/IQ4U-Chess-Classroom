import { Chess } from 'chess.js';
import { PLAY_TRAINING_TOPICS } from '../config/playTrainingTopics.js';
import { getRuleForTopicId } from '../utils/opportunityRules/ruleRegistry.js';
import {
  SUBMISSION_STATUS,
  classifyAttemptPenalty,
  configErrorResult,
} from '../utils/opportunityRules/ruleContract.js';
import { assessSubmissionLegality, cloneFromFen, topicMeta } from '../utils/opportunityRules/chessHelpers.js';

/**
 * Opportunity Rule Engine (Phase 2) — engine-free.
 *
 * Uses chess.js on cloned positions from original FEN only. Never mutates a live
 * chessRef/Chessground. No chess-engine evaluation is used for opportunity truth.
 */

function normalizeTopics(topics) {
  if (!Array.isArray(topics)) return [];
  return topics
    .map((t) => {
      if (typeof t === 'string') return PLAY_TRAINING_TOPICS[t] || { id: t };
      if (t && typeof t.id === 'string') return { ...(PLAY_TRAINING_TOPICS[t.id] || {}), ...t };
      return null;
    })
    .filter(Boolean);
}

function normalizeSubmission(submission = {}) {
  const from = typeof submission.from === 'string' ? submission.from.trim().toLowerCase() : undefined;
  const to = typeof submission.to === 'string' ? submission.to.trim().toLowerCase() : undefined;
  const san = typeof submission.san === 'string' ? submission.san.trim() : undefined;
  const attemptedSan = typeof submission.attemptedSan === 'string' ? submission.attemptedSan.trim() : undefined;
  return {
    submissionId: submission.submissionId ?? null,
    topicId: submission.topicId ?? null,
    from,
    to,
    piece: submission.piece ?? null,
    san,
    attemptedSan,
    promotion: submission.promotion ?? null,
    order: submission.order ?? null,
    createdAt: submission.createdAt ?? null,
    // Category-specific structured payload (preserved/extensible; rules may read it).
    data: submission.data && typeof submission.data === 'object' ? submission.data : undefined,
    original: submission,
  };
}

export function analyzePosition({ fen, topics, topicIds, levelConfig, moveHistory } = {}) {
  const resolvedTopics = normalizeTopics(topics || topicIds || levelConfig?.topics || []);
  const board = cloneFromFen(fen);
  if (!board) {
    return {
      ok: false,
      fen,
      reason: 'invalid-fen',
      topics: [],
      opportunitiesByTopic: {},
      totalActualCount: 0,
      allActualOpportunitiesKnown: false,
    };
  }
  const opportunitiesByTopic = {};
  const topicResults = [];
  let totalActualCount = 0;
  let allActualOpportunitiesKnown = true;

  for (const topic of resolvedTopics) {
    const rule = getRuleForTopicId(topic.id);
    if (!rule) {
      const meta = topicMeta(topic);
      const err = {
        ...meta,
        opportunities: [],
        actualCount: 0,
        actualOpportunitiesKnown: false,
        reason: 'unknown-topic-rule',
      };
      opportunitiesByTopic[topic.id] = err;
      topicResults.push(err);
      allActualOpportunitiesKnown = false;
      continue;
    }
    const result = rule.analyzePosition({ fen, topic, moveHistory });
    opportunitiesByTopic[topic.id] = result;
    topicResults.push(result);
    if (result.actualOpportunitiesKnown === false || result.actualCount == null) {
      allActualOpportunitiesKnown = false;
    } else {
      totalActualCount += Number(result.actualCount) || 0;
    }
  }

  return {
    ok: true,
    fen,
    topics: topicResults,
    opportunitiesByTopic,
    totalActualCount,
    allActualOpportunitiesKnown,
  };
}

export function validateSubmission({ fen, topicId, submission, topic, moveHistory } = {}) {
  const effectiveTopic = topic || PLAY_TRAINING_TOPICS[topicId] || { id: topicId };
  const rule = getRuleForTopicId(effectiveTopic.id || topicId);
  const normalized = normalizeSubmission(submission);
  normalized.topicId = normalized.topicId || effectiveTopic.id || topicId || null;

  if (!rule) {
    return {
      ...configErrorResult({ topicId: effectiveTopic.id || topicId, submission: normalized }),
      topicLabel: effectiveTopic.label || effectiveTopic.id || topicId,
      opportunityName: effectiveTopic.opportunityName || effectiveTopic.label || effectiveTopic.id || topicId,
      scoringIdentity: effectiveTopic.scoringIdentity || effectiveTopic.id || topicId,
    };
  }

  const result = rule.validateSubmission({ fen, topic: effectiveTopic, submission: normalized, moveHistory });
  const penalty = classifyAttemptPenalty(result);
  return {
    ...result,
    topicId: effectiveTopic.id || topicId,
    topicLabel: effectiveTopic.label || effectiveTopic.id || topicId,
    opportunityName: effectiveTopic.opportunityName || effectiveTopic.label || effectiveTopic.id || topicId,
    scoringIdentity: effectiveTopic.scoringIdentity || effectiveTopic.id || topicId,
    submissionLimitPerPosition: effectiveTopic.submissionLimitPerPosition ?? null,
    submission: normalized,
    penalty,
  };
}

export function validateSubmissionBatch({ fen, topics, submissions, moveHistory, analysis: precomputedAnalysis } = {}) {
  const topicList = normalizeTopics(topics);
  const topicMap = new Map(topicList.map((t) => [t.id, t]));
  const analysis = precomputedAnalysis || analyzePosition({ fen, topics: topicList, moveHistory });
  const normalizedSubs = Array.isArray(submissions) ? submissions.map(normalizeSubmission) : [];

  // Submission limit metadata enforcement (structural): report violations; do not invent UX.
  const countsByTopic = new Map();
  const submissionLimitViolations = [];
  for (const sub of normalizedSubs) {
    const topic = topicMap.get(sub.topicId);
    if (!topic) continue;
    const limit = topic.submissionLimitPerPosition;
    if (limit == null) continue;
    const n = (countsByTopic.get(topic.id) || 0) + 1;
    countsByTopic.set(topic.id, n);
    if (n > limit) {
      submissionLimitViolations.push({
        submissionId: sub.submissionId,
        topicId: topic.id,
        limit,
        count: n,
        reason: 'submission-limit-exceeded',
      });
    }
  }

  const results = normalizedSubs.map((sub) => {
    const topic = topicMap.get(sub.topicId) || PLAY_TRAINING_TOPICS[sub.topicId] || { id: sub.topicId };
    return validateSubmission({ fen, topicId: sub.topicId, topic, submission: sub, moveHistory });
  });

  // One-to-one matching summary by actual opportunity identity.
  const matchedByOpportunityId = new Map();
  for (const r of results) {
    if (r.status === SUBMISSION_STATUS.CORRECT && r.matchedOpportunityId) {
      const arr = matchedByOpportunityId.get(r.matchedOpportunityId) || [];
      arr.push(r.submission?.submissionId ?? null);
      matchedByOpportunityId.set(r.matchedOpportunityId, arr);
    }
  }
  const uniqueCorrectOpportunityIds = [...matchedByOpportunityId.keys()];

  const penaltyCounts = results.reduce(
    (acc, r) => {
      if (r.penalty?.bucket === 'illegal') acc.illegalAttempts += 1;
      else if (r.penalty?.bucket === 'randomWrong') acc.randomWrongAttempts += 1;
      else if (r.status === SUBMISSION_STATUS.CORRECT) acc.correctSubmissions += 1;
      return acc;
    },
    { correctSubmissions: 0, illegalAttempts: 0, randomWrongAttempts: 0 }
  );

  return {
    ok: analysis.ok,
    fen,
    analysis,
    results,
    submissionLimitViolations,
    summary: {
      submissionCount: results.length,
      ...penaltyCounts,
      uniqueCorrectFound: uniqueCorrectOpportunityIds.length,
      uniqueCorrectOpportunityIds,
      matchedByOpportunityId: Object.fromEntries(matchedByOpportunityId.entries()),
      allActualOpportunitiesKnown: analysis.allActualOpportunitiesKnown,
      actualOpportunityCount: analysis.allActualOpportunitiesKnown ? analysis.totalActualCount : null,
    },
  };
}

export const opportunityRuleEngine = {
  analyzePosition,
  validateSubmission,
  validateSubmissionBatch,
};

export default opportunityRuleEngine;
