import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { opportunityRuleEngine, analyzePosition, validateSubmission, validateSubmissionBatch } from '../src/services/opportunityRuleEngine.js';
import { resolveTrainingLevel } from '../src/utils/playTrainingTopicResolver.js';
import { PLAY_TRAINING_TOPICS } from '../src/config/playTrainingTopics.js';
import { SUBMISSION_STATUS, classifyAttemptPenalty } from '../src/utils/opportunityRules/ruleContract.js';
import fs from 'node:fs';

function readSource(path) {
  return fs.readFileSync(new URL(path, import.meta.url), 'utf8');
}

function stripComments(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}

test('Phase 2 acceptance: engine-free (no engine imports/usage in rule engine modules)', () => {
  const files = [
    '../src/services/opportunityRuleEngine.js',
    '../src/utils/opportunityRules/chessHelpers.js',
    '../src/utils/opportunityRules/ruleRegistry.js',
    '../src/utils/opportunityRules/checkHandlingRule.js',
    '../src/utils/opportunityRules/checkRule.js',
    '../src/utils/opportunityRules/materialInDangerRule.js',
    '../src/utils/opportunityRules/pendingDefinitionRule.js',
  ];
  const forbidden = /stockfish|createStockfishWorker|playEngineService|trainingEvaluationService|engineRef/i;
  for (const p of files) {
    const src = stripComments(readSource(p));
    assert.ok(!forbidden.test(src), `${p} must not reference chess-engine evaluation services`);
  }
});

test('Check Handling (Is Our King in Check, check-handling): not in check => no applicable opportunity (§5.3 step 4)', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['check-handling'] });
  assert.equal(analysis.ok, true);
  const topic = analysis.opportunitiesByTopic['check-handling'];
  assert.equal(topic.actualOpportunitiesKnown, true);
  assert.equal(topic.actualCount, 0);
  assert.equal(topic.inCheck, false);

  const legal = new Chess(fen).moves({ verbose: true })[0];
  const result = validateSubmission({ fen, topicId: 'check-handling', submission: { from: legal.from, to: legal.to } });
  assert.equal(result.status, SUBMISSION_STATUS.WRONG_CATEGORY);
  assert.equal(result.reason, 'king-not-in-check');
  assert.equal(result.chessLegal, true);
});

test('Check Handling: in check => only legal check-resolving moves are correct (§5.3 steps 1-3)', () => {
  // Scholar's mate threat position: black to move is not in check? Use a clear in-check FEN.
  const fen = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'; // white in check, no legal moves (mate) but inCheck true
  const inCheck = new Chess(fen).inCheck();
  assert.equal(inCheck, true);
  const legalMoves = new Chess(fen).moves({ verbose: true });
  const analysis = analyzePosition({ fen, topicIds: ['check-handling'] });
  const topic = analysis.opportunitiesByTopic['check-handling'];
  assert.equal(topic.inCheck, true);
  assert.equal(topic.actualCount, legalMoves.length);

  // Any legal move submitted should be correct when in check (all legal moves resolve check).
  if (legalMoves.length > 0) {
    const m = legalMoves[0];
    const ok = validateSubmission({ fen, topicId: 'check-handling', submission: { from: m.from, to: m.to, san: m.san } });
    assert.equal(ok.status, SUBMISSION_STATUS.CORRECT);
    assert.equal(ok.matchedOpportunityId, `${'check-handling'}::${m.from}${m.to}${m.promotion || ''}::${m.san}`);
  }
});

test('Check Handling never mutates original board context (cloned validation)', () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
  const before = fen;
  analyzePosition({ fen, topicIds: ['check-handling'] });
  validateSubmission({ fen, topicId: 'check-handling', submission: { from: 'g2', to: 'g3' } });
  assert.equal(fen, before);
});

