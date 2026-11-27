import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {
  RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL,
  applyIllegalDmAttemptPenalty,
  buildSharedMoveAnalysis,
  buildEvaluationCommands,
  calculateDecisionQualityFromAnalysis,
  calculateWinningAccuracyFromAnalysis,
  compareWinningAccuracyEvaluations,
  computeCpl,
  createTrainingEvaluationCoordinator,
  evaluateDecisionMove,
  evaluateLegalRecoveryMove,
  interpolatePiecewise,
  normalizeEvalToStudentCp,
  parseUciBestmoveLine,
  parseUciInfoLine,
  runUciEvaluation,
} from '../src/services/playTrainingEvaluationService.js';

function readSource(path) {
  return fs.readFileSync(new URL(path, import.meta.url), 'utf8');
}

class MockWorker {
  constructor(script = []) {
    this.script = script;
    this.sent = [];
    this.onmessage = null;
    this.onerror = null;
    this.terminated = false;
  }
  postMessage(cmd) {
    this.sent.push(cmd);
    if (cmd === 'uci') queueMicrotask(() => this.onmessage?.({ data: 'uciok' }));
    if (cmd === 'isready') queueMicrotask(() => this.onmessage?.({ data: 'readyok' }));
    if (cmd.startsWith('go ')) {
      for (const line of this.script) {
        queueMicrotask(() => this.onmessage?.({ data: line }));
      }
    }
  }
  terminate() { this.terminated = true; }
}

test('shared analysis evaluator is isolated (no Play AI/search service imports)', () => {
  const src = readSource('../src/services/playTrainingEvaluationService.js').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/playEngineService|requestBestMove|opportunityRuleEngine|analyzePosition|validateSubmission/.test(src));
  assert.match(src, /calculateWinningAccuracyFromAnalysis\(analysis\)/);
  assert.match(src, /calculateDecisionQualityFromAnalysis\(analysis\)/);
  assert.doesNotMatch(src, /searchMoves: \[normalizedCandidateMoveUci\]/);
});

test('UCI parsing extracts score/pv/bestmove', () => {
  assert.deepEqual(parseUciInfoLine('info depth 12 multipv 1 score cp 34 pv e2e4 e7e5'), {
    multipv: 1, depth: 12, seldepth: null, score: { type: 'cp', value: 34 }, nodes: null, nps: null, timeMs: null, hashfull: null,
    pv: ['e2e4', 'e7e5'], bestmove: 'e2e4',
  });
  assert.deepEqual(parseUciInfoLine('info depth 8 score mate -3 pv a7a8q'), {
    multipv: 1, depth: 8, seldepth: null, score: { type: 'mate', value: -3 }, nodes: null, nps: null, timeMs: null, hashfull: null,
    pv: ['a7a8q'], bestmove: 'a7a8q',
  });
  assert.deepEqual(parseUciInfoLine('info depth 18 seldepth 25 score cp -22 nodes 1000 nps 5000 time 200 hashfull 7 pv c3d5'), {
    multipv: 1, depth: 18, seldepth: 25, score: { type: 'cp', value: -22 }, nodes: 1000, nps: 5000, timeMs: 200, hashfull: 7,
    pv: ['c3d5'], bestmove: 'c3d5',
  });
  assert.equal(parseUciBestmoveLine('bestmove e2e4 ponder e7e5'), 'e2e4');
  assert.equal(parseUciBestmoveLine('bestmove (none)'), '(none)');
});

