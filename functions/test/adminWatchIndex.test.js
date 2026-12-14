import test from "node:test";
import assert from "node:assert/strict";
import { summarizeAdminStudent, summarizeAdminSavedGame } from "../src/adminWatchIndex.js";

test("live Teacher summary carries only the canonical game key, not its history", () => {
  const summary = summarizeAdminStudent("student_1", {
    fen: "active-fen", gameId: "game_1", moveHistory: [{ uci: "e2e4" }],
    savedPlayGames: { game_1: { moveHistory: [{ uci: "e2e4" }] } }
  });
  assert.equal(summary.gameId, "game_1");
  assert.equal(Object.hasOwn(summary, "moveHistory"), false);
  assert.equal(Object.hasOwn(summary, "savedPlayGames"), false);
});

test("offline saved-game summary identifies canonical review history without embedding it", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "finished-fen", status: "finished", moveHistory: [{ uci: "e2e4" }], updatedAt: 100
  });
  assert.equal(summary.gameId, "game_1");
  assert.equal(summary.moveCount, 1);
  assert.equal(Object.hasOwn(summary, "moveHistory"), false);
});