test('Check (giving check to opponent) is distinct from Check Handling — never merged/reclassified', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  // Not in check, so check-handling has no opportunity.
  const chAnalysis = analyzePosition({ fen: start, topicIds: ['check-handling', 'check'] });
  assert.equal(chAnalysis.opportunitiesByTopic['check-handling'].actualCount, 0);

  const fen = '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1'; // Qh5+ gives safe check
  const checkAnalysis = analyzePosition({ fen, topicIds: ['check'] });
  assert.equal(checkAnalysis.opportunitiesByTopic['check'].topicId, 'check');
  assert.equal(checkAnalysis.opportunitiesByTopic['check'].actualCount > 0, true);
  assert.notEqual(PLAY_TRAINING_TOPICS['check-handling'].id, PLAY_TRAINING_TOPICS['check'].id);
  assert.deepEqual(PLAY_TRAINING_TOPICS['check-handling'].distinctFrom, ['check', 'checkmate']);
  assert.deepEqual(PLAY_TRAINING_TOPICS['check'].distinctFrom, ['check-handling', 'checkmate']);

  const checkMove = validateSubmission({ fen, topicId: 'check', submission: { from: 'e2', to: 'h5', san: 'Qh5+' } });
  assert.equal(checkMove.status, SUBMISSION_STATUS.CORRECT);
  assert.equal(checkMove.matchedOpportunityId.startsWith('check::'), true);

  const unsafeCheck = validateSubmission({ fen, topicId: 'check', submission: { from: 'e2', to: 'e7', san: 'Qe7+' } });
  assert.equal(unsafeCheck.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(unsafeCheck.reason, 'does-not-give-check');

  // Same legal move validated as check-handling is wrong for that topic (king not in check), not auto-reclassified.
  const asHandling = validateSubmission({ fen, topicId: 'check-handling', submission: { from: 'e2', to: 'h5', san: 'Qh5+' } });
  assert.equal(asHandling.status, SUBMISSION_STATUS.WRONG_CATEGORY);
  assert.equal(asHandling.topicId, 'check-handling');
});

test('Illegal move handling: chess-illegal submission returns illegal with no board mutation', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const result = validateSubmission({ fen, topicId: 'check-handling', submission: { from: 'e2', to: 'e5', attemptedSan: 'e5' } });
  assert.equal(result.status, SUBMISSION_STATUS.ILLEGAL);
  assert.equal(result.chessLegal, false);
  assert.equal(result.penalty.weight, 2);
  assert.equal(result.penalty.bucket, 'illegal');
});