test('normalizeEvalToStudentCp uses same-perspective normalization and mate handling', () => {
  const whiteToMove = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.equal(normalizeEvalToStudentCp({ type: 'cp', value: 50 }, { studentColor: 'white', fen: whiteToMove }), 50);
  assert.equal(normalizeEvalToStudentCp({ type: 'cp', value: 50 }, { studentColor: 'black', fen: whiteToMove }), -50);
  const blackToMove = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  assert.equal(normalizeEvalToStudentCp({ type: 'cp', value: 30 }, { studentColor: 'black', fen: blackToMove }), 30);
  const mateForStm = normalizeEvalToStudentCp({ type: 'mate', value: 2 }, { studentColor: 'white', fen: whiteToMove, mateCp: 100000 });
  assert.equal(mateForStm, 99800);
  const matedStm = normalizeEvalToStudentCp({ type: 'mate', value: -1 }, { studentColor: 'white', fen: whiteToMove, mateCp: 100000 });
  assert.equal(matedStm, -99900);
});

test('computeCpl clamps to non-negative from student perspective', () => {
  assert.equal(computeCpl(80, 50), 30);
  assert.equal(computeCpl(50, 80), 0);
  assert.equal(computeCpl(null, 1), null);
});

test('CPL Winning Accuracy uses only CPL and matches the calibration examples', () => {
  const expected = [[0, 100], [20, 92.3], [50, 81.9], [100, 67.0], [200, 44.9], [250, 36.8], [500, 13.5], [1000, 1.8]];
  for (const [cpl, rounded] of expected) {
    const result = compareWinningAccuracyEvaluations({ type: 'cp', value: 500 }, { type: 'cp', value: 500 - cpl });
    assert.equal(result.cpl, cpl);
    assert.equal(Number(result.accuracy.toFixed(1)), rounded);
  }
  const sameLoss = [
    compareWinningAccuracyEvaluations({ type: 'cp', value: 450 }, { type: 'cp', value: 250 }),
    compareWinningAccuracyEvaluations({ type: 'cp', value: 300 }, { type: 'cp', value: 100 }),
    compareWinningAccuracyEvaluations({ type: 'cp', value: -150 }, { type: 'cp', value: -350 }),
  ];
  assert.deepEqual(sameLoss.map((result) => result.accuracy), [sameLoss[0].accuracy, sameLoss[0].accuracy, sameLoss[0].accuracy]);
  assert.equal(compareWinningAccuracyEvaluations({ type: 'cp', value: 100000 }, { type: 'cp', value: 99750 }).cpl, 250);
  assert.equal(compareWinningAccuracyEvaluations({ type: 'cp', value: 15 }, { type: 'cp', value: 999 }, { isBest: true }).accuracy, 100);
});

test('CPL Winning Accuracy handles confirmed mate outcomes and rejects ambiguous transitions', () => {
  const cpl = (best, played) => compareWinningAccuracyEvaluations(best, played)?.cpl ?? null;
  assert.equal(cpl({ type: 'mate', value: 3 }, { type: 'mate', value: 5 }), 200);
  assert.equal(cpl({ type: 'mate', value: -5 }, { type: 'mate', value: -2 }), 300);
  assert.equal(cpl({ type: 'mate', value: 4 }, { type: 'mate', value: -2 }), 1000);
  assert.equal(cpl({ type: 'cp', value: 25 }, { type: 'mate', value: -1 }), 1000);
  assert.equal(cpl({ type: 'mate', value: -5 }, { type: 'mate', value: 2 }), 0);
  assert.equal(cpl({ type: 'cp', value: 25 }, { type: 'mate', value: 2 }), 0);
  assert.equal(cpl({ type: 'mate', value: 3 }, { type: 'cp', value: 200 }), null);
  assert.equal(cpl({ type: 'mate', value: 3 }, { type: 'mate', value: 0 }), null);
});

test('CPL conversion is pending approval: recommended breakpoints exist but are not applied as final default', () => {
  // Recommended data is present for future approved wiring only.
  assert.equal(RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL[0].cpl, 0);
  assert.equal(RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL[0].score, 100);
  assert.equal(interpolatePiecewise(0, RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL), 100);
  assert.ok(interpolatePiecewise(75, RECOMMENDED_CPL_BREAKPOINTS_PENDING_APPROVAL) < 90);
});

