import test from "node:test";
import assert from "node:assert/strict";
import { filterMoveScoresByStudentColor } from "../src/utils/moveScoreAnnotation.js";
import { toAdminSavedGameSummary, toAdminStudentSummary } from "../src/utils/adminWatchIndex.js";

const WHITE_TO_MOVE = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_TO_MOVE = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

test("Admin notation score filtering keeps only the configured student's plies", () => {
  const moves = [
    { before: WHITE_TO_MOVE, fen: BLACK_TO_MOVE },
    { before: BLACK_TO_MOVE, fen: WHITE_TO_MOVE },
    { before: WHITE_TO_MOVE, fen: BLACK_TO_MOVE },
  ];
  const scores = {
    0: { winningAccuracyCpl: 10 },
    1: { winningAccuracyCpl: 40 },
    2: { winningAccuracyCpl: 80 },
  };

  assert.deepEqual(
    filterMoveScoresByStudentColor(scores, moves, "white"),
    { 0: scores[0], 2: scores[2] }
  );
  assert.deepEqual(
    filterMoveScoresByStudentColor(scores, moves, "black"),
    { 1: scores[1] }
  );
});

test("Admin notation filtering rejects scores whose recorded side conflicts with the move", () => {
  const moves = [{ before: WHITE_TO_MOVE, fen: BLACK_TO_MOVE }];
  const scores = {
    0: { studentColor: "black", winningAccuracyCpl: 20 },
    1: { studentColor: "white", winningAccuracyCpl: 30 },
  };

  assert.deepEqual(filterMoveScoresByStudentColor(scores, moves, "white"), {});
});

test("Admin notation filtering uses the saved game's starting side when move metadata is missing", () => {
  const moves = [{ fen: BLACK_TO_MOVE }];
  const scores = {
    0: { winningAccuracyCpl: 10 },
  };

  assert.deepEqual(filterMoveScoresByStudentColor(scores, moves, "black", BLACK_TO_MOVE), scores);
  assert.deepEqual(filterMoveScoresByStudentColor(scores, moves, null, BLACK_TO_MOVE), {});
});

test("Admin watch summaries retain the training side needed to filter notation", () => {
  const studentSummary = toAdminStudentSummary("student", {
    playTraining: { session: { trainingColor: "black", scoresByPly: { 1: { winningAccuracyCpl: 40 } } } },
  });
  const savedGameSummary = toAdminSavedGameSummary("student", "game-1", {
    fen: BLACK_TO_MOVE,
    moveHistory: [{ san: "e4" }],
    trainingColor: "black",
  });

  assert.equal(studentSummary.playTraining.session.trainingColor, "black");
  assert.equal(savedGameSummary.trainingColor, "black");
});