test('Same move can be submitted/validated under multiple topics independently', () => {
  const fen = '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1'; // Qh5+ gives safe check
  const submission = { submissionId: 's1', from: 'e2', to: 'h5', san: 'Qh5+' };
  const batch = validateSubmissionBatch({
    fen,
    topics: [PLAY_TRAINING_TOPICS['check'], PLAY_TRAINING_TOPICS['threat']],
    submissions: [
      { ...submission, topicId: 'check' },
      { ...submission, topicId: 'threat' },
    ],
  });
  assert.equal(batch.results.length, 2);
  assert.equal(batch.results[0].topicId, 'check');
  assert.equal(batch.results[0].status, SUBMISSION_STATUS.CORRECT);
  assert.equal(batch.results[1].topicId, 'threat');
  // Threat detection pending — must not invent conditions.
  assert.equal(batch.results[1].status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(batch.results[1].reason, 'does-not-threaten-piece');
  assert.equal(batch.results[1].chessLegal, true);
});

test('Replacement-aware topic sets: resolver L2 uses capture-and-exchange, not capture', () => {
  const level2 = resolveTrainingLevel(2);
  assert.deepEqual(level2.topicIds, ['material-in-danger', 'check-handling', 'check', 'capture-and-exchange', 'threat']);
  const batch = validateSubmissionBatch({
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    topics: level2.topics,
    submissions: [],
  });
  assert.ok(batch.analysis.opportunitiesByTopic['capture-and-exchange']);
  assert.equal(batch.analysis.opportunitiesByTopic['capture'], undefined);
});

test('Material in Danger detects only positive-SEE legal attacks and returns safe save moves', () => {
  const fen = 'r6k/8/8/8/8/8/Q7/4K3 w - - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['material-in-danger'] }).opportunitiesByTopic['material-in-danger'];
  assert.deepEqual(analysis.danger, [{ square: 'a2', piece: 'q', see: 9, attackerCount: 1 }]);

  const representative = analysis.opportunities.find((opportunity) => opportunity.san === 'Qd5');
  assert.ok(representative, 'Qd5 should be the representative safe-square move');
  const acceptedAlternatives = representative.acceptableMoves || [];
  assert.ok(acceptedAlternatives.some((m) => m.san === 'Qb2+'), 'Qb2+ should be an accepted alternative in acceptableMoves');

  const correctRep = validateSubmission({ fen, topicId: 'material-in-danger', submission: { from: 'a2', to: 'd5', san: 'Qd5' } });
  assert.equal(correctRep.status, SUBMISSION_STATUS.CORRECT);

  const correctAlt = validateSubmission({ fen, topicId: 'material-in-danger', submission: { from: 'a2', to: 'b2', san: 'Qb2+' } });
  assert.equal(correctAlt.status, SUBMISSION_STATUS.CORRECT);

  const noDangerFen = '7k/8/8/8/8/8/Q7/4K3 w - - 0 1';
  const noDanger = analyzePosition({ fen: noDangerFen, topicIds: ['material-in-danger'] }).opportunitiesByTopic['material-in-danger'];
  assert.deepEqual(noDanger.danger, []);
  assert.equal(noDanger.actualCount, 0);
});

test('Capture rules detect undefended/equal-or-higher captures, including special captures', () => {
  const normalFen = '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1';
  const normal = analyzePosition({ fen: normalFen, topicIds: ['capture-and-exchange'] }).opportunitiesByTopic['capture-and-exchange'];
  assert.ok(normal.opportunities.some((opportunity) => opportunity.san === 'exd5'));

  const enPassantFen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
  const enPassant = analyzePosition({ fen: enPassantFen, topicIds: ['capture'] }).opportunitiesByTopic.capture;
  assert.ok(enPassant.opportunities.some((opportunity) => opportunity.from === 'e5' && opportunity.to === 'd6'));

  const promotionFen = '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1';
  const promotion = analyzePosition({ fen: promotionFen, topicIds: ['capture'] }).opportunitiesByTopic.capture;
  assert.ok(promotion.opportunities.some((opportunity) => opportunity.from === 'a7' && opportunity.to === 'b8' && opportunity.promotion === 'q'));

  const defendedPawnFen = '4k3/7p/6p1/8/8/3B4/8/4K3 w - - 0 1';
  const defendedPawn = analyzePosition({ fen: defendedPawnFen, topicIds: ['capture'] }).opportunitiesByTopic.capture;
  assert.equal(defendedPawn.opportunities.some((opportunity) => opportunity.san.startsWith('Bxg6')), false);

  const equalCaptureFen = '4k3/7p/6b1/4N3/8/8/8/4K3 w - - 0 1';
  const equalCapture = analyzePosition({ fen: equalCaptureFen, topicIds: ['capture'] }).opportunitiesByTopic.capture;
  assert.ok(equalCapture.opportunities.some((opportunity) => opportunity.san.startsWith('Nxg6')));

  const higherCaptureFen = '4k3/7p/6r1/8/8/3B4/8/4K3 w - - 0 1';
  const higherCapture = analyzePosition({ fen: higherCaptureFen, topicIds: ['capture'] }).opportunitiesByTopic.capture;
  assert.ok(higherCapture.opportunities.some((opportunity) => opportunity.san.startsWith('Bxg6')));
});

test('One-submission limits metadata reported (Development, Pawn Spacing Advantage)', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const batch = validateSubmissionBatch({
    fen,
    topics: [PLAY_TRAINING_TOPICS['development'], PLAY_TRAINING_TOPICS['pawn-spacing-advantage']],
    submissions: [
      { submissionId: 'd1', topicId: 'development', from: 'e2', to: 'e4', san: 'e4' },
      { submissionId: 'd2', topicId: 'development', from: 'd2', to: 'd4', san: 'd4' },
      { submissionId: 'p1', topicId: 'pawn-spacing-advantage', from: 'e2', to: 'e4', san: 'e4' },
    ],
  });
  const devViolations = batch.submissionLimitViolations.filter((v) => v.topicId === 'development');
  assert.equal(devViolations.length, 1);
  assert.equal(devViolations[0].limit, 1);
  assert.equal(devViolations[0].count, 2);
  assert.equal(batch.submissionLimitViolations.filter((v) => v.topicId === 'pawn-spacing-advantage').length, 0);
});

test('Deterministic per-attempt classification priority: illegal => weight 2', () => {
  assert.deepEqual(classifyAttemptPenalty({ status: SUBMISSION_STATUS.ILLEGAL }), { status: 'illegal', weight: 2, bucket: 'illegal' });
  assert.deepEqual(classifyAttemptPenalty({ status: SUBMISSION_STATUS.WRONG_CATEGORY }), { status: 'wrong-category', weight: 1, bucket: 'randomWrong' });
  assert.deepEqual(classifyAttemptPenalty({ status: SUBMISSION_STATUS.RANDOM_INCORRECT }), { status: 'random-incorrect', weight: 1, bucket: 'randomWrong' });
  assert.deepEqual(classifyAttemptPenalty({ status: SUBMISSION_STATUS.CORRECT }), { status: 'correct', weight: 0, bucket: 'none' });
});

test('Structured submission data is accepted/preserved', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const result = validateSubmission({
    fen,
    topicId: 'check-handling',
    submission: { from: 'e2', to: 'e4', data: { targetSquare: 'e4', motif: 'quiet', nested: { ok: true } } },
  });
  assert.deepEqual(result.submission.data, { targetSquare: 'e4', motif: 'quiet', nested: { ok: true } });
});