test('DM illegal-attempt penalty is not invented without explicit approved config', () => {
  const pending = applyIllegalDmAttemptPenalty(80, { illegalAttempts: 2, penalty: null });
  assert.equal(pending.score, 80);
  assert.equal(pending.applied, false);
  assert.equal(pending.reason, 'dm-illegal-penalty-pending-approval');
  const applied = applyIllegalDmAttemptPenalty(80, { illegalAttempts: 2, penalty: { mode: 'fixed-per-attempt', points: 15 } });
  assert.equal(applied.score, 50);
  assert.equal(applied.applied, true);
});

test('shared analysis uses two fixed-depth searches and reuses immutable raw results', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  let calls = 0;
  const requests = [];
  const runEvaluation = async (request) => {
    calls += 1;
    requests.push(request);
    if (request.fen === fen) return { ok: true, fen, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: 1124 }, pv: ['d2d4', 'd7d5'] } };
    return { ok: true, fen: afterFen, bestmove: 'a7a6', info: { depth: 18, score: { type: 'cp', value: -1038 }, pv: ['a7a6', 'g1f3'] } };
  };
  const result = await evaluateDecisionMove({ fen, studentColor: 'white', candidateMoveUci: 'e2e4', depthLimit: 18, runEvaluation });
  assert.equal(calls, 2);
  assert.ok(requests.every((request) => request.depthLimit === 18 && !request.searchMoves));
  assert.equal(result.ok, true);
  assert.equal(result.best.bestmove, 'd2d4');
  assert.equal(result.selected.bestmove, 'e2e4');
  assert.equal(result.analysis.bestEvaluationRaw.value, 1124);
  assert.equal(result.analysis.playedEvaluationRaw.value, 1038);
  assert.equal(result.analysis.cpl, 86);
  assert.equal(result.qualityTag, 'Inaccuracy');
  assert.equal(result.decisionMakingScore, 100);
  assert.equal(Object.isFrozen(result.analysis), true);
  assert.equal(calculateWinningAccuracyFromAnalysis(result.analysis).accuracy, result.decisionMakingScore);
  assert.equal(calculateDecisionQualityFromAnalysis(result.analysis).qualityTag, result.qualityTag);
  assert.equal(result.best.pv[0], 'd2d4');
  assert.equal(result.selected.pv[0], 'a7a6');
});

test('Play CPL Winning Accuracy reuses the same best and student evaluations as Decision Quality', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const requestId = `turn-1::${fen}`;
  const requests = [];
  const runEvaluation = async (request) => {
    requests.push(request);
    if (!request.searchMoves && request.fen === fen) return { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: 1124 }, pv: ['d2d4'] } };
    return { ok: true, fen: afterFen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'a7a6', info: { depth: 18, score: { type: 'cp', value: -1038 }, pv: ['a7a6'] } };
  };
  const result = await evaluateDecisionMove({ fen, studentColor: 'white', candidateMoveUci: 'e2e4', depthLimit: 18, winningAccuracyMode: 'cpl', evaluationRequestId: requestId, runEvaluation });
  assert.equal(result.ok, true);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((request) => !request.searchMoves));
  assert.ok(requests.every((request) => request.depthLimit === 18 && request.evaluationRequestId === requestId));
  assert.equal(result.winningAccuracyCpl, 86);
  assert.equal(Number(result.decisionMakingScore.toFixed(1)), 70.9);
  assert.equal(result.bestEvaluationPerspective, 'white');
  assert.equal(result.playedEvaluationPerspective, 'white');
  assert.equal(result.qualityTag, 'Inaccuracy');
  assert.equal(result.cpl, 86);
  assert.equal(result.winningAccuracyStudentRawScore.value, result.qualityStudentRawScore.value);
  assert.equal(result.playedEvalCp, result.qualityStudentEvalCp);
  assert.equal(result.studentCompletedDepth, 18);
  assert.equal(result.studentReportedDepth, 18);
  assert.equal(result.requestedDepth, 18);
  assert.equal(result.winPercentBefore, null);
  assert.equal(result.rawAccuracyBeforeClamping, null);
});

