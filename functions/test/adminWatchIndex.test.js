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

const RETENTION_MS = 48 * 60 * 60 * 1000;

test("finished game reviewExpiresAt uses Math.max(retentionLifecycleAt, completedAt)", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "finished", finished: true,
    retentionLifecycleAt: 1000, completedAt: 2000, updatedAt: 100
  });
  assert.equal(summary.reviewExpiresAt, 2000 + RETENTION_MS);
});

test("finished game reviewExpiresAt falls back to retentionLifecycleAt alone", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "finished", finished: true,
    retentionLifecycleAt: 1000, updatedAt: 100
  });
  assert.equal(summary.reviewExpiresAt, 1000 + RETENTION_MS);
});

test("finished game reviewExpiresAt falls back to completedAt alone", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "finished", finished: true,
    completedAt: 2000, updatedAt: 100
  });
  assert.equal(summary.reviewExpiresAt, 2000 + RETENTION_MS);
});

test("finished game reviewExpiresAt falls back to retentionMigrationAt", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "finished", finished: true,
    retentionMigrationVersion: 1, retentionMigrationAt: 3000, updatedAt: 100
  });
  assert.equal(summary.reviewExpiresAt, 3000 + RETENTION_MS);
});

test("finished game without any lifecycle timestamp gets null reviewExpiresAt", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "finished", finished: true, updatedAt: 100
  });
  assert.equal(summary.reviewExpiresAt, null);
});

test("left game reviewExpiresAt uses updatedAt when >= startedAt", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "left", finished: false,
    updatedAt: 5000, startedAt: 1000
  });
  assert.equal(summary.reviewExpiresAt, 5000 + RETENTION_MS);
});

test("left game reviewExpiresAt falls back to startedAt when updatedAt < startedAt", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "left", finished: false,
    updatedAt: 500, startedAt: 1000
  });
  assert.equal(summary.reviewExpiresAt, 1000 + RETENTION_MS);
});

test("left game without timestamps gets null reviewExpiresAt", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "left", finished: false
  }, 0);
  assert.equal(summary.reviewExpiresAt, null);
});

test("active game always gets null reviewExpiresAt (always reviewable)", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [{ uci: "e2e4" }],
    status: "active", finished: false,
    updatedAt: 5000, startedAt: 1000
  });
  assert.equal(summary.reviewExpiresAt, null);
});

test("game without fen returns null", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    status: "finished", finished: true, moveHistory: [{ uci: "e2e4" }]
  });
  assert.equal(summary, null);
});

test("game with zero moveCount returns null", () => {
  const summary = summarizeAdminSavedGame("student_1", "game_1", {
    fen: "f", startingFen: "s", moveHistory: [],
    status: "finished", finished: true
  });
  assert.equal(summary, null);
});