test('One-to-one matching summary: duplicate correct submissions do not create extra unique opportunity IDs', () => {
  // In-check position with a known resolving move; submit same move twice.
  const fen = '4k3/8/8/8/8/8/4Q3/4K3 b - - 0 1'; // black in check, legal resolving moves exist
  const chess = new Chess(fen);
  assert.equal(chess.inCheck(), true);
  const moves = chess.moves({ verbose: true });
  assert.ok(moves.length > 0);
  const m = moves[0];
  const batch = validateSubmissionBatch({
    fen,
    topics: [PLAY_TRAINING_TOPICS['check-handling']],
    submissions: [
      { submissionId: 'a', topicId: 'check-handling', from: m.from, to: m.to, san: m.san },
      { submissionId: 'b', topicId: 'check-handling', from: m.from, to: m.to, san: m.san },
    ],
  });
  assert.equal(batch.results[0].status, SUBMISSION_STATUS.CORRECT);
  assert.equal(batch.results[1].status, SUBMISSION_STATUS.CORRECT);
  assert.equal(batch.results[0].matchedOpportunityId, batch.results[1].matchedOpportunityId);
  assert.equal(batch.summary.uniqueCorrectFound, 1);
  assert.equal(batch.summary.matchedByOpportunityId[batch.results[0].matchedOpportunityId].length, 2);
});