test('Play CPL uses Best -22 CP and Student -351 CP for 329 CPL and 26.8% accuracy', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const requestId = `example-329::${fen}`;
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'e2e4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async ({ fen: searchedFen }) => searchedFen === fen
      ? { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: -22 }, pv: ['d2d4'] } }
      : { ok: true, fen: afterFen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'a7a6', info: { depth: 18, score: { type: 'cp', value: 351 }, pv: ['a7a6'] } },
  });
  assert.equal(result.bestEvalCp, -22);
  assert.equal(result.playedEvalCp, -351);
  assert.equal(result.qualityBestEvalCp, result.bestEvalCp);
  assert.equal(result.qualityStudentEvalCp, result.playedEvalCp);
  assert.equal(result.winningAccuracyBestRawScore.value, result.qualityBestRawScore.value);
  assert.equal(result.winningAccuracyStudentRawScore.value, result.playedEvalCp);
  assert.equal(result.winningAccuracyCpl, 329);
  assert.equal(result.cpl, 329);
  assert.equal(Number(result.decisionMakingScore.toFixed(1)), 26.8);
});

test('Play CPL uses Best -22 CP and Student -423 CP for 401 CPL and 20.1% accuracy', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const requestId = `example-401::${fen}`;
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'e2e4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async ({ fen: searchedFen }) => searchedFen === fen
      ? { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: -22 }, pv: ['d2d4'] } }
      : { ok: true, fen: afterFen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'a7a6', info: { depth: 18, score: { type: 'cp', value: 423 }, pv: ['a7a6'] } },
  });
  assert.equal(result.bestEvalCp, -22);
  assert.equal(result.playedEvalCp, -423);
  assert.equal(result.winningAccuracyStudentRawScore.value, result.playedEvalCp);
  assert.equal(result.winningAccuracyCpl, 401);
  assert.equal(Number(result.decisionMakingScore.toFixed(1)), 20.1);
});

test('Play Winning Accuracy is unavailable when either required depth-18 search times out', async (t) => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const requestId = `timeout::${fen}`;
  const root = { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: -22 }, pv: ['d2d4'] } };

  await t.test('student evaluation timeout', async () => {
    const result = await evaluateDecisionMove({
      fen, studentColor: 'white', candidateMoveUci: 'e2e4', precomputedRootEvaluation: root,
      winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
      runEvaluation: async () => ({ ok: false, timedOut: true, error: 'DM_EVAL_TIMEOUT', timeoutPhase: 'search', fen: afterFen, evaluationRequestId: requestId, depthLimit: 18, info: { depth: 17, score: { type: 'cp', value: 423 } } }),
    });
    assert.equal(result.decisionMakingScore, null);
    assert.equal(result.winningAccuracyStatus, 'DM_EVAL_TIMEOUT');
    assert.equal(result.winningAccuracyCpl, null);
    assert.equal(result.bestEvalCp, null);
    assert.equal(result.playedEvalCp, null);
    assert.equal(result.studentCompletedDepth, null);
    assert.equal(result.studentReportedDepth, 17);
  });

  await t.test('root evaluation timeout', async () => {
    const result = await evaluateDecisionMove({
      fen, studentColor: 'white', candidateMoveUci: 'e2e4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
      runEvaluation: async () => ({ ok: false, timedOut: true, error: 'DM_EVAL_TIMEOUT', timeoutPhase: 'search', fen, evaluationRequestId: requestId, depthLimit: 18, info: { depth: 16, score: { type: 'cp', value: -22 } } }),
    });
    assert.equal(result.decisionMakingScore, null);
    assert.equal(result.winningAccuracyStatus, 'DM_EVAL_TIMEOUT');
    assert.equal(result.winningAccuracyCpl, null);
    assert.equal(result.bestEvalCp, null);
    assert.equal(result.bestCompletedDepth, null);
    assert.equal(result.bestReportedDepth, 16);
  });
});

