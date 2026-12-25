import test from "node:test";
import assert from "node:assert/strict";
import { summarizeAdminStudent } from "../src/adminWatchIndex.js";
import { sanitizeTeacherView } from "../src/teacherViews.js";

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

const TEACHER_VIEW_SESSION_KEYS = [
  "enabled", "scoreOnly", "opportunityValidationEnabled",
  "studentOpportunityDetectionEnabled", "trainingColor", "gameId", "roomId",
  "level", "originalFen", "phase", "stageLabel", "topic", "status", "updatedAt",
  "opportunities", "submissions", "engineAnalysis", "scores", "scoresByPly",
  "turnKey", "currentOpportunity", "decisionMove", "decisionCandidate",
  "decisionTurnKey", "decisionOriginalFen"
];

test("teacherViews sanitizeTeacherView includes all playTraining.session fields", () => {
  const source = buildFullSource();
  const view = sanitizeTeacherView(source);

  assert.ok(view.playTraining, "playTraining missing from teacherView");
  assert.ok(view.playTraining.session, "session missing from teacherView.playTraining");

  const sessionKeys = Object.keys(view.playTraining.session);
  for (const key of TEACHER_VIEW_SESSION_KEYS) {
    assert.ok(sessionKeys.includes(key), `teacherView session missing key: ${key}`);
  }
});

test("teacherViews session-only training mirror serializes without undefined adminScore", () => {
  const source = buildFullSource();
  delete source.playTraining.adminScore;
  const view = sanitizeTeacherView(source);

  assert.equal(view.playTraining.adminScore, null);
  assert.doesNotThrow(() => JSON.stringify(view));
  assert.equal(view.playTraining.session.submissions[0].san, "e4");
});

test("teacherViews sanitizeTeacherView preserves submissions", () => {
  const source = buildFullSource();
  const view = sanitizeTeacherView(source);

  assert.deepStrictEqual(view.playTraining.session.submissions, buildFullSession().submissions);
});

test("teacherViews sanitizeTeacherView preserves scoresByPly", () => {
  const source = buildFullSource();
  const view = sanitizeTeacherView(source);

  assert.deepStrictEqual(view.playTraining.session.scoresByPly, buildFullSession().scoresByPly);
});

test("teacherViews sanitizeTeacherView preserves trainingColor", () => {
  const source = buildFullSource();
  const view = sanitizeTeacherView(source);

  assert.strictEqual(view.playTraining.session.trainingColor, "white");
});

test("teacherViews sanitizeTeacherView preserves turnKey", () => {
  const source = buildFullSource();
  const view = sanitizeTeacherView(source);

  assert.strictEqual(view.playTraining.session.turnKey, "turn_abc123");
});

test("teacherViews sanitizeTeacherView handles missing playTraining.session", () => {
  const view = sanitizeTeacherView({ fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" });
  assert.ok(view.playTraining === null || view.playTraining === undefined || view.playTraining.session === null);
});

test("teacherViews sanitizeTeacherView handles missing playTraining entirely", () => {
  const view = sanitizeTeacherView({ fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" });
  assert.ok(!view.playTraining || !view.playTraining.session);
});
