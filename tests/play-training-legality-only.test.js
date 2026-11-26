import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { captureSearchSubmission, validateTrainingMove } from '../src/utils/playTrainingWorkflow.js';

test('chess.js legality-only validation supports capture, castling, en passant, and promotion', () => {
  assert.equal(validateTrainingMove({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', from: 'd7', to: 'd5' }).ok, true);
  assert.equal(validateTrainingMove({ fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', from: 'e5', to: 'd6' }).ok, true);
  assert.equal(validateTrainingMove({ fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', from: 'e1', to: 'g1' }).ok, true);
  assert.equal(validateTrainingMove({ fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', from: 'a7', to: 'a8', promotion: 'q' }).ok, true);
  assert.equal(validateTrainingMove({ fen: new Chess().fen(), from: 'e2', to: 'e5' }).ok, false);
});

test('illegal attempts stay raw and legal submissions remain distinct', () => {
  const fen = new Chess().fen();
  const illegal = captureSearchSubmission({ originalFen: fen, from: 'e2', to: 'e5', order: 1 });
  const legal = captureSearchSubmission({ originalFen: fen, from: 'e2', to: 'e4', order: 2 });
  assert.equal(illegal.chessLegal, false);
  assert.equal(illegal.illegalReason, 'illegal-move');
  assert.equal(legal.chessLegal, true);
  assert.equal(legal.san, 'e4');
  assert.equal(new Chess(fen).fen(), fen);
});
