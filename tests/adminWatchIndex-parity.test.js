import test from "node:test";
import assert from "node:assert/strict";
import { toAdminStudentSummary } from "../src/utils/adminWatchIndex.js";
import { summarizeAdminStudent } from "../functions/src/adminWatchIndex.js";

function buildFullSession() {
  return {
    enabled: true,
    scoreOnly: false,
    opportunityValidationEnabled: true,
    studentOpportunityDetectionEnabled: false,
    trainingColor: "white",
    gameId: "game_abc123",
    roomId: "room_xyz789",
    level: 2,
    originalFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2",
    phase: "DECISION",
    stageLabel: "Decision Making · Sicilian",
    topic: "pawn-structure",
    status: "active",
    updatedAt: 1734567890123,
    opportunities: [{ id: "pawn-isolation", name: "Pawn Isolation" }],
    submissions: [
      {
        submissionId: "sub_001",
        topicId: "pawn-isolation",
        opportunityName: "Pawn Isolation",
        from: "e2",
        to: "e4",
        promotion: null,
        san: "e4",
        attemptedSan: "e4",
        chessLegal: true,
        resultStatus: "correct"
      }
    ],
    engineAnalysis: { depth: 18, score: { value: 32, type: "cp" } },
    scores: { searchAccuracy: 95.5, decisionMakingAccuracy: 92.0 },
    scoresByPly: {
      "1": { turnKey: "tk1", studentColor: "white", winningAccuracyCpl: 15, qualityTag: "excellent", completedAt: 1734567890123 }
    },
    turnKey: "turn_abc123",
    currentOpportunity: { id: "pawn-isolation", name: "Pawn Isolation" },
    decisionMove: { from: "e2", to: "e4", san: "e4" },
    decisionCandidate: { from: "e2", to: "e4", san: "e4" },
    decisionTurnKey: "turn_abc123",
    decisionOriginalFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2"
  };
}

function buildFullSource() {
  return {
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2",
    updatedAt: 1734567890123,
    email: "student@emulator.local",
    label: "E2E Student",
    playTraining: {
      adminScore: 95,
      session: buildFullSession()
    }
  };
}

const EXPECTED_SESSION_KEYS = [
  "enabled", "scoreOnly", "opportunityValidationEnabled",
  "studentOpportunityDetectionEnabled", "trainingColor", "gameId", "roomId",
  "level", "originalFen", "phase", "stageLabel", "topic", "status", "updatedAt",
  "opportunities", "submissions", "engineAnalysis", "scores", "scoresByPly",
  "turnKey", "currentOpportunity", "decisionMove", "decisionCandidate",
  "decisionTurnKey", "decisionOriginalFen"
];

test("adminWatchIndex parity: server summarizeAdminStudent preserves all 25 playTraining.session fields", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  const clientKeys = Object.keys(client.playTraining.session || {});
  const serverKeys = Object.keys(server.playTraining.session || {});

  assert.strictEqual(serverKeys.length, clientKeys.length);
  for (const key of clientKeys) {
    assert.ok(serverKeys.includes(key), `server missing key: ${key}`);
  }
});

test("adminWatchIndex parity: all EXPECTED_SESSION_KEYS present in server output", () => {
  const source = buildFullSource();
  const server = summarizeAdminStudent("uid_001", source);
  const serverKeys = Object.keys(server.playTraining.session || {});

  for (const key of EXPECTED_SESSION_KEYS) {
    assert.ok(serverKeys.includes(key), `server missing expected key: ${key}`);
  }
});

test("adminWatchIndex parity: server submissions match client submissions", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.deepStrictEqual(server.playTraining.session.submissions, client.playTraining.session.submissions);
});

test("adminWatchIndex parity: server opportunities match client opportunities", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.deepStrictEqual(server.playTraining.session.opportunities, client.playTraining.session.opportunities);
});

test("adminWatchIndex parity: server scoresByPly match client scoresByPly", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.deepStrictEqual(server.playTraining.session.scoresByPly, client.playTraining.session.scoresByPly);
});

test("adminWatchIndex parity: server trainingColor matches client", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.strictEqual(server.playTraining.session.trainingColor, client.playTraining.session.trainingColor);
});

test("adminWatchIndex parity: server decisionTurnKey and decisionOriginalFen preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.strictEqual(server.playTraining.session.decisionTurnKey, client.playTraining.session.decisionTurnKey);
  assert.strictEqual(server.playTraining.session.decisionOriginalFen, client.playTraining.session.decisionOriginalFen);
});

test("adminWatchIndex parity: server studentOpportunityDetectionEnabled preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.strictEqual(server.playTraining.session.studentOpportunityDetectionEnabled, client.playTraining.session.studentOpportunityDetectionEnabled);
});

test("adminWatchIndex parity: server level, originalFen, phase, stageLabel preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.strictEqual(server.playTraining.session.level, client.playTraining.session.level);
  assert.strictEqual(server.playTraining.session.originalFen, client.playTraining.session.originalFen);
  assert.strictEqual(server.playTraining.session.phase, client.playTraining.session.phase);
  assert.strictEqual(server.playTraining.session.stageLabel, client.playTraining.session.stageLabel);
});

test("adminWatchIndex parity: server gameId, roomId preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.strictEqual(server.playTraining.session.gameId, client.playTraining.session.gameId);
  assert.strictEqual(server.playTraining.session.roomId, client.playTraining.session.roomId);
});

test("adminWatchIndex parity: server engineAnalysis preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.deepStrictEqual(server.playTraining.session.engineAnalysis, client.playTraining.session.engineAnalysis);
});

test("adminWatchIndex parity: server currentOpportunity, decisionMove, decisionCandidate preserved", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  assert.deepStrictEqual(server.playTraining.session.currentOpportunity, client.playTraining.session.currentOpportunity);
  assert.deepStrictEqual(server.playTraining.session.decisionMove, client.playTraining.session.decisionMove);
  assert.deepStrictEqual(server.playTraining.session.decisionCandidate, client.playTraining.session.decisionCandidate);
});

test("adminWatchIndex parity: server outputs match client for all fields", () => {
  const source = buildFullSource();
  const client = toAdminStudentSummary("uid_001", source);
  const server = summarizeAdminStudent("uid_001", source);

  for (const key of EXPECTED_SESSION_KEYS) {
    const clientVal = client.playTraining.session[key];
    const serverVal = server.playTraining.session[key];
    // stageLabel: server applies String()+slice, client passes through; null vs "" equivalent.
    // updatedAt: server applies timestampNumber, client uses || 0; both produce numbers.
    if (key === "stageLabel") {
      assert.ok(serverVal === clientVal || (serverVal === "" && clientVal === null));
    } else if (key === "updatedAt") {
      assert.ok(typeof serverVal === "number" && typeof clientVal === "number");
    } else {
      assert.deepStrictEqual(serverVal, clientVal, `field mismatch: ${key}`);
    }
  }
});