test('Play CPL exact best move scores 100 regardless of the after-move evaluation', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const afterFen = '7k/8/8/8/7N/8/8/K7 b - - 1 1';
  const requestId = `turn-2::${fen}`;
  const requests = [];
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'f3h4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async (request) => {
      requests.push(request);
      const root = request.fen === fen;
      return { ok: true, fen: request.fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: root ? 'F3H4' : 'h8g8', info: { depth: 18, score: { type: 'cp', value: root ? 100 : 500 }, pv: [root ? 'f3h4' : 'h8g8'] } };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.winningAccuracyCpl, 0);
  assert.equal(result.decisionMakingScore, 100);
  assert.equal(result.winningAccuracyIsBest, true);
  assert.equal(result.winningAccuracyStatus, 'ok');
  assert.notEqual(result.qualityStudentRawScore.value, result.winningAccuracyBestRawScore.value);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((request) => !request.searchMoves));
});

test('Play CPL exact best remains 100 after after-move timeout while decision quality is unavailable', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const afterFen = '7k/8/8/8/7N/8/8/K7 b - - 1 1';
  const requestId = `exact-timeout::${fen}`;
  const requests = [];
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'F3H4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async (request) => {
      requests.push(request);
      if (request.fen === fen) return { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'f3h4', info: { depth: 18, score: { type: 'cp', value: 100 } } };
      return { ok: false, timedOut: true, error: 'DM_EVAL_TIMEOUT', timeoutPhase: 'search', fen: afterFen, evaluationRequestId: requestId, depthLimit: 18, info: { depth: 17, score: { type: 'cp', value: -500 } } };
    },
  });
  assert.equal(requests.length, 2);
  assert.equal(result.decisionMakingScore, 100);
  assert.equal(result.winningAccuracyCpl, 0);
  assert.equal(result.winningAccuracyStatus, 'ok');
  assert.equal(result.playedEvalCp, null);
  assert.equal(result.qualityTag, null);
  assert.equal(result.qualityTagStatus, 'analysis-incomplete');
  assert.equal(result.qualityTagError, 'analysis-incomplete');
});

test('invalid root search cannot award exact-best CPL accuracy from a matching stale bestmove', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const requestId = `invalid-root-exact::${fen}`;
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'f3h4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async () => ({ ok: false, timedOut: true, error: 'DM_EVAL_TIMEOUT', timeoutPhase: 'search', fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'f3h4', info: { depth: 17, score: { type: 'cp', value: 100 } } }),
  });
  assert.equal(result.winningAccuracyIsBest, false);
  assert.equal(result.decisionMakingScore, null);
  assert.equal(result.winningAccuracyCpl, null);
  assert.equal(result.winningAccuracyStatus, 'DM_EVAL_TIMEOUT');
});

test('incomplete root search cannot award exact-best CPL accuracy from a matching bestmove', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const requestId = `incomplete-root-exact::${fen}`;
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'f3h4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async () => ({ ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'f3h4', info: { depth: 17, score: { type: 'cp', value: 100 } } }),
  });
  assert.equal(result.winningAccuracyIsBest, false);
  assert.equal(result.decisionMakingScore, null);
  assert.equal(result.winningAccuracyCpl, null);
  assert.equal(result.winningAccuracyStatus, 'winning-accuracy-best-search-invalid');
});

test('Play CPL mode rejects a stale after-move evaluation and reports unavailable accuracy', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const requestId = `turn-3::${fen}`;
  const result = await evaluateDecisionMove({
    fen, studentColor: 'white', candidateMoveUci: 'e2e4', winningAccuracyMode: 'cpl', evaluationRequestId: requestId,
    runEvaluation: async (request) => request.fen === fen
      ? { ok: true, fen, evaluationRequestId: requestId, depthLimit: 18, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: 100 } } }
      : { ok: true, fen: afterFen, evaluationRequestId: 'stale-turn', depthLimit: 18, bestmove: 'a7a6', info: { depth: 18, score: { type: 'cp', value: -20 } } },
  });
  assert.equal(result.decisionMakingScore, null);
  assert.equal(result.winningAccuracyStatus, 'winning-accuracy-student-search-invalid');
});

