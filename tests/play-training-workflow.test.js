import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  captureSearchSubmission,
  describeIllegalSubmissionMove,
  getTrainingStudentColor,
  isTrainingStudentTurn,
  normalizeChessMoveResult,
  toValidatedMoveUci,
} from '../src/utils/playTrainingWorkflow.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CHECKMATE = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';

test('illegal search submission is captured without mutating original FEN context', () => {
  const before = new Chess(START).fen();
  const result = captureSearchSubmission({ originalFen: START, topicId: 'capture', from: 'e2', to: 'e5' });
  assert.equal(result.chessLegal, false);
  assert.equal(result.topicId, 'capture');
  assert.equal(result.from, 'e2');
  assert.equal(result.to, 'e5');
  assert.equal(result.san, null);
  assert.equal(new Chess(START).fen(), before);
});

test('legal search submission captures SAN from cloned FEN', () => {
  const result = captureSearchSubmission({ originalFen: START, topicId: 'development', from: 'g1', to: 'f3' });
  assert.equal(result.chessLegal, true);
  assert.equal(result.san, 'Nf3');
  assert.equal(result.illegalReason, null);
});

test('describeIllegalSubmissionMove reports illegal attempt details', () => {
  const result = describeIllegalSubmissionMove({ originalFen: START, from: 'e1', to: 'e2' });
  assert.equal(result.chessLegal, false);
  assert.equal(result.reason, 'illegal-move');
});

test('student color resolution covers room config, AI mode, and fallback', () => {
  assert.equal(getTrainingStudentColor({ currentRoom: 'r1', myUid: 'u1', roomGameConfig: { whiteUid: 'u1', blackUid: 'u2' } }), 'white');
  assert.equal(getTrainingStudentColor({ aiMode: 'vs', aiHumanColor: 'black' }), 'black');
  assert.equal(getTrainingStudentColor({ aiMode: 'none' }), 'white');
  assert.equal(getTrainingStudentColor({ currentRoom: 'r1', myUid: 'spec', roomGameConfig: { whiteUid: 'u1', blackUid: 'u2' } }), null);
});

test('training student turn check uses FEN side to move', () => {
  assert.equal(isTrainingStudentTurn({ fen: START, studentColor: 'white' }), true);
  assert.equal(isTrainingStudentTurn({ fen: START, studentColor: 'black' }), false);
  assert.equal(isTrainingStudentTurn({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', studentColor: 'black' }), true);
});

test('UCI normalization supports string/object move results', () => {
  assert.equal(toValidatedMoveUci({ from: 'e2', to: 'e4' }), 'e2e4');
  assert.deepEqual(normalizeChessMoveResult('g1f3'), { from: 'g1', to: 'f3', promotion: null, uci: 'g1f3' });
  assert.deepEqual(normalizeChessMoveResult({ orig: 'e7', dest: 'e8', promotion: 'q' }), { from: 'e7', to: 'e8', promotion: 'q', san: null, uci: 'e7e8q' });
  assert.equal(normalizeChessMoveResult(null), null);
});

test('mate position is detectable as no student legal moves context helper input', () => {
  const chess = new Chess(CHECKMATE);
  assert.equal(chess.isGameOver(), true);
  assert.equal(chess.moves().length, 0);
});
