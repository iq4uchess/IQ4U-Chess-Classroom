import assert from 'node:assert/strict';
import test from 'node:test';
import {
  scoreOpportunitySearchPosition,
  scoreOpportunitySearchGame,
  scoreDecisionMakingGame,
  scoreOverallGame,
  scoreTrainingGame,
  countUniqueCorrectFound,
  classifyPositionAttempts,
} from '../src/utils/opportunityScoring.js';
import { SUBMISSION_STATUS } from '../src/utils/opportunityRules/ruleContract.js';

test('§11.3 exact per-position formula', () => {
  // BaseScore = (2/4)*100 = 50; Penalty = ((1*1 + 1*2)/4)*100 = 75; PositionScore = 0
  const r = scoreOpportunitySearchPosition({
    actualOpportunityCount: 4,
    uniqueCorrectFound: 2,
    randomWrongAttempts: 1,
    illegalAttempts: 1,
  });
  assert.equal(r.baseScore, 50);
  assert.equal(r.penalty, 75);
  assert.equal(r.positionScore, 0);
  assert.equal(r.includedInValidAverage, true);
});

test('§11.3 table-driven positions', () => {
  const cases = [
    { input: { actualOpportunityCount: 5, uniqueCorrectFound: 5, randomWrongAttempts: 0, illegalAttempts: 0 }, expect: { baseScore: 100, penalty: 0, positionScore: 100 } },
    { input: { actualOpportunityCount: 5, uniqueCorrectFound: 0, randomWrongAttempts: 0, illegalAttempts: 0 }, expect: { baseScore: 0, penalty: 0, positionScore: 0 } },
    { input: { actualOpportunityCount: 10, uniqueCorrectFound: 3, randomWrongAttempts: 2, illegalAttempts: 1 }, expect: { baseScore: 30, penalty: 40, positionScore: 0 } }, // 30 - 40 clamped
    { input: { actualOpportunityCount: 10, uniqueCorrectFound: 8, randomWrongAttempts: 1, illegalAttempts: 0 }, expect: { baseScore: 80, penalty: 10, positionScore: 70 } },
    { input: { actualOpportunityCount: 2, uniqueCorrectFound: 1, randomWrongAttempts: 0, illegalAttempts: 2 }, expect: { baseScore: 50, penalty: 200, positionScore: 0 } },
  ];
  for (const c of cases) {
    const r = scoreOpportunitySearchPosition(c.input);
    assert.equal(r.baseScore, c.expect.baseScore);
    assert.equal(r.penalty, c.expect.penalty);
    assert.equal(r.positionScore, c.expect.positionScore);
  }
});

test('unique-correct deduplication (§11.2) — duplicate correct submissions do not inflate same opportunity', () => {
  const unique = countUniqueCorrectFound([
    { status: SUBMISSION_STATUS.CORRECT, matchedOpportunityId: 'check-handling::e8d8::Kd8' },
    { status: SUBMISSION_STATUS.CORRECT, matchedOpportunityId: 'check-handling::e8d8::Kd8' },
    { status: SUBMISSION_STATUS.CORRECT, matchedOpportunityId: 'check-handling::e8f8::Kf8' },
    { status: SUBMISSION_STATUS.WRONG_CATEGORY, matchedOpportunityId: null },
  ], 3);
  assert.equal(unique, 2);

  const pos = scoreOpportunitySearchPosition({
    actualOpportunityCount: 3,
    correctMatches: [
      { status: SUBMISSION_STATUS.CORRECT, matchedOpportunityId: 't::a1a2::a2' },
      { status: SUBMISSION_STATUS.CORRECT, matchedOpportunityId: 't::a1a2::a2' },
    ],
  });
  assert.equal(pos.uniqueCorrectFound, 1);
  assert.ok(Math.abs(pos.baseScore - 100 / 3) < 1e-9);
});

test('one-attempt-one-classification and weights 1/2 (§11.1)', () => {
  const counts = classifyPositionAttempts([
    { status: SUBMISSION_STATUS.ILLEGAL },
    { status: SUBMISSION_STATUS.WRONG_CATEGORY },
    { status: SUBMISSION_STATUS.RANDOM_INCORRECT },
    { status: SUBMISSION_STATUS.CORRECT },
    { status: SUBMISSION_STATUS.PENDING_DEFINITION },
    { status: SUBMISSION_STATUS.CONFIG_ERROR },
  ]);
  assert.deepEqual(counts, { illegalAttempts: 1, randomWrongAttempts: 2 });
  // Deterministic priority: if an object has penalty.bucket illegal, treat as illegal even if mis-shaped.
  const illegalPriority = classifyPositionAttempts([{ status: SUBMISSION_STATUS.WRONG_CATEGORY, penalty: { bucket: 'illegal' } }]);
  assert.deepEqual(illegalPriority, { illegalAttempts: 1, randomWrongAttempts: 0 });
});