test('quality tags use raw CPL and classify exact thresholds independently', () => {
  const cases = [[0, 'Excellent'], [50, 'Good'], [86, 'Inaccuracy'], [150, 'Mistake'], [300, 'Blunder']];
  for (const [cpl, expected] of cases) {
    const analysis = buildSharedMoveAnalysis({ studentColor: 'white', studentMoveUci: 'a2a3', bestMoveUci: 'b2b3', bestEvaluationRaw: { type: 'cp', value: cpl }, playedEvaluationRaw: { type: 'cp', value: 0 }, legalMoveCount: 20 });
    assert.equal(calculateDecisionQualityFromAnalysis(analysis).qualityTag, expected);
  }
  const best = buildSharedMoveAnalysis({ studentColor: 'white', studentMoveUci: 'a2a3', bestMoveUci: 'a2a3', bestEvaluationRaw: { type: 'cp', value: 0 }, playedEvaluationRaw: { type: 'cp', value: 0 }, legalMoveCount: 20 });
  assert.equal(calculateDecisionQualityFromAnalysis(best).qualityTag, 'Best');
  const forced = buildSharedMoveAnalysis({ studentColor: 'white', studentMoveUci: 'a2a3', bestMoveUci: 'a2a3', bestEvaluationRaw: { type: 'cp', value: 0 }, playedEvaluationRaw: { type: 'cp', value: 0 }, legalMoveCount: 1 });
  assert.equal(calculateDecisionQualityFromAnalysis(forced).qualityTag, 'Forced');
});

test('Nh4 selected as Stockfish best remains Best even when shared CPL is 52 cp', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const afterFen = '7k/8/8/8/7N/8/8/K7 b - - 1 1';
  const root = { ok: true, fen, bestmove: 'f3h4', info: { depth: 18, score: { type: 'cp', value: 102 }, pv: ['f3h4'] } };
  const result = await evaluateDecisionMove({
    fen,
    studentColor: 'white',
    candidateMoveUci: 'f3h4q',
    precomputedRootEvaluation: root,
    runEvaluation: async ({ fen: searchedFen }) => ({
      ok: true,
      fen: searchedFen,
      bestmove: 'h8g8',
      info: { depth: 18, score: { type: 'cp', value: -50 }, pv: ['h8g8'] },
    }),
  });

  assert.equal(result.analysis.originalFen, fen);
  assert.equal(result.analysis.bestMoveUci, 'f3h4');
  assert.equal(result.analysis.studentMoveUci, 'f3h4');
  assert.equal(result.analysis.bestMoveSan, 'Nh4');
  assert.equal(result.analysis.studentMoveSan, 'Nh4');
  assert.equal(result.analysis.cpl, 52);
  assert.equal(result.qualityTag, 'Best');
});

test('legal promotion suffix is preserved when deriving canonical student UCI', async () => {
  const fen = '7k/P7/8/8/8/8/8/K7 w - - 0 1';
  const result = await evaluateDecisionMove({
    fen,
    studentColor: 'white',
    candidateMoveUci: 'a7a8n',
    precomputedRootEvaluation: { ok: true, fen, bestmove: 'a7a8q', info: { depth: 18, score: { type: 'cp', value: 100 }, pv: ['a7a8q'] } },
    runEvaluation: async ({ fen: searchedFen }) => ({ ok: true, fen: searchedFen, bestmove: 'h8g8', info: { depth: 18, score: { type: 'cp', value: 0 }, pv: ['h8g8'] } }),
  });
  assert.equal(result.analysis.studentMoveUci, 'a7a8n');
  assert.equal(result.qualityTag, 'Inaccuracy');
});

