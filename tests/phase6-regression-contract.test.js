import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(root, relative), "utf8");

test("Phase 6 registry lists each of the 15 pillars exactly once", () => {
  const registry = read("docs/AI/PHASE6-REGRESSION-GUARDRAILS.md");
  const numbers = [...registry.matchAll(/^\|\s*(\d{1,2})\s*\|/gm)].map((match) => Number(match[1]));
  assert.deepEqual(numbers, Array.from({ length: 15 }, (_, index) => index + 1));
});

test("one documented npm command selects the permanent Node 22 runner", () => {
  const pkg = JSON.parse(read("package.json"));
  const workflow = read("docs/AI/AI-WORKFLOW.md");
  const runner = read("scripts/run-phase6-regressions.mjs");
  assert.equal(pkg.scripts["test:regressions:phase6"], "node scripts/run-phase6-regressions.mjs");
  assert.match(runner, /Number\(process\.versions\.node\.split\("\."\)\[0\]\) !== 22/);
  assert.ok(workflow.includes("npm run test:regressions:phase6"));
});

test("annotation mutations log failures and the Admin renders a dismissible alert", () => {
  const boardHook = read("src/hooks/useChessgroundBoards.js");
  const admin = read("src/pages/admin.jsx");
  assert.match(boardHook, /reportSyncError\("Board annotation", err\)/);
  assert.match(boardHook, /reportSyncError\("Room annotation mirror", error\)/);
  assert.match(boardHook, /reportSyncError\("Student board move", error\)/);
  assert.match(admin, /syncError: boardSyncError/);
  assert.match(admin, /role="alert" aria-live="assertive"[\s\S]*?clearBoardSyncError/);
});

test("candidate and scoring publication failures remain visible to the Student", () => {
  const training = read("src/hooks/play/usePlayTraining.js");
  assert.match(training, /Room candidate update failed[\s\S]*?Could not sync candidate moves/);
  assert.match(training, /Decision score publication failed[\s\S]*?Could not publish decision score/);
  assert.match(training, /Automatic score publication failed[\s\S]*?Could not publish move score/);
  assert.match(training, /Admin mirror write failed[\s\S]*?Could not sync Training with Admin/);
});

test("Admin saved-game session matching is defined before color fallback", () => {
  const boardCard = read("src/components/admin/BoardCard.jsx");
  assert.match(boardCard, /const savedGameMatchesLiveSession = Boolean\([\s\S]*?liveTrainingSession\?\.gameId === selectedSavedGameId/);
  assert.match(boardCard, /savedGameMatchesLiveSession \? liveTrainingSession\?\.trainingColor : null/);
});

test("Phase 6 contracts protect the existing retention boundary and Stockfish depth", () => {
  const retention = read("functions/src/retentionLifecycle.js");
  const shared = read("functions/src/shared.js");
  const evaluation = read("src/engine/stockfish/consumers/trainingAdapter.js");
  const phase6 = read("docs/AI/PHASE6-REGRESSION-GUARDRAILS.md");
  assert.match(retention, /LEFT_RETENTION_MIN_PLIES = 30/);
  assert.match(shared, /48 \* 60 \* 60 \* 1000/);
  assert.match(evaluation, /depthLimit:\s*18/);
  assert.match(phase6, /Admin Reset BUG-06 remains OPEN \/ DEFERRED/);
});

