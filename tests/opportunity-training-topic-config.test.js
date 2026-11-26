import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PLAY_TRAINING_CONFIG_VERSION,
  PLAY_TRAINING_LEVELS,
  PLAY_TRAINING_REPLACEMENTS,
  PLAY_TRAINING_TOPICS,
} from '../src/config/playTrainingTopics.js';
import {
  applyTopicGuards,
  getTopicById,
  isLevelConfigured,
  resolveTrainingLevel,
} from '../src/utils/playTrainingTopicResolver.js';

test('Phase 1 config: confirmed Level 1–3 canonical ordered topic lists (§6.1, v1.5 naming preserved)', () => {
  assert.equal(PLAY_TRAINING_CONFIG_VERSION, 1);
  assert.deepEqual(PLAY_TRAINING_LEVELS[1].topicIds, ['material-in-danger', 'check-handling', 'capture', 'threat']);
  assert.deepEqual(PLAY_TRAINING_LEVELS[2].topicIds, ['material-in-danger', 'check-handling', 'check', 'capture-and-exchange', 'threat']);
  assert.deepEqual(PLAY_TRAINING_LEVELS[3].topicIds, [
    'material-in-danger',
    'check-handling',
    'check',
    'capture-and-exchange',
    'threat',
    'development',
    'pawn-spacing-advantage',
  ]);
  assert.equal(PLAY_TRAINING_LEVELS[1].canonical, true);
  assert.equal(PLAY_TRAINING_LEVELS[2].canonical, true);
  assert.equal(PLAY_TRAINING_LEVELS[3].canonical, true);
});

test('Phase 1 config: Check Handling / Is Our King in Check — same concept, one topic entry, one scoring identity', () => {
  const t = PLAY_TRAINING_TOPICS['check-handling'];
  assert.ok(t);
  assert.equal(t.id, 'check-handling');
  assert.equal(t.label, 'Is Our King in Check');
  assert.equal(t.opportunityName, 'Check Handling');
  assert.equal(t.ruleId, 'check-handling');
  assert.equal(t.scoringIdentity, 'check-handling');
  assert.equal(t.requiredInEveryLevel, true);
  assert.equal(Object.hasOwn(PLAY_TRAINING_TOPICS, 'is-our-king-in-check'), false);
  assert.equal(Object.hasOwn(PLAY_TRAINING_TOPICS, 'checkHandling'), false);
});

test('Phase 2 config: Material in Danger is present in every configured level', () => {
  const topic = PLAY_TRAINING_TOPICS['material-in-danger'];
  assert.equal(topic.label, 'Is Our Material in Danger');
  assert.equal(topic.requiredInEveryLevel, true);
  for (const level of [1, 2, 3]) assert.ok(PLAY_TRAINING_LEVELS[level].topicIds.includes('material-in-danger'));
});

test('Phase 1 config: Check Handling behavior steps recorded (§5.3/§6.2) without invented conditions', () => {
  const def = PLAY_TRAINING_TOPICS['check-handling'].definition;
  assert.equal(def.inspectOwnKingInCheckInOriginalFen, true);
  assert.equal(def.ifInCheckIdentifyLegalResolvingMoves, true);
  assert.equal(def.onlyLegalResolvingMovesCorrect, true);
  assert.equal(def.ifNotInCheckNoApplicableOpportunity, true);
  assert.equal(def.neverMutateActualBoardDuringSearch, true);
  assert.equal(def.steps.length, 5);
});

test('Phase 1 config: distinct concepts — check-handling / check / checkmate separate rule IDs', () => {
  assert.deepEqual(PLAY_TRAINING_TOPICS['check-handling'].distinctFrom, ['check', 'checkmate']);
  assert.deepEqual(PLAY_TRAINING_TOPICS.check.distinctFrom, ['check-handling', 'checkmate']);
  assert.equal(PLAY_TRAINING_TOPICS.check.label, 'Check');
  assert.notEqual(PLAY_TRAINING_TOPICS.check.id, 'check-handling');
});

test('Phase 1 config: Capture and Exchange replaces Capture from L2 onward (never both)', () => {
  assert.deepEqual(PLAY_TRAINING_REPLACEMENTS, [{ fromLevel: 2, replaces: 'capture', with: 'capture-and-exchange' }]);
  assert.equal(PLAY_TRAINING_TOPICS.capture.activeThroughLevel, 1);
  assert.equal(PLAY_TRAINING_TOPICS['capture-and-exchange'].activeFromLevel, 2);
  assert.equal(PLAY_TRAINING_TOPICS['capture-and-exchange'].replaces, 'capture');
  assert.ok(!PLAY_TRAINING_LEVELS[2].topicIds.includes('capture'));
  assert.ok(!PLAY_TRAINING_LEVELS[3].topicIds.includes('capture'));
  assert.ok(PLAY_TRAINING_LEVELS[2].topicIds.includes('capture-and-exchange'));
  assert.ok(PLAY_TRAINING_LEVELS[3].topicIds.includes('capture-and-exchange'));
});