test('UCI casing is canonicalized before exact best-move comparison', async () => {
  const fen = '7k/8/8/8/8/5N2/8/K7 w - - 0 1';
  const afterFen = '7k/8/8/8/7N/8/8/K7 b - - 1 1';
  const result = await evaluateDecisionMove({
    fen,
    studentColor: 'white',
    candidateMoveUci: 'F3H4',
    precomputedRootEvaluation: { ok: true, fen, bestmove: 'f3h4', info: { depth: 18, score: { type: 'cp', value: 20 }, pv: ['f3h4'] } },
    runEvaluation: async ({ fen: searchedFen }) => ({ ok: true, fen: searchedFen, bestmove: 'h8g8', info: { depth: 18, score: { type: 'cp', value: 0 }, pv: ['h8g8'] } }),
  });
  assert.equal(result.consistencyError, null);
  assert.equal(result.analysis.bestMoveUci, 'f3h4');
  assert.equal(result.analysis.studentMoveUci, 'f3h4');
  assert.equal(result.qualityTag, 'Best');
});

test('display SAN does not override different exact UCI moves for quality classification', () => {
  const analysis = buildSharedMoveAnalysis({
    studentColor: 'white',
    studentMoveUci: 'g2h4',
    studentMoveSan: 'Nh4',
    bestMoveUci: 'f3h4',
    bestMoveSan: 'Nh4',
    bestEvaluationRaw: { type: 'cp', value: 1287 },
    playedEvaluationRaw: { type: 'cp', value: 1235 },
    legalMoveCount: 20,
  });
  assert.equal(analysis.cpl, 52);
  assert.equal(calculateDecisionQualityFromAnalysis(analysis).qualityTag, 'Inaccuracy');
});

test('precomputed root means one new search; inconsistent actual depth suppresses scoring', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const afterFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const root = { ok: true, fen, bestmove: 'd2d4', info: { depth: 18, score: { type: 'cp', value: 30 }, pv: ['d2d4'] } };
  let calls = 0;
  const result = await evaluateDecisionMove({ fen, studentColor: 'white', candidateMoveUci: 'e2e4', precomputedRootEvaluation: root, runEvaluation: async () => {
    calls += 1;
    return { ok: true, fen: afterFen, bestmove: 'a7a6', info: { depth: 17, score: { type: 'cp', value: 10 }, pv: ['a7a6'] } };
  } });
  assert.equal(calls, 1);
  assert.equal(result.consistencyError, 'analysis-depth-mismatch');
  assert.equal(result.decisionMakingScore, null);
  assert.equal(result.qualityTag, null);
});

test('mate evaluations stay raw and do not invent ordinary CPL', () => {
  const analysis = buildSharedMoveAnalysis({ studentColor: 'black', studentMoveUci: 'a7a6', bestMoveUci: 'b8c6', legalMoveCount: 20, bestEvaluationRaw: { type: 'mate', value: 3 }, playedEvaluationRaw: { type: 'mate', value: -2 } });
  assert.equal(analysis.cpl, null);
  assert.equal(analysis.bestEvaluationRaw.value, 3);
  assert.equal(calculateDecisionQualityFromAnalysis(analysis).qualityTag, 'Blunder');
});
test('coordinator serializes evaluations and supports cancel/dispose', async () => {
  let created = 0;
  const worker = new MockWorker(['info depth 5 score cp 12 pv e2e4', 'bestmove e2e4']);
  const coordinator = createTrainingEvaluationCoordinator({
    createWorker: () => { created += 1; return worker; },
    terminateWorker: (w) => w.terminate(),
  });
  const res = await coordinator.evaluate({ fen: '8/8/8/8/8/8/4P3/4K2k w - - 0 1', movetimeMs: 1, noProgressTimeoutMs: 50 });
  assert.equal(res.ok, true);
  assert.equal(created, 1);
  coordinator.cancelActive();
  coordinator.dispose();
  assert.equal(coordinator.disposed, true);
  assert.equal(worker.terminated, true);
  const after = await coordinator.evaluate({ fen: 'x' });
  assert.equal(after.ok, false);
});