test('Pawn Spacing Advantage selects one safe maximum pawn advance and excludes captures', () => {
  const fen = 'k7/4P3/8/8/8/8/8/K7 w - - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['pawn-spacing-advantage'] }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(analysis.actualOpportunitiesKnown, true);
  assert.equal(analysis.actualCount, 1);
  assert.equal(analysis.opportunities[0].san, 'e8=Q+');
  const result = validateSubmission({ fen, topicId: 'pawn-spacing-advantage', submission: { from: 'e7', to: 'e8', promotion: 'q', san: 'e8=Q+' } });
  assert.equal(result.status, SUBMISSION_STATUS.CORRECT);

  const captureFen = 'k7/8/8/3p4/4P3/8/8/K6R w - - 0 1';
  const capture = validateSubmission({ fen: captureFen, topicId: 'pawn-spacing-advantage', submission: { from: 'e4', to: 'd5', san: 'exd5' } });
  assert.equal(capture.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
});

test('Pawn Spacing restricts castled-king pawns from move history only', () => {
  const fen = 'k7/8/8/8/8/8/PPPPPPPP/K7 w - - 0 1';
  const kingSide = analyzePosition({
    fen,
    topicIds: ['pawn-spacing-advantage'],
    moveHistory: [{ san: 'O-O' }],
  }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(['f4', 'g4', 'h4'].includes(kingSide.opportunities[0]?.san), false);

  const queenSide = analyzePosition({
    fen,
    topicIds: ['pawn-spacing-advantage'],
    moveHistory: [{ san: 'O-O-O' }],
  }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(['a4', 'b4', 'c4'].includes(queenSide.opportunities[0]?.san), false);

  const noCastling = analyzePosition({ fen, topicIds: ['pawn-spacing-advantage'], moveHistory: [] }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.ok(noCastling.opportunities[0]);

  const inferredKingSide = analyzePosition({
    fen: 'k7/8/8/8/8/8/PPPPPPPP/6K1 w - - 0 1',
    topicIds: ['pawn-spacing-advantage'],
  }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(['f4', 'g4', 'h4'].includes(inferredKingSide.opportunities[0]?.san), false);

  const inferredQueenSide = analyzePosition({
    fen: 'k7/8/8/8/8/8/PPPPPPPP/2K5 w - - 0 1',
    topicIds: ['pawn-spacing-advantage'],
  }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(['a4', 'b4', 'c4'].includes(inferredQueenSide.opportunities[0]?.san), false);
});

test('Pawn Spacing allows an attacked landing square when friendly support makes the recapture SEE negative', () => {
  const fen = '7k/8/8/3n4/8/8/1P6/1R4K1 w - - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['pawn-spacing-advantage'] }).opportunitiesByTopic['pawn-spacing-advantage'];
  assert.equal(analysis.opportunities[0]?.san, 'b4');
  const result = validateSubmission({ fen, topicId: 'pawn-spacing-advantage', submission: { from: 'b2', to: 'b4', san: 'b4' } });
  assert.equal(result.status, SUBMISSION_STATUS.CORRECT);
});

test('Development detects safe undeveloped minor-piece moves', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['development'] }).opportunitiesByTopic.development;
  assert.equal(analysis.actualOpportunitiesKnown, true);
  assert.ok(analysis.opportunities.some((opportunity) => opportunity.san === 'e3'), 'e3 is the Priority 1 pawn-unlocks-slider move');
  const result = validateSubmission({ fen, topicId: 'development', submission: { from: 'e2', to: 'e3', san: 'e3' } });
  assert.equal(result.status, SUBMISSION_STATUS.CORRECT);

  const nf3 = validateSubmission({ fen, topicId: 'development', submission: { from: 'g1', to: 'f3', san: 'Nf3' } });
  assert.equal(nf3.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
});

test('Development excludes pawn promotions from candidates', () => {
  const promotionFen = 'k7/4P3/8/8/8/8/8/K7 w - - 0 1';
  const analysis = analyzePosition({ fen: promotionFen, topicIds: ['development'] }).opportunitiesByTopic.development;
  assert.equal(analysis.actualOpportunitiesKnown, true);
  assert.equal(analysis.actualCount, 0);
  assert.equal(analysis.opportunities.length, 0);

  const result = validateSubmission({ fen: promotionFen, topicId: 'development', submission: { from: 'e7', to: 'e8', promotion: 'q', san: 'e8=Q+' } });
  assert.equal(result.status, SUBMISSION_STATUS.RANDOM_INCORRECT);

  const capturePromotionFen = 'k3r3/4P3/8/8/8/8/8/K7 w - - 0 1';
  const captureResult = validateSubmission({ fen: capturePromotionFen, topicId: 'development', submission: { from: 'e7', to: 'f8', promotion: 'q', san: 'exf8=Q+' } });
  assert.notEqual(captureResult.status, SUBMISSION_STATUS.CORRECT);
});

test('Threat detects legal safe threats and rejects defended negative-SEE threats', () => {
  const safeFen = 'k7/8/8/3r4/8/8/8/KN6 w - - 0 1';
  const safe = analyzePosition({ fen: safeFen, topicIds: ['threat'] }).opportunitiesByTopic.threat;
  assert.ok(safe.opportunities.some((opportunity) => opportunity.san === 'Nc3'));
  const safeSubmission = validateSubmission({ fen: safeFen, topicId: 'threat', submission: { from: 'b1', to: 'c3', san: 'Nc3' } });
  assert.equal(safeSubmission.status, SUBMISSION_STATUS.CORRECT);

  const defendedLossFen = 'k7/7p/5n2/8/8/3B4/8/K7 w - - 0 1';
  const defendedLoss = validateSubmission({ fen: defendedLossFen, topicId: 'threat', submission: { from: 'd3', to: 'f5', san: 'Bf5' } });
  assert.equal(defendedLoss.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(defendedLoss.reason, 'does-not-threaten-piece');
});

test('Threat suppresses all waiting threats for a currently free target', () => {
  const fen = 'k7/7r/8/8/8/3B4/8/K7 w - - 0 1';
  const analysis = analyzePosition({ fen, topicIds: ['threat'] }).opportunitiesByTopic.threat;
  assert.equal(analysis.opportunities.some((opportunity) => (
    ['Bc2', 'Bd3', 'Be4'].includes(opportunity.san)
  )), false);
});

test('Threat rejects an unsafe landing square when combined SEE is negative', () => {
  const fen = 'k6n/7r/8/8/8/3B4/8/K7 w - - 0 1';
  const result = validateSubmission({ fen, topicId: 'threat', submission: { from: 'd3', to: 'g6', san: 'Bg6' } });
  assert.equal(result.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(result.reason, 'does-not-threaten-piece');
});

test('Capture rejects legal non-captures and negative-SEE captures', () => {
  const fen = '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1';
  const result = validateSubmission({ fen, topicId: 'capture', submission: { from: 'e4', to: 'e5', san: 'e5' } });
  assert.equal(result.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(result.reason, 'does-not-capture');

  const defendedPawnFen = '4k3/7p/6p1/8/8/3B4/8/4K3 w - - 0 1';
  const badCapture = validateSubmission({ fen: defendedPawnFen, topicId: 'capture', submission: { from: 'd3', to: 'g6', san: 'Bxg6+' } });
  assert.equal(badCapture.status, SUBMISSION_STATUS.RANDOM_INCORRECT);
  assert.equal(badCapture.reason, 'negative-see-capture');
});

test('Unknown topic fails safely (config error, no crash)', () => {
  const res = validateSubmission({ fen: 'startpos', topicId: 'nonexistent-topic', submission: { from: 'e2', to: 'e4' } });
  assert.equal(res.status, SUBMISSION_STATUS.CONFIG_ERROR);
});