test('Phase 1 config: Development and Pawn Spacing Advantage — one submission per position + confirmed definitions/priorities', () => {
  const dev = PLAY_TRAINING_TOPICS.development;
  assert.equal(dev.submissionLimitPerPosition, 1);
  assert.deepEqual(dev.priority, [
    'Develop sleeping material. It must move at least 3 squares in a single direction to become active.',
    'For already developed material, choose a safe landing square that allows the piece to reach the highest rank.',
  ]);
  const psa = PLAY_TRAINING_TOPICS['pawn-spacing-advantage'];
  assert.equal(psa.submissionLimitPerPosition, 1);
  assert.equal(psa.definition, 'Select a pawn move with a safe landing square that can reach the highest rank.');
});

test('Phase 1 config: Levels 4–20 unconfigured', () => {
  for (let i = 4; i <= 20; i++) {
    assert.equal(PLAY_TRAINING_LEVELS[i].configured, false, `level ${i} should be unconfigured`);
    assert.deepEqual(PLAY_TRAINING_LEVELS[i].topicIds, [], `level ${i} should have empty topicIds`);
  }
});

test('resolver: returns canonical order for L1–L3 with no duplicates/reordering', () => {
  assert.deepEqual(resolveTrainingLevel(1).topicIds, ['material-in-danger', 'check-handling', 'capture', 'threat']);
  assert.deepEqual(resolveTrainingLevel(2).topicIds, ['material-in-danger', 'check-handling', 'check', 'capture-and-exchange', 'threat']);
  assert.deepEqual(resolveTrainingLevel(3).topicIds, [
    'material-in-danger',
    'check-handling',
    'check',
    'capture-and-exchange',
    'threat',
    'development',
    'pawn-spacing-advantage',
  ]);
  for (const l of [1, 2, 3]) {
    const r = resolveTrainingLevel(l);
    assert.equal(r.ok, true);
    assert.equal(r.configured, true);
    assert.equal(r.canonical, true);
    assert.equal(r.error, null);
  }
});

test('resolver: check-handling resolves to topic displayed as Is Our King in Check and present in every configured level', () => {
  for (const l of [1, 2, 3]) {
    const r = resolveTrainingLevel(l);
    const topic = r.topics.find((entry) => entry.id === 'check-handling');
    assert.ok(topic);
    assert.equal(topic.label, 'Is Our King in Check');
    assert.equal(topic.opportunityName, 'Check Handling');
    assert.equal(topic.scoringIdentity, 'check-handling');
  }
});

test('resolver: replacement/dedup guards never duplicate and never reorder canonical list', () => {
  const guarded = applyTopicGuards(['check-handling', 'capture', 'capture-and-exchange', 'threat', 'capture', 'threat'], { level: 2 });
  assert.deepEqual(guarded, ['check-handling', 'capture-and-exchange', 'threat']);
  // canonical lists pass through unchanged
  assert.deepEqual(applyTopicGuards(PLAY_TRAINING_LEVELS[2].topicIds, { level: 2 }), PLAY_TRAINING_LEVELS[2].topicIds);
  assert.deepEqual(applyTopicGuards(PLAY_TRAINING_LEVELS[3].topicIds, { level: 3 }), PLAY_TRAINING_LEVELS[3].topicIds);
});

test('resolver: Levels 4–20 unconfigured; invalid levels rejected', () => {
  for (let i = 4; i <= 20; i++) {
    const r = resolveTrainingLevel(i);
    assert.equal(r.ok, false);
    assert.equal(r.configured, false);
    assert.deepEqual(r.topicIds, []);
    assert.match(r.error, /unconfigured-level/);
  }
  assert.equal(resolveTrainingLevel(0).ok, false);
  assert.equal(resolveTrainingLevel(21).ok, false);
  assert.equal(resolveTrainingLevel('x').ok, false);
  assert.equal(isLevelConfigured(3), true);
  assert.equal(isLevelConfigured(4), false);
});

test('resolver: getTopicById', () => {
  assert.equal(getTopicById('check-handling').label, 'Is Our King in Check');
  assert.equal(getTopicById('missing'), null);
});