test('zero-actual positions excluded from valid average but wrong attempts penalized at game level (§11.3)', () => {
  const game = scoreOpportunitySearchGame([
    { actualOpportunityCount: 4, uniqueCorrectFound: 4, randomWrongAttempts: 0, illegalAttempts: 0 }, // 100
    { actualOpportunityCount: 2, uniqueCorrectFound: 1, randomWrongAttempts: 0, illegalAttempts: 0 }, // 50
    { actualOpportunityCount: 0, randomWrongAttempts: 1, illegalAttempts: 1 }, // excluded; contributes 3 weighted wrong
  ]);
  // ValidPositionAverage = (100 + 50) / 2 = 75
  // TotalValidActualOpportunities = 6
  // ZeroOpportunityPenalty = ((1*1 + 1*2)/6)*100 = 50
  // OpportunitySearchScore = max(0, 75 - 50) = 25
  assert.equal(game.available, true);
  assert.equal(game.validPositionCount, 2);
  assert.equal(game.totalValidActualOpportunities, 6);
  assert.equal(game.validPositionAverage, 75);
  assert.equal(game.zeroOpportunityPenalty, 50);
  assert.equal(game.opportunitySearchScore, 25);
});

test('no valid positions with wrong attempts => unavailable (unresolved fallback, no unapproved scale)', () => {
  const game = scoreOpportunitySearchGame([
    { actualOpportunityCount: 0, randomWrongAttempts: 2, illegalAttempts: 1 },
  ]);
  assert.equal(game.available, false);
  assert.equal(game.opportunitySearchScore, null);
  assert.equal(game.unavailableReason, 'no-valid-positions-unresolved-fallback');
});

test('no valid positions and no wrong attempts => unavailable (explicit)', () => {
  const game = scoreOpportunitySearchGame([{ actualOpportunityCount: 0, randomWrongAttempts: 0, illegalAttempts: 0 }]);
  assert.equal(game.available, false);
  assert.equal(game.unavailableReason, 'no-valid-positions');
});

test('unknown actual opportunities are explicit (not scored as zero-actual)', () => {
  const pos = scoreOpportunitySearchPosition({ actualOpportunitiesKnown: false, actualCount: null });
  assert.equal(pos.includedInValidAverage, false);
  assert.equal(pos.positionScore, null);
  assert.equal(pos.unavailableReason, 'actual-opportunities-unknown');
});

test('DM score input model: averages completed valid turn scores; missing/unavailable explicit', () => {
  const dm = scoreDecisionMakingGame([
    { decisionMakingScore: 100 },
    { dmScore: 80 },
    { completed: false, decisionMakingScore: 0 },
    { available: false, unavailableReason: 'engine-timeout' },
  ]);
  assert.equal(dm.available, true);
  assert.equal(dm.validTurnCount, 2);
  assert.equal(dm.decisionMakingScore, 90);
  const missing = scoreDecisionMakingGame([{ completed: true }]);
  assert.equal(missing.available, false);
  assert.equal(missing.turns[0].reason, 'dm-score-missing');
});

test('Overall is 50/50; missing component => unavailable, never silently zeroed', () => {
  const ok = scoreOverallGame({ opportunitySearchScore: 80, decisionMakingScore: 60 });
  assert.equal(ok.available, true);
  assert.equal(ok.overallScore, 70);
  const missing = scoreOverallGame({ opportunitySearchScore: 80 });
  assert.equal(missing.available, false);
  assert.equal(missing.overallScore, null);
  assert.match(missing.unavailableReason, /decision-making-unavailable/);
  const fromObjects = scoreOverallGame({
    opportunitySearch: { available: false, unavailableReason: 'no-valid-positions' },
    decisionMaking: { available: true, decisionMakingScore: 90 },
  });
  assert.equal(fromObjects.available, false);
});

test('scoreTrainingGame composes OS/DM/overall', () => {
  const r = scoreTrainingGame({
    positions: [{ actualOpportunityCount: 2, uniqueCorrectFound: 2 }],
    decisionMakingTurns: [{ decisionMakingScore: 50 }],
  });
  assert.equal(r.opportunitySearch.opportunitySearchScore, 100);
  assert.equal(r.decisionMaking.decisionMakingScore, 50);
  assert.equal(r.overall.overallScore, 75);
});

test('scores are clamped 0-100', () => {
  const pos = scoreOpportunitySearchPosition({ actualOpportunityCount: 1, uniqueCorrectFound: 5, randomWrongAttempts: 0, illegalAttempts: 0 });
  assert.equal(pos.positionScore, 100);
  const overall = scoreOverallGame({ opportunitySearchScore: 150, decisionMakingScore: -10 });
  assert.equal(overall.overallScore, 50); // 0.5*100 + 0.5*0
});