test('runUciEvaluation completes fixed-depth search and records actual depth', async () => {
  const fen = '8/8/8/8/8/8/4P3/4K2k w - - 0 1';
  const worker = new MockWorker(['info depth 18 score cp 12 pv e2e4 e7e5', 'bestmove e2e4']);
  const progress = [];
  const res = await runUciEvaluation({ fen, depthLimit: 18, worker, onProgress: (entry) => progress.push(entry), terminateWorker: () => {} });
  assert.equal(res.ok, true);
  assert.equal(res.fen, fen);
  assert.equal(res.info.depth, 18);
  assert.equal(progress.at(-1).depth, 18);
  assert.ok(worker.sent.includes('go depth 18'));
  assert.ok(worker.sent.includes('stop'));
});

test('coordinator terminates a timed-out worker and can service the next search', async () => {
  const fen = '8/8/8/8/8/8/4P3/4K2k w - - 0 1';
  const silentWorker = new MockWorker([]);
  const nextWorker = new MockWorker(['info depth 18 score cp 12 pv e2e4', 'bestmove e2e4']);
  const workers = [silentWorker, nextWorker];
  let created = 0;
  const coordinator = createTrainingEvaluationCoordinator({
    createWorker: () => workers[created++],
    terminateWorker: (worker) => worker.terminate(),
  });
  const timedOut = await coordinator.evaluate({ fen, depthLimit: 18, noProgressTimeoutMs: 5 });
  assert.equal(timedOut.error, 'DM_EVAL_TIMEOUT');
  assert.equal(timedOut.timeoutPhase, 'search');
  assert.equal(silentWorker.terminated, true);
  const recovered = await coordinator.evaluate({ fen, depthLimit: 18, noProgressTimeoutMs: 500 });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.info.depth, 18);
  assert.equal(created, 2);
  coordinator.dispose();
});

test('runUciEvaluation ends a silent worker with a phase-specific timeout instead of staying pending', async () => {
  const fen = '8/8/8/8/8/8/4P3/4K2k w - - 0 1';
  const handshakeWorker = new MockWorker([]);
  handshakeWorker.postMessage = function postMessage(cmd) { this.sent.push(cmd); };
  const handshakeTimeout = await runUciEvaluation({ fen, depthLimit: 18, noProgressTimeoutMs: 5, worker: handshakeWorker, terminateWorker: () => {} });
  assert.equal(handshakeTimeout.ok, false);
  assert.equal(handshakeTimeout.error, 'DM_EVAL_TIMEOUT');
  assert.equal(handshakeTimeout.timeoutPhase, 'handshake');

  const searchWorker = new MockWorker([]);
  const searchTimeout = await runUciEvaluation({ fen, depthLimit: 18, noProgressTimeoutMs: 5, worker: searchWorker, terminateWorker: () => {} });
  assert.equal(searchTimeout.ok, false);
  assert.equal(searchTimeout.error, 'DM_EVAL_TIMEOUT');
  assert.equal(searchTimeout.timeoutPhase, 'search');
  assert.ok(searchWorker.sent.includes('go depth 18'));
  assert.ok(searchWorker.sent.includes('stop'));
});

test('buildEvaluationCommands uses fixed depth and retains optional searchmoves support for adapter consumers', () => {
  const cmds = buildEvaluationCommands({ fen: 'FEN', movetimeMs: 123, searchMoves: ['e2e4'] });
  assert.deepEqual(cmds, ['ucinewgame', 'position fen FEN', 'go searchmoves e2e4 depth 18']);
  assert.deepEqual(buildEvaluationCommands({ fen: 'FEN', depthLimit: 18 }), ['ucinewgame', 'position fen FEN', 'go depth 18']);
});
