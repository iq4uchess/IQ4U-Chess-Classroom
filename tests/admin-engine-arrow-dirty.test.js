import assert from "node:assert/strict";
import test from "node:test";
import { shouldUpdateAdminArrowBoard } from "../src/hooks/useAdminEngineArrows.js";

test("Admin arrow updates skip boards whose inputs are unchanged", () => {
  const grounds = Array.from({ length: 12 }, () => ({}));
  const primaryStates = Array.from({ length: 12 }, () => ({}));
  const opponentStates = Array.from({ length: 12 }, () => ({}));
  const previous = grounds.map((ground, index) => ({
    ground,
    fen: `fen-${index}`,
    primaryState: primaryStates[index],
    opponentState: opponentStates[index]
  }));
  const next = previous.map((input) => ({ ...input }));
  next[5] = { ...next[5], primaryState: { 1: { pv: "e2e4" } } };

  const dirtyBoards = next.flatMap((input, index) =>
    shouldUpdateAdminArrowBoard(previous[index], input) ? [index] : []
  );

  assert.deepEqual(dirtyBoards, [5]);
});

test("Admin arrows refresh when the board instance, position, or either PV side changes", () => {
  const ground = {};
  const primaryState = {};
  const opponentState = {};
  const previous = { ground, fen: "fen-a", primaryState, opponentState };

  assert.equal(shouldUpdateAdminArrowBoard(previous, { ...previous, ground: {} }), true);
  assert.equal(shouldUpdateAdminArrowBoard(previous, { ...previous, fen: "fen-b" }), true);
  assert.equal(shouldUpdateAdminArrowBoard(previous, { ...previous, primaryState: {} }), true);
  assert.equal(shouldUpdateAdminArrowBoard(previous, { ...previous, opponentState: {} }), true);
  assert.equal(shouldUpdateAdminArrowBoard(previous, { ...previous }), false);
});
