import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { shouldApplyAuthoritativeBoard } from "../src/utils/playOnlineBoardState.js";

test("a delayed move acknowledgement cannot replace a newer opponent board", () => {
  const whiteGame = new Chess();
  whiteGame.move("e4");
  const delayedAcknowledgement = { fen: whiteGame.fen(), rev: 11 };
  const blackGame = new Chess(delayedAcknowledgement.fen);
  blackGame.move("d5");
  const latestBoard = { fen: blackGame.fen(), rev: 12 };

  assert.equal(shouldApplyAuthoritativeBoard(latestBoard, delayedAcknowledgement), false);
  assert.equal(latestBoard.fen, blackGame.fen());
});

test("the current acknowledgement is accepted, while a conflicting duplicate revision is ignored", () => {
  const currentBoard = { fen: "after-my-move", rev: 11 };

  assert.equal(shouldApplyAuthoritativeBoard(currentBoard, { fen: "after-my-move", rev: 11 }), true);
  assert.equal(shouldApplyAuthoritativeBoard(currentBoard, { fen: "different-position", rev: 11 }), false);
});

test("newer authoritative board snapshots are accepted", () => {
  assert.equal(shouldApplyAuthoritativeBoard(
    { fen: "before", rev: 10 },
    { fen: "after", rev: 11 },
  ), true);
});
