import test from "node:test";
import assert from "node:assert/strict";
import { writePlayTrainingMirror } from "../src/services/playTrainingService.js";

function createMockRtdb({ scoreResult = { ok: true, saved: true } } = {}) {
  const updates = [];
  const calls = [];
  const api = {
    db: "mock-db",
    ref: (db, path) => {
      if (path === "") throw new Error("Realtime Database root references must omit the path argument");
      return { path: path ?? null };
    },
    update: async (ref, patch) => {
      updates.push({ ref: ref.path, patch });
    }
  };
  const callable = async (name, data) => {
    calls.push({ name, data });
    return scoreResult;
  };
  return { api, updates, calls, callable };
}

function scoreRow(ply) {
  return { turnKey: `tk${ply}`, studentColor: "white", winningAccuracyCpl: 15, qualityTag: "excellent", completedAt: 1734567890123 };
}

function makeSession(gameId, scoresByPly) {
  return {
    enabled: true,
    scoreOnly: false,
    opportunityValidationEnabled: true,
    studentOpportunityDetectionEnabled: false,
    trainingColor: "white",
    gameId,
    roomId: null,
    level: 2,
    originalFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2",
    phase: "DECISION",
    stageLabel: "Decision Making · Sicilian",
    topic: "pawn-structure",
    status: "active",
    updatedAt: 1734567890123,
    opportunities: [],
    submissions: [],
    engineAnalysis: null,
    scores: null,
    scoresByPly,
    turnKey: "turn_abc123",
    currentOpportunity: null,
    decisionMove: null,
    decisionCandidate: null,
    decisionTurnKey: null,
    decisionOriginalFen: null
  };
}

test("score mirror: canonical score and color changes use the server callable after the live mirror", async () => {
  const { api, updates, calls, callable } = createMockRtdb();
  const session = makeSession("game_1", { "1": scoreRow(1), "2": scoreRow(2) });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(updates.length, 1, "only the live session mirror is written directly");
  assert.equal(updates[0].ref, null, "the mirror patch targets the database root using a valid modular SDK reference");
  assert.ok(Object.keys(updates[0].patch).includes("liveBoards/student-a/playTraining/session"));
  assert.ok(Object.keys(updates[0].patch).includes("adminWatchIndex/students/student-a/playTraining"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "saveFinalGameScoresCallable");
  assert.equal(calls[0].data.gameId, "game_1");
  assert.deepEqual(calls[0].data.scoresByPly, session.scoresByPly);
  assert.equal(calls[0].data.trainingColor, "white");
});

test("score mirror: server rejection for a deleted game never causes a direct saved-game write", async () => {
  const { api, updates, calls, callable } = createMockRtdb({
    scoreResult: { ok: true, saved: false, reason: "deleted-record-fenced" }
  });
  const session = makeSession("game_1", { "1": scoreRow(1) });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(calls.length, 1, "the fenced write is resolved by the authoritative server");
  assert.equal(updates.length, 1, "the live mirror remains independent from the canonical archive");
  assert.equal(Object.keys(updates[0].patch).some((path) => path.includes("savedPlayGames")), false);
});

test("score mirror: missing canonical games cannot be created as score-only shells", async () => {
  const { api, updates, calls, callable } = createMockRtdb({
    scoreResult: { ok: false, saved: false, reason: "not-found" }
  });
  const session = makeSession("not-created", { "1": scoreRow(1) });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(calls[0].data.gameId, "not-created");
  assert.equal(updates.length, 1);
  assert.equal(Object.keys(updates[0].patch).some((path) => path.includes("savedPlayGames")), false);
});

test("score mirror: invalid and oversized rows are never written directly", async () => {
  const { api, updates, calls, callable } = createMockRtdb();
  const session = makeSession("game_1", {
    "1": { blob: "x".repeat(1100) },
    "2": { winningAccuracyCpl: 0, studentColor: "white" }
  });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].data.scoresByPly, session.scoresByPly);
  assert.equal(updates.length, 1);
  assert.equal(Object.keys(updates[0].patch).some((path) => path.includes("savedPlayGames")), false);
});

test("score mirror: retries submit the same complete payload and keep sparse ply keys", async () => {
  const { api, updates, calls, callable } = createMockRtdb();
  const session = makeSession("game_1", { "1": scoreRow(1), "4": scoreRow(4) });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1], "retries send an idempotent server payload");
  assert.deepEqual(Object.keys(calls[0].data.scoresByPly), ["1", "4"]);
  assert.equal(updates.length, 2);
  assert.equal(updates.some(({ patch }) => Object.keys(patch).some((path) => path.includes("savedPlayGames"))), false);
});

test("score mirror: scores retain ply/color association even if session trainingColor is unavailable", async () => {
  const { api, calls, callable } = createMockRtdb();
  const session = makeSession("game_1", { "3": { ...scoreRow(3), studentColor: "black" } });
  session.trainingColor = null;
  await writePlayTrainingMirror({ uid: "student-a", session }, { rtdb: api, callable });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.scoresByPly["3"].studentColor, "black");
  assert.equal(Object.hasOwn(calls[0].data, "trainingColor"), false);
});
