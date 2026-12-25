import test from "node:test";
import assert from "node:assert/strict";
import {
  createLatestSnapshotWriter,
  decisionBelongsToTurn,
  getScoredRecordReplacementIndex,
  resolveCompletedTurnForDecision,
  resolveCurrentTurnDecision,
  resolveLatestDecision,
} from "../src/utils/playTrainingSession.js";
import {
  filterMoveScoresByStudentColor,
  getMoveScoreAnnotation,
} from "../src/utils/moveScoreAnnotation.js";

const FEN7 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3";
const FEN8 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5P2/PPPP2PP/RNBQKBNR w KQkq - 0 4";
const TURN7 = `local:g1:ply:12:${FEN7}`;
const TURN8 = `local:g1:ply:14:${FEN8}`;

const move7Decision = {
  studentMoveSan: "Be3",
  bestMoveSan: "d4",
  studentUci: "c1e3",
  bestUci: "d2d4",
  winningAccuracyCpl: 114,
  dmScore: 63.4,
  qualityTag: "Mistake",
  dmScoreStatus: "scored",
  winningAccuracyStatus: "scored",
  method: "cpl-exp-v1",
  studentColor: "white",
};

const completed7 = {
  turnKey: TURN7,
  originalFen: FEN7,
  ply: 12,
  studentColor: "white",
  decisionMove: { from: "c1", to: "e3", san: "Be3", uci: "c1e3" },
  decision: move7Decision,
  rawSubmissions: [{ submissionId: "s7", san: "Be3", uci: "c1e3", topicId: "development" }],
};

const move8PendingDecision = {
  studentMoveSan: "h3",
  bestMoveSan: null,
  studentUci: "h2h3",
  bestUci: null,
  winningAccuracyCpl: null,
  dmScore: null,
  qualityTag: null,
  dmScoreStatus: "evaluating",
  winningAccuracyStatus: "pending",
  method: null,
  studentColor: "white",
};

const move8ScoredDecision = {
  studentMoveSan: "h3",
  bestMoveSan: "h3",
  studentUci: "h2h3",
  bestUci: "h2h3",
  winningAccuracyCpl: 0,
  dmScore: 100,
  qualityTag: "Best",
  dmScoreStatus: "scored",
  winningAccuracyStatus: "scored",
  method: "cpl-exp-v1",
  studentColor: "white",
};

const completed8Pending = {
  turnKey: TURN8,
  originalFen: FEN8,
  ply: 14,
  studentColor: "white",
  decisionMove: { from: "h2", to: "h3", san: "h3", uci: "h2h3" },
  decision: move8PendingDecision,
  rawSubmissions: [{ submissionId: "s8", san: "h3", uci: "h2h3", topicId: "development" }],
};

test("new turn does not inherit previous turn decision (Be3 must not display during move 8)", () => {
  const visibleTurn8 = {
    turnKey: TURN8,
    originalFen: FEN8,
    phase: "search",
    draft: { submissions: [] },
  };

  assert.equal(
    resolveCompletedTurnForDecision({ visibleTurn: visibleTurn8, completedTurn: completed7 }),
    null
  );
  assert.equal(
    resolveCurrentTurnDecision({ visibleTurn: visibleTurn8, completedTurn: completed7 }),
    null
  );
  assert.equal(decisionBelongsToTurn({ turnKey: TURN8, decisionTurnKey: TURN7 }), false);
  assert.equal(decisionBelongsToTurn({ turnKey: TURN8, decisionTurnKey: TURN8 }), true);
  assert.equal(decisionBelongsToTurn({ turnKey: TURN8, decisionTurnKey: null }), true);
});

test("completed current turn resolves its own pending decision for the pending state", () => {
  const decision = resolveCurrentTurnDecision({ visibleTurn: null, completedTurn: completed8Pending });
  assert.equal(decision, move8PendingDecision);
  assert.equal(decision.studentMoveSan, "h3");
  assert.equal(decision.dmScore, null);
  assert.equal(decision.dmScoreStatus, "evaluating");
  assert.equal(
    resolveCompletedTurnForDecision({ visibleTurn: null, completedTurn: completed8Pending }),
    completed8Pending
  );
});

test("visible completed turn decision wins wholesale over last completed turn decision", () => {
  const visibleTurn = {
    turnKey: TURN8,
    decision: move8ScoredDecision,
    completedTurn: { turnKey: TURN8, decision: move8PendingDecision },
  };
  assert.equal(resolveCurrentTurnDecision({ visibleTurn, completedTurn: completed7 }), move8PendingDecision);

  const visibleTurnDecisionOnly = { turnKey: TURN8, decision: move8ScoredDecision };
  assert.equal(
    resolveCurrentTurnDecision({ visibleTurn: visibleTurnDecisionOnly, completedTurn: completed7 }),
    move8ScoredDecision
  );
});

test("Play Latest Result selects one decision object wholesale (no cross-turn field mixing)", () => {
  const candidates = [undefined, move8PendingDecision, move8PendingDecision, move7Decision];
  const selected = resolveLatestDecision(candidates);
  assert.equal(selected, move8PendingDecision);
  assert.equal(selected.studentMoveSan, "h3");
  assert.equal(selected.dmScore, null);
  assert.equal(selected.qualityTag, null);

  assert.equal(resolveLatestDecision([null, undefined]), null);
  assert.equal(resolveLatestDecision([move7Decision, move8PendingDecision]), move7Decision);
});

test("stale async scoring cannot replace a newer pending record for the same turn", () => {
  const pendingV1 = { turnKey: TURN8, decision: move8PendingDecision };
  const pendingV2 = { turnKey: TURN8, decision: { ...move8PendingDecision, studentMoveSan: "g3" } };

  assert.equal(getScoredRecordReplacementIndex([pendingV2], TURN8, pendingV1), -1);
  assert.equal(getScoredRecordReplacementIndex([pendingV2], TURN8, pendingV2), 0);
  assert.equal(getScoredRecordReplacementIndex([], TURN8, pendingV1), -1);
  assert.equal(getScoredRecordReplacementIndex([completed7, pendingV2], TURN8, pendingV2), 1);
});

test("mirror writer coalesces queued snapshots to the latest (no stale queue ahead of newest move)", async () => {
  const writes = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const write = createLatestSnapshotWriter(async (snapshot) => {
    writes.push(snapshot);
    if (snapshot === "A") await firstGate;
  });

  write("A");
  write("B");
  write("C");
  assert.deepEqual(writes, ["A"]);

  releaseFirst();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(writes, ["A", "C"]);

  write("D");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(writes, ["A", "C", "D"]);
});

test("notation scores attach to the correct ply and exact best move annotates 100%", () => {
  const whiteToMove = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const blackToMove = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  const moves = Array.from({ length: 15 }, (_, ply) => ({
    before: ply % 2 === 0 ? whiteToMove : blackToMove,
    fen: ply % 2 === 0 ? blackToMove : whiteToMove,
  }));
  const scoresByPly = {
    12: { ...move7Decision, ply: 12 },
    13: { winningAccuracyCpl: 0, studentColor: "black" },
    14: { ...move8ScoredDecision, ply: 14 },
  };

  const filtered = filterMoveScoresByStudentColor(scoresByPly, moves, "white");
  assert.deepEqual(Object.keys(filtered).sort(), ["12", "14"]);
  assert.equal(getMoveScoreAnnotation(filtered[12]).text, "63% Mistake");
  assert.deepEqual(getMoveScoreAnnotation(filtered[14]), {
    percentage: 100,
    qualityLabel: "",
    text: "100%",
  });
  assert.equal(getMoveScoreAnnotation(move8PendingDecision), null);
});
