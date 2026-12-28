import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";
import { computeRecordHash, retentionRecordByteLength } from "../functions/src/retentionLifecycle.js";

const require = createRequire(import.meta.url);
const admin = require(path.join(process.cwd(), "functions", "node_modules", "firebase-admin"));

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const TEACHER_UID = process.env.E2E_TEACHER_UID;
const TEACHER_EMAIL = process.env.E2E_TEACHER_EMAIL;
const TEACHER_PASSWORD = process.env.E2E_TEACHER_PASSWORD;
const STUDENT_UID = process.env.E2E_STUDENT_UID;
const STUDENT_EMAIL = process.env.E2E_STUDENT_EMAIL;
const STUDENT_PASSWORD = process.env.E2E_STUDENT_PASSWORD;

if (process.env.GCLOUD_PROJECT !== PROJECT || !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  throw new Error(`Refusing Playwright emulator E2E outside isolated ${PROJECT} emulators.`);
}

const LEGAL_30_UCIS = [
  "a2a3", "a7a6", "b2b3", "b7b6", "c2c4", "c7c5", "d2d3", "d7d6",
  "e2e3", "e7e6", "f2f4", "f7f5", "g2g3", "g7g6", "h2h3", "h7h6",
  "b1c3", "b8c6", "g1f3", "g8f6", "c1b2", "c8b7", "f1g2", "f8g7",
  "d1e2", "d8e7", "e1d1", "e8d8", "a1b1", "a8b8"
];
const FOOLS_MATE_UCIS = ["f2f3", "e7e5", "g2g4", "d8h4"];

// Sanity-verify our static UCI test lists with chess.js before running any browser work.
{
  const c1 = new Chess();
  for (const uci of LEGAL_30_UCIS) {
    const moved = c1.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    if (!moved) throw new Error(`Invalid test move ${uci}`);
  }
  const c2 = new Chess();
  for (const uci of FOOLS_MATE_UCIS) {
    const moved = c2.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    if (!moved) throw new Error(`Invalid checkmate test move ${uci}`);
  }
  if (!c2.isCheckmate()) throw new Error("Expected Fool's mate to checkmate.");
}

let adminApp;
let adminDb;

test.beforeAll(async () => {
  adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  }, `e2e-admin-${Date.now()}`);
  adminDb = adminApp.database();

  // Establish teacher-student authorization needed by E2E tests
  await Promise.all([
    adminDb.ref(`authorization/users/${TEACHER_UID}`).set({
      accountStatus: 'active',
      roles: { teacher: true },
      lessonPermissions: {},
      lessonPermissionRevision: 0,
      revokedAfterAuthTimeSeconds: 0
    }),
    adminDb.ref(`authorization/users/${STUDENT_UID}`).set({
      accountStatus: 'active',
      roles: { student: true },
      lessonPermissions: {},
      lessonPermissionRevision: 0,
      revokedAfterAuthTimeSeconds: 0
    }),
    adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}`).set({
      assignment: { active: true, createdAt: Date.now() },
      watch: { enabled: false, leaseUntil: null }
    }),
    adminDb.ref(`authorization/studentTeacherIndex/${STUDENT_UID}/${TEACHER_UID}`).set({ active: true })
  ]);
});

test.afterAll(async () => {
  adminDb?.goOffline();
  if (adminApp) await adminApp.delete().catch(() => {});
});

async function clearStudentRtdbState() {
  await Promise.all([
    adminDb.ref(`liveBoards/${STUDENT_UID}`).remove(),
    adminDb.ref(`users/${STUDENT_UID}`).remove(),
    adminDb.ref(`profiles/${STUDENT_UID}`).remove(),
    adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/students/${STUDENT_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/tacticsReviews/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/localGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/tacticsReview/${STUDENT_UID}`).remove(),
    adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).remove()
  ]);
}

async function loginViaEmulator(page, email, password) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const ok = await page.evaluate(async (creds) => {
    const { login } = await import("/src/auth/authService.js");
    await login(creds.email, creds.password);
    return true;
  }, { email, password });
  expect(ok).toBe(true);
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible({ timeout: 15_000 });
}

async function squareCoords(page, sq) {
  const wrap = page.locator(".cg-wrap").first();
  await expect(wrap).toBeVisible({ timeout: 15_000 });
  const cls = (await wrap.getAttribute("class")) || "";
  const isBlack = cls.includes("orientation-black");
  const box = await wrap.boundingBox();
  if (!box) throw new Error("Missing .cg-wrap bounding box");
  const fileIdx = sq.charCodeAt(0) - 97;
  const rankIdx = Number(sq[1]) - 1;
  const col = isBlack ? 7 - fileIdx : fileIdx;
  const row = isBlack ? rankIdx : 7 - rankIdx;
  return {
    x: box.x + (col + 0.5) * (box.width / 8),
    y: box.y + (row + 0.5) * (box.height / 8)
  };
}

async function dragChessMove(page, uci, settleMs = 35) {
  const from = await squareCoords(page, uci.slice(0, 2));
  const to = await squareCoords(page, uci.slice(2, 4));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

async function clickChessMove(page, uci) {
  const from = await squareCoords(page, uci.slice(0, 2));
  const to = await squareCoords(page, uci.slice(2, 4));
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(to.x, to.y);
}

async function waitForValue(getter, predicate, timeoutMs = 15_000) {
  const start = Date.now();
  let lastValue;
  while (Date.now() - start < timeoutMs) {
    const val = await getter();
    lastValue = val;
    if (predicate(val)) return val;
    await new Promise((r) => setTimeout(r, 150));
  }
  const diagnostic = Array.isArray(lastValue)
    ? { isArray: true, length: lastValue.length, lastPly: lastValue[lastValue.length - 1]?.ply }
    : lastValue;
  throw new Error(`Timed out waiting for condition after ${timeoutMs}ms; last value: ${JSON.stringify(diagnostic)?.slice(0, 1000)}`);
}

async function selectWatchOption(page, watchValue, timeoutMs = 20_000) {
  const watchInput = page.getByTestId("watch-select");
  await expect(watchInput).toBeVisible({ timeout: timeoutMs });
  await watchInput.click();
  const option = page.locator(`#watch-options-0 [data-watch-value="${watchValue}"]`);
  await expect(option).toBeVisible({ timeout: timeoutMs });
  await option.click();
}

async function clearWatchSelection(page) {
  const clearBtn = page.getByRole("button", { name: "Clear watched student or game" });
  if (await clearBtn.isVisible().catch(() => false)) {
    await clearBtn.click();
  }
}

test("Student & Admin Board Controls Lock + auto-unlock on deselect, disconnect & watch lease expiry", async ({ browser }) => {
  await clearStudentRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(studentPage, "e2e4");

    // Default OFF: board controls visible
    await expect(studentPage.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(studentPage.getByRole("button", { name: "Reset" }).last()).toBeVisible();

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    const lockBtn = teacherPage.getByTestId("board-controls-lock-toggle");
    await expect(lockBtn).toBeEnabled({ timeout: 20_000 });
    await expect(lockBtn).toContainText("🔓");

    // Explicit authorized Admin action turns Lock ON
    await lockBtn.click();
    await expect(lockBtn).toContainText("🔒", { timeout: 10_000 });
    await expect(studentPage.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 10_000 });
    await expect(studentPage.getByRole("button", { name: "Reset" })).toHaveCount(0, { timeout: 10_000 });

    // Preserve Training Panel & Board Size slider accessibility while locked
    await expect(studentPage.locator('input[type="range"]').first()).toBeVisible();
    await studentPage.getByTestId("training-toggle").click();
    if (!(await studentPage.getByTestId("training-panel").isVisible().catch(() => false))) {
      await studentPage.getByTestId("training-open-panel").click();
    }
    await expect(studentPage.getByTestId("training-panel")).toBeVisible();
    await studentPage.getByTestId("training-panel").getByRole("button", { name: "Minimize panel" }).click();
    await expect(studentPage.getByTestId("training-panel-minimized")).toBeVisible();
    await studentPage.getByTestId("training-panel-minimized").click();
    await expect(studentPage.getByTestId("training-panel")).toBeVisible();
    await studentPage.getByTestId("training-toggle").click();
    await expect(studentPage.getByTestId("training-toggle")).toContainText("OFF");

    // 1) Auto-unlock when Admin switches/deselects student
    await clearWatchSelection(teacherPage);
    await expect(studentPage.getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 15_000 });

    // 2) Auto-unlock on watch-lease expiry WITHOUT another Firebase lock write
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    await expect(lockBtn).toBeEnabled({ timeout: 15_000 });
    await lockBtn.click();
    await expect(lockBtn).toContainText("🔒", { timeout: 10_000 });
    await expect(studentPage.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 10_000 });

    await adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}/watch/leaseUntil`)
      .set(Date.now() - 1000);
    await expect(studentPage.getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 10_000 });

    // 3) Auto-unlock when Admin disconnects / closes browser, and no stale lock reactivation on reconnect
    await clearWatchSelection(teacherPage);
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    await expect(lockBtn).toBeEnabled({ timeout: 15_000 });
    await lockBtn.click();
    await expect(lockBtn).toContainText("🔒", { timeout: 10_000 });
    await expect(studentPage.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 10_000 });

    // Teacher disconnects/closes tab -> student unlocks automatically via real RTDB onDisconnect + trigger (no manual presence overwrite)
    await teacherPage.close();
    await expect(studentPage.getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 15_000 });

    // Reconnect Admin browser: lock stays OFF (no stale reactivation)
    const teacherPage2 = await teacherCtx.newPage();
    await teacherPage2.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await teacherPage2.waitForTimeout(1500);
    await expect(studentPage.getByRole("button", { name: "Undo" })).toBeVisible({ timeout: 5_000 });
    expect((await adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).get()).exists()).toBe(false);
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearStudentRtdbState();
  }
});

test("Play workflow: refresh resume, New Game replacement, 29-ply LEFT delete vs 30-ply LEFT retain, completed <30 ply review & notation scores", async ({ browser }) => {
  await clearStudentRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();
  studentPage.on('console', (message) => { if (message.text().includes('[play training]')) console.log('Play lifecycle browser diagnostic:', message.text()); });

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, "e2e4", 100);
    await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val(), Boolean, 15_000);
    await studentPage.getByTestId("play-new-game").click();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const opportunityDetection = studentPage.getByTestId("board-opportunity-detection-toggle");
    await opportunityDetection.check();
    await expect(opportunityDetection).toBeChecked();
    await opportunityDetection.uncheck();
    await expect(opportunityDetection).not.toBeChecked();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();

    // Play 2 moves, wait for save, reload browser -> latest game resumes intact (NOT LEFT)
    await clickChessMove(studentPage, LEGAL_30_UCIS[0]);
    await clickChessMove(studentPage, LEGAL_30_UCIS[1]);
    const liveAfter2 = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames`).get()).val(),
      (val) => val && Object.values(val).some((g) => Array.isArray(g.moveHistory) && g.moveHistory.length === 2),
      15_000
    );
    const game29Id = Object.entries(liveAfter2)
      .find(([, game]) => Array.isArray(game?.moveHistory) && game.moveHistory.length === 2)?.[0];
    expect(game29Id, "select the newly played two-ply game, not an earlier active record").toBeTruthy();

    await studentPage.reload({ waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await expect(studentPage.getByRole("button", { name: "a3" })).toBeVisible({ timeout: 15_000 });
    await expect(studentPage.getByRole("button", { name: "a6" })).toBeVisible({ timeout: 15_000 });
    expect((await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${game29Id}/status`).get()).val()).toBe("active");

    // Continue playing up to exact 29 plies
    for (let i = 2; i < 29; i += 1) {
      await dragChessMove(studentPage, LEGAL_30_UCIS[i]);
    }
    await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${game29Id}/moveHistory`).get()).val(),
      (hist) => Array.isArray(hist) && hist.length === 29,
      15_000
    );

    // Click New Game -> 29-ply unfinished game becomes LEFT -> IMMEDIATELY DELETED & fenced
    await studentPage.getByTestId("play-new-game").click();
    const activeAfterNewGame = await waitForValue(async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val(),
      (id) => typeof id === "string" && id !== game29Id, 15_000);
    expect(activeAfterNewGame).not.toBe(game29Id);
    await waitForValue(
      async () => ({
        saved: (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${game29Id}`).get()).exists(),
        local: (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${game29Id}`).get()).exists(),
        idx: (await adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}/${game29Id}`).get()).exists(),
        fence: (await adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}/${game29Id}/status`).get()).val()
      }),
      (s) => !s.saved && !s.local && !s.idx && s.fence === "deleted",
      15_000
    );

    // Start playing second game to exact 30 legal plies, then click New Game -> COMPACTED & RETAINED
    for (let i = 0; i < 30; i += 1) {
      await dragChessMove(studentPage, LEGAL_30_UCIS[i]);
    }
    const saved30Games = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames`).get()).val(),
      (val) => val && Object.values(val).some((g) => Array.isArray(g.moveHistory) && g.moveHistory.length === 30),
      15_000
    );
    const game30Id = Object.keys(saved30Games).find((id) => id !== game29Id);
    expect(game30Id).toBeTruthy();

    await studentPage.getByTestId("play-new-game").click();
    const retained30 = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${game30Id}`).get()).val(),
      (val) => val && val.retentionSchemaVersion === 2 && val.status === "left" && val.legalPlies === 30,
      15_000
    );
    expect(retained30.moveHistory).toBeUndefined();
    expect(retained30.moves.trim().split(/\s+/).length).toBe(30);
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${game30Id}`).get()).exists()).toBe(false);
    // Deliver the delayed score after LEFT compaction and verify Admin renders
    // it against the original first ply rather than merely retaining the map.
    await studentPage.evaluate(async (gid) => {
      const { saveFinalGameScoresCall } = await import("/src/services/playTrainingService.js");
      await saveFinalGameScoresCall({
        gameId: gid,
        scoresByPly: { "0": { winningAccuracyCpl: 0, qualityTag: "best", studentColor: "white" } },
        trainingColor: "black"
      });
    }, game30Id);

    // Keep an authenticated Admin selector subscribed before the finished game exists.
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await teacherPage.getByTestId("watch-select").click();

    // Third game: completed checkmate <30 plies (4 plies Fool's Mate) + attach score + compact review
    for (const uci of FOOLS_MATE_UCIS) {
      await dragChessMove(studentPage, uci);
    }
    const finGames = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames`).get()).val(),
      (val) => val && Object.values(val).some((g) => g.gameId !== game30Id && g.finished === true),
      15_000
    );
    const compGameId = Object.keys(finGames).find((id) => id !== game30Id);
    expect(compGameId).toBeTruthy();

    // Compact completed <30 ply game to v2 first, then deliver delayed per-move score
    await studentPage.evaluate(async (gid) => {
      const { finalizePreviousPlayGameCall, saveFinalGameScoresCall } = await import("/src/services/playTrainingService.js");
      await finalizePreviousPlayGameCall({ gameId: gid, reason: "completed" });
      // Submit the later Black ply before the earlier White ply to verify that
      // delayed, out-of-order score calls merge without moving annotations.
      await saveFinalGameScoresCall({
        gameId: gid,
        scoresByPly: { "3": { winningAccuracyCpl: 250, qualityTag: "excellent", studentColor: "black", completedAt: Date.now() } }
      });
      await saveFinalGameScoresCall({
        gameId: gid,
        scoresByPly: { "0": { winningAccuracyCpl: 0, qualityTag: "best", studentColor: "white", completedAt: Date.now() } }
      });
    }, compGameId);

    const compactedComp = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${compGameId}`).get()).val(),
      (val) => val && val.retentionSchemaVersion === 2 && val.finished === true && val.legalPlies === 4
        && val.scoresByPly?.["0"]?.winningAccuracyCpl === 0 && val.scoresByPly?.["3"]?.winningAccuracyCpl === 250,
      15_000
    );
    expect(compactedComp.scoresByPly["0"].studentColor).toBe("white");
    expect(compactedComp.scoresByPly["3"].studentColor).toBe("black");

    // The already-open selector receives the completed game without a refresh.
    const scoreAtAdminOpen = await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${compGameId}/scoresByPly`).get();
    console.log(`Phase 5 historical score before watch: ${JSON.stringify(scoreAtAdminOpen.val())}`);
    await expect(teacherPage.locator(`#watch-options-0 [data-watch-value="saved:${STUDENT_UID}:${compGameId}"]`)).toBeVisible({ timeout: 20_000 });
    await expect(teacherPage.locator(`#watch-options-0 [data-watch-value="saved:${STUDENT_UID}:${game30Id}"]`)).toBeVisible({ timeout: 20_000 });
    await expect(teacherPage.locator(`#watch-options-0 [data-watch-value="saved:${STUDENT_UID}:${game29Id}"]`)).toHaveCount(0);
    await teacherPage.locator(`#watch-options-0 [data-watch-value="saved:${STUDENT_UID}:${compGameId}"]`).click();
    const scoreAsReadByAdmin = await teacherPage.evaluate(async ({ uid, gid }) => {
      const { getSavedPlayGame } = await import("/src/services/firebase.js");
      const game = await getSavedPlayGame(uid, gid);
      return game?.scoresByPly || null;
    }, { uid: STUDENT_UID, gid: compGameId });
    console.log(`Phase 5 historical score read by Admin client: ${JSON.stringify(scoreAsReadByAdmin)}`);

    await expect(teacherPage.getByRole("button", { name: "f3" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "Qh4#" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.locator(".move-notation__score").first()).toContainText(/^\d+%/, { timeout: 10_000 });
    const firstFinishedPly = teacherPage.locator(".move-notation__token").filter({ has: teacherPage.getByRole("button", { name: "f3" }) });
    const lastFinishedPly = teacherPage.locator(".move-notation__token").filter({ has: teacherPage.getByRole("button", { name: "Qh4#" }) });
    let currentWhitePlyScore = null;
    let stableSignature = "";
    let stableSince = Date.now();
    const stabilityDeadline = Date.now() + 20_000;
    while (Date.now() < stabilityDeadline && Date.now() - stableSince < 5_000) {
      currentWhitePlyScore = (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${compGameId}/scoresByPly/0`).get()).val();
      const signature = `${currentWhitePlyScore?.winningAccuracyCpl}:${currentWhitePlyScore?.completedAt}`;
      if (signature !== stableSignature) { stableSignature = signature; stableSince = Date.now(); }
      await studentPage.waitForTimeout(200);
    }
    expect(Number.isFinite(currentWhitePlyScore?.winningAccuracyCpl)).toBe(true);
    const expectedWhitePercentage = Math.round(100 * Math.exp(-Math.max(0, currentWhitePlyScore.winningAccuracyCpl) / 250));
    await expect(firstFinishedPly.locator(".move-notation__score")).toContainText(new RegExp(`^${expectedWhitePercentage}%$`));
    await expect(lastFinishedPly.locator(".move-notation__score")).toHaveCount(0);
    // Step through notation
    await teacherPage.getByRole("button", { name: "f3" }).click();
    await expect(teacherPage.getByRole("button", { name: "f3" })).toHaveClass(/is-selected/);

    await selectWatchOption(teacherPage, `saved:${STUDENT_UID}:${game30Id}`);
    await expect(teacherPage.locator(`#watch-options-0`)).toHaveCount(0);
    await expect(teacherPage.getByRole("button", { name: "a3" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "Rb8" })).toBeVisible({ timeout: 15_000 });
    const leftPly = teacherPage.locator(".move-notation__token").filter({ has: teacherPage.getByRole("button", { name: "a3" }) });
    let currentLeftPlyScore = null;
    let leftStableSignature = "";
    let leftStableSince = Date.now();
    const leftStabilityDeadline = Date.now() + 20_000;
    while (Date.now() < leftStabilityDeadline && Date.now() - leftStableSince < 5_000) {
      currentLeftPlyScore = (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${game30Id}/scoresByPly/0`).get()).val();
      const signature = `${currentLeftPlyScore?.winningAccuracyCpl}:${currentLeftPlyScore?.completedAt}`;
      if (signature !== leftStableSignature) { leftStableSignature = signature; leftStableSince = Date.now(); }
      await studentPage.waitForTimeout(200);
    }
    expect(Number.isFinite(currentLeftPlyScore?.winningAccuracyCpl)).toBe(true);
    const expectedLeftPercentage = Math.round(100 * Math.exp(-Math.max(0, currentLeftPlyScore.winningAccuracyCpl) / 250));
    await expect(leftPly.locator(".move-notation__score")).toContainText(new RegExp(`^${expectedLeftPercentage}%$`), { timeout: 15_000 });
    console.log(`Phase 5 LEFT historical ply 0: ${currentLeftPlyScore.winningAccuracyCpl} CPL → ${expectedLeftPercentage}%`);
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 Training Levels 1, 2 and 3 persist through the Student interface", async ({ browser }) => {
  test.setTimeout(90_000);
  await clearStudentRtdbState();
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await loginViaEmulator(page, STUDENT_EMAIL, STUDENT_PASSWORD);
    await page.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(page, "e2e4");
    await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val(),
      (fen) => typeof fen === "string" && fen.split(/\s+/)[1] === "b", 15_000);
    await page.getByTestId("play-new-game").click();
    await page.getByTestId("training-toggle").click();
    const panel = page.getByTestId("training-panel");
    if (!(await panel.isVisible().catch(() => false))) await page.getByTestId("training-open-panel").click();
    await expect(panel).toBeVisible({ timeout: 15_000 });
    const settings = panel.getByRole("button", { name: "Training settings" });
    await settings.click();
    const level = panel.getByTestId("training-panel-level");
    for (const expectedLevel of [1, 2, 3]) {
      await level.fill(String(expectedLevel));
      await level.press("Enter");
      await expect(panel.getByText(new RegExp(`Level ${expectedLevel}\\s+•`))).toBeVisible();
      const saved = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session/level`).get()).val(),
        (value) => Number(value) === expectedLevel, 15_000);
      expect(Number(saved)).toBe(expectedLevel);
    }
    console.log("Phase 5 Training Levels rendered and persisted: 1, 2, 3");
  } finally {
    await context.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 Admin keeps two watched Students isolated while switching one board", async ({ browser }) => {
  test.setTimeout(180_000);
  await clearStudentRtdbState();
  const secondEmail = `phase5-${Date.now()}@example.test`;
  const secondPassword = `Phase5-${Date.now()}-Secure!`;
  const secondUser = await adminApp.auth().createUser({ email: secondEmail, password: secondPassword, displayName: "Phase 5 Student B" });
  const secondUid = secondUser.uid;
  const studentAContext = await browser.newContext();
  const studentBContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const studentAPage = await studentAContext.newPage();
  const studentBPage = await studentBContext.newPage();
  const adminPage = await adminContext.newPage();
  try {
    await Promise.all([
      adminDb.ref(`authorization/users/${secondUid}`).set({ accountStatus: "active", roles: { student: true }, lessonPermissions: {}, lessonPermissionRevision: 0, revokedAfterAuthTimeSeconds: 0 }),
      adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).set({ assignment: { active: true, createdAt: Date.now() }, watch: { enabled: false, leaseUntil: null } }),
      adminDb.ref(`authorization/studentTeacherIndex/${secondUid}/${TEACHER_UID}`).set({ active: true }),
      adminDb.ref(`profiles/${secondUid}`).set({ displayName: "Phase 5 Student B" })
    ]);
    await loginViaEmulator(studentAPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(studentBPage, secondEmail, secondPassword);
    await loginViaEmulator(adminPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    for (const [page, uid, firstMove] of [[studentAPage, STUDENT_UID, "e2e4"], [studentBPage, secondUid, "d2d4"]]) {
      await page.goto("/#/play", { waitUntil: "domcontentloaded" });
      await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
      await clickChessMove(page, firstMove);
      await waitForValue(async () => (await adminDb.ref(`liveBoards/${uid}/fen`).get()).val(), Boolean, 20_000);
      await page.getByTestId("play-new-game").click();
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      const detection = page.getByTestId("board-opportunity-detection-toggle");
      if (await detection.isChecked()) await detection.uncheck();
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByTestId("training-toggle").click();
      const panel = page.getByTestId("training-panel");
      if (!(await panel.isVisible().catch(() => false))) await page.getByTestId("training-open-panel").click();
      const takeover = panel.getByRole("button", { name: "Take Over" });
      const moveSubmission = panel.getByText("Move Submission", { exact: true });
      const readiness = await Promise.race([
        takeover.waitFor({ state: "visible", timeout: 15_000 }).then(() => "take-over").catch(() => null),
        moveSubmission.waitFor({ state: "visible", timeout: 15_000 }).then(() => "ready").catch(() => null)
      ]);
      if (readiness === "take-over") {
        await takeover.click();
        await expect(moveSubmission).toBeVisible({ timeout: 20_000 });
      } else {
        expect(readiness, "Training should be owned or expose Take Over").toBe("ready");
      }
      await clickChessMove(page, firstMove);
      await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });
      await panel.getByTestId("training-finish-analysis").click();
      await panel.getByTestId("training-start-dm").click();
      const chooseMove = panel.getByRole("button", { name: "Choose" }).first();
      await expect(chooseMove).toBeEnabled({ timeout: 20_000 });
      await chooseMove.click();
      const scored = await waitForValue(async () => (await adminDb.ref(`liveBoards/${uid}/playTraining/session`).get()).val(),
        (session) => session?.decisionMove?.san === (firstMove === "e2e4" ? "e4" : "d4")
          && Number.isFinite(session?.scores?.winningAccuracyCpl), 60_000);
      expect(scored.decisionMove.san).toBe(firstMove === "e2e4" ? "e4" : "d4");
      expect(Number.isFinite(scored.scoresByPly?.["0"]?.winningAccuracyCpl)).toBe(true);
    }

    await adminPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    const count = adminPage.getByTestId("admin-board-count");
    await count.fill("2");
    await count.press("Enter");
    const chooseStudent = async (boardIndex, uid) => {
      await adminPage.getByRole("combobox", { name: "Watch: Select student / game" }).nth(boardIndex).click();
      const option = adminPage.locator(`#watch-options-${boardIndex} [data-watch-value="student:${uid}"]`);
      await expect(option).toBeVisible({ timeout: 20_000 });
      await option.click();
    };
    await chooseStudent(0, STUDENT_UID);
    await chooseStudent(1, secondUid);
    const board0 = adminPage.locator(".compact-card").nth(0);
    const board1 = adminPage.locator(".compact-card").nth(1);
    await expect(board0.locator(".admin-training-san").filter({ hasText: "e4" })).toBeVisible({ timeout: 20_000 });
    await expect(board1.locator(".admin-training-san").filter({ hasText: "d4" })).toBeVisible({ timeout: 20_000 });
    await chooseStudent(0, secondUid);
    await expect(board0.locator(".admin-training-san").filter({ hasText: "d4" })).toBeVisible({ timeout: 20_000 });
    await expect(board0.locator(".admin-training-san").filter({ hasText: "e4" })).toHaveCount(0);
    await expect(board1.locator(".admin-training-san").filter({ hasText: "d4" })).toBeVisible();
    console.log("Phase 5 two-student Admin isolation passed: board 0 switched e4 → d4; board 1 retained d4");
  } finally {
    await studentAContext.close();
    await studentBContext.close();
    await adminContext.close();
    await adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).remove();
    await adminDb.ref(`authorization/studentTeacherIndex/${secondUid}`).remove();
    await adminDb.ref(`authorization/users/${secondUid}`).remove();
    await adminDb.ref(`profiles/${secondUid}`).remove();
    await adminDb.ref(`liveBoards/${secondUid}`).remove();
    await adminDb.ref(`users/${secondUid}`).remove();
    await adminDb.ref(`adminWatchIndex/students/${secondUid}`).remove();
    await adminDb.ref(`adminWatchIndex/savedGames/${secondUid}`).remove();
    await adminApp.auth().deleteUser(secondUid).catch(() => {});
    await clearStudentRtdbState();
  }
});

test("Phase 5 online room training candidate reaches Admin and persists with the room", async ({ browser }) => {
  test.setTimeout(120_000);
  await clearStudentRtdbState();
  const secondEmail = `phase5-room-${Date.now()}@example.test`;
  const secondPassword = `Phase5-Room-${Date.now()}-Secure!`;
  const secondUser = await adminApp.auth().createUser({ email: secondEmail, password: secondPassword, displayName: "Phase 5 Room Student B" });
  const secondUid = secondUser.uid;
  const studentContext = await browser.newContext();
  const secondStudentContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  const secondStudentPage = await secondStudentContext.newPage();
  const adminPage = await adminContext.newPage();
  let roomId = null;
  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(secondStudentPage, secondEmail, secondPassword);
    await loginViaEmulator(adminPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await Promise.all([
      adminDb.ref(`authorization/users/${secondUid}`).set({ accountStatus: "active", roles: { student: true }, lessonPermissions: {}, lessonPermissionRevision: 0, revokedAfterAuthTimeSeconds: 0 }),
      adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).set({ assignment: { active: true, createdAt: Date.now() }, watch: { enabled: false, leaseUntil: null } }),
      adminDb.ref(`authorization/studentTeacherIndex/${secondUid}/${TEACHER_UID}`).set({ active: true }),
      adminDb.ref(`profiles/${secondUid}`).set({ displayName: "Phase 5 Room Student B" })
    ]);
    const match = await adminPage.evaluate(async () => {
      const { createMatchRoom } = await import("/src/services/matchRoomService.js");
      const user = (await import("/src/services/firebase.js")).auth.currentUser;
      return createMatchRoom({ user, clockMinutes: 0 });
    });
    const parsedRoom = new URL(match.whiteUrl);
    roomId = new URLSearchParams(parsedRoom.hash.split("?")[1]).get("room");
    expect(roomId).toBeTruthy();
    await studentPage.goto(match.whiteUrl, { waitUntil: "domcontentloaded" });
    await secondStudentPage.goto(match.blackUrl, { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await expect(secondStudentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await waitForValue(async () => (await adminDb.ref(`rooms/${roomId}/status`).get()).val(), (status) => status === "active", 20_000);

    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await studentPage.getByRole("button", { name: "OFF", exact: true }).click();
    const validation = studentPage.getByLabel("Opportunity validation");
    if (await validation.isChecked()) await validation.uncheck();
    await expect(validation).not.toBeChecked();
    const panel = studentPage.getByTestId("training-panel");
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await panel.getByRole("button", { name: "Training settings" }).click();
    await panel.getByTestId("training-side").selectOption("black");
    await panel.getByTestId("training-side").selectOption("white");
    await panel.getByRole("button", { name: "Training settings" }).click();
    await expect(panel.getByText("Move Submission", { exact: true })).toBeVisible({ timeout: 20_000 });
    await studentPage.locator(".cg-wrap").scrollIntoViewIfNeeded();
    await dragChessMove(studentPage, "e2e4", 100);
    await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });

    const roomTraining = await waitForValue(async () => (await adminDb.ref(`rooms/${roomId}/training/${STUDENT_UID}`).get()).val(),
      (record) => Array.isArray(record?.state?.draft?.submissions) && record.state.draft.submissions.length === 1, 20_000);
    expect(roomTraining.game).toEqual({ kind: "room", gameId: roomId });
    expect(roomTraining.state.draft.submissions[0].san).toBe("e4");
    const mirroredSubmission = await waitForValue(
      async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session/submissions`).get()).val(),
      (submissions) => Array.isArray(submissions) && submissions.some((submission) => submission?.san === "e4"),
      20_000
    );
    const watchedProjection = (await adminDb.ref(`adminWatchIndex/students/${STUDENT_UID}/playTraining/session/submissions`).get()).val();
    expect(mirroredSubmission.some((submission) => submission.san === "e4")).toBe(true);
    expect(Array.isArray(watchedProjection) && watchedProjection.some((submission) => submission?.san === "e4")).toBe(true);
    const crossStudentWriteCode = await secondStudentPage.evaluate(async ({ targetRoomId, targetUid }) => {
      const [{ db }, { ref, set }] = await Promise.all([
        import("/src/services/firebase.js"),
        import("/node_modules/.vite/deps/firebase_database.js")
      ]);
      try {
        await set(ref(db, `rooms/${targetRoomId}/training/${targetUid}/state/draft`), { submissions: [{ san: "d4" }] });
        return "unexpected-success";
      } catch (error) {
        return error?.code || "unknown-error";
      }
    }, { targetRoomId: roomId, targetUid: STUDENT_UID });
    expect(String(crossStudentWriteCode).toLowerCase()).toContain("permission_denied");

    await adminPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(adminPage, `student:${STUDENT_UID}`);
    await adminPage.getByRole("button", { name: "Expand student opportunity moves" }).click();
    await expect(adminPage.locator(".admin-training-san").filter({ hasText: "e4" })).toBeVisible({ timeout: 20_000 });
    await panel.getByTestId("training-finish-analysis").click();
    await panel.getByTestId("training-start-dm").click();
    const chooseMove = panel.getByRole("button", { name: "Choose" }).first();
    await expect(chooseMove).toBeEnabled({ timeout: 20_000 });
    await chooseMove.click();
    const onlineDecision = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => session?.decisionMove?.san === "e4", 20_000);
    expect(onlineDecision.decisionMove.san).toBe("e4");
    const playedRoomFen = await waitForValue(async () => (await adminDb.ref(`rooms/${roomId}/board/fen`).get()).val(),
      (fen) => typeof fen === "string" && new Chess(fen).turn() === "b", 20_000);
    const expectedRoomGame = new Chess();
    expectedRoomGame.move("e4");
    expect(playedRoomFen).toBe(expectedRoomGame.fen());
    const roomHistory = (await adminDb.ref(`rooms/${roomId}/history`).get()).val() || {};
    expect(Object.values(roomHistory).some((entry) => entry?.san === "e4" && entry?.uci === "e2e4")).toBe(true);
    const completedOnlineSession = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => Number.isFinite(session?.scoresByPly?.["0"]?.winningAccuracyCpl), 60_000);
    expect(completedOnlineSession.scoresByPly["0"].studentColor).toBe("white");
    expect(completedOnlineSession.scoresByPly["0"].winningAccuracyCpl).toBe(0);
    expect(completedOnlineSession.scores?.winningAccuracyIsBest).toBe(true);
    expect(completedOnlineSession.scores?.decisionMakingAccuracy).toBe(100);
    const roomTurnKey = encodeURIComponent(completedOnlineSession.decisionTurnKey);
    const persistedRoomDecision = await waitForValue(async () => (await adminDb.ref(`rooms/${roomId}/training/${STUDENT_UID}/completedTurns/${roomTurnKey}/decision`).get()).val(),
      (decision) => Number.isFinite(decision?.winningAccuracyCpl), 20_000);
    expect(persistedRoomDecision.winningAccuracyCpl).toBe(0);
    expect(persistedRoomDecision.winningAccuracyIsBest).toBe(true);
    console.log(`Phase 5 online room decision played ${onlineDecision.decisionMove.san}; score ply 0 ${completedOnlineSession.scoresByPly["0"].winningAccuracyCpl} CPL`);
    console.log(`Phase 5 online room training candidate persisted at rooms/${roomId}/training/${STUDENT_UID} and rendered in Admin`);
  } finally {
    await studentContext.close();
    await secondStudentContext.close();
    await adminContext.close();
    if (roomId) {
      await adminDb.ref(`rooms/${roomId}`).remove();
      await adminDb.ref(`userRooms/${STUDENT_UID}`).remove();
      await adminDb.ref(`userRooms/${secondUid}`).remove();
    }
    await adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).remove();
    await adminDb.ref(`authorization/studentTeacherIndex/${secondUid}`).remove();
    await adminDb.ref(`authorization/users/${secondUid}`).remove();
    await adminDb.ref(`profiles/${secondUid}`).remove();
    await adminDb.ref(`liveBoards/${secondUid}`).remove();
    await adminDb.ref(`users/${secondUid}`).remove();
    await adminDb.ref(`adminWatchIndex/students/${secondUid}`).remove();
    await adminApp.auth().deleteUser(secondUid).catch(() => {});
    await clearStudentRtdbState();
  }
});

test("Tactics Trainer student review remains saved while Admin omits offline review group", async ({ browser }) => {
  await clearStudentRtdbState();
  const backrankRows = fs.readFileSync(path.join(process.cwd(), "src", "assets", "tactics", "backrankmate.csv"), "utf8")
    .trim().split(/\r?\n/).slice(1).map((line) => {
      const [id, fen, moves] = line.split(",");
      return { id, fen: fen?.trim(), moves: (moves || "").trim().split(/\s+/) };
    });

  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/tactics", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });

    // Select Back Rank Mate local CSV puzzle set
    const setSelect = studentPage.locator("select").first();
    const targetOptionValue = await setSelect.locator('option[value*="backrankmate"]').first().getAttribute("value");
    expect(targetOptionValue).toBeTruthy();
    await setSelect.selectOption(targetOptionValue);

    // Wait for first puzzle FEN on liveBoards + auto-move 0 to land so student move is after auto-move
    const matchedPuzzle = await waitForValue(
      async () => {
        const fen = (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val();
        if (!fen) return null;
        for (const row of backrankRows) {
          if (!row.fen || row.moves.length < 2) continue;
          const chess = new Chess(row.fen);
          const auto0 = chess.move({ from: row.moves[0].slice(0, 2), to: row.moves[0].slice(2, 4), promotion: row.moves[0][4] });
          if (auto0 && chess.fen().split(" ")[0] === String(fen).split(" ")[0]) {
            return row;
          }
        }
        return null;
      },
      Boolean,
      20_000
    );

    // Play the real student solution move(s) on the Tactics board!
    for (let i = 1; i < matchedPuzzle.moves.length; i += 2) {
      await dragChessMove(studentPage, matchedPuzzle.moves[i]);
      if (i + 1 < matchedPuzzle.moves.length) {
        await studentPage.waitForTimeout(700);
      }
    }

    // Student Tactics still records the solved attempt and scores after the Admin review feed was removed.
    const tacticsIndex = await waitForValue(
      async () => (await adminDb.ref(`adminWatchIndex/tacticsReviews/${STUDENT_UID}`).get()).val(),
      (val) => val && Object.keys(val).length > 0,
      15_000
    );
    const attemptId = Object.keys(tacticsIndex)[0];
    expect(tacticsIndex[attemptId]?.result).toBe("solved");
    expect(tacticsIndex[attemptId]?.accuracy).toBe(100);

    // Admin must not offer offline Tactics review entries or render an offline review card.
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await teacherPage.getByTestId("watch-select").click();
    await expect(teacherPage.locator(`#watch-options-0 [data-watch-value^="tactics:"]`)).toHaveCount(0);
    await expect(teacherPage.getByTestId("tactics-review-card-0")).toHaveCount(0);
    expect(tacticsIndex[attemptId]?.result).toBe("solved", "student Tactics history remains available in storage");
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 history persists 13/14/15/29/30/31/54/100 plies through refresh, reconnect, resume, and finalization", async ({ browser }) => {
  test.setTimeout(600_000);
  await clearStudentRtdbState();
  let context = await browser.newContext();
  let page = await context.newPage();
  const chess = new Chess();
  const uciLine = [];
  const seen = new Set([chess.fen().split(" ").slice(0, 4).join(" ")]);
  let state = 917;
  const random = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
  while (uciLine.length < 100) {
    const candidates = chess.moves({ verbose: true }).sort(() => random() - 0.5);
    let selected = null;
    for (const candidate of candidates) {
      const probe = new Chess(chess.fen());
      probe.move(candidate);
      const key = probe.fen().split(" ").slice(0, 4).join(" ");
      if (!seen.has(key)) { selected = candidate; break; }
    }
    if (!selected) throw new Error(`Unable to construct nonrepeating legal history after ${uciLine.length} plies`);
    chess.move(selected);
    uciLine.push(`${selected.from}${selected.to}${selected.promotion || ""}`);
    seen.add(chess.fen().split(" ").slice(0, 4).join(" "));
  }
  const sanLine = [];
  const expectedHistory = [];
  const replay = new Chess();
  for (const uci of uciLine) {
    const before = replay.fen();
    const move = replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
    sanLine.push(move.san);
    expectedHistory.push({ san: move.san, from: move.from, to: move.to, promotion: move.promotion || null, before, fen: replay.fen() });
  }

  const verifySaved = async (gameId, ply) => {
    const saved = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameId}`).get()).val(),
      (value) => Array.isArray(value?.moveHistory) && value.moveHistory.length >= ply, 20_000);
    const actual = saved.moveHistory.slice(0, ply).map((move) => move.san);
    expect(actual, `persisted SAN at ${ply} plies`).toEqual(sanLine.slice(0, ply));
    expect(saved.moveHistory.slice(0, ply).map(({ san, from, to, promotion, before, fen }) => ({ san, from, to, promotion: promotion || null, before, fen })),
      `persisted move details and FEN at ${ply} plies`).toEqual(expectedHistory.slice(0, ply));
    return saved;
  };
  const waitForOwnedGame = (gameId, timeoutMs = 20_000) => waitForValue(async () => {
    const index = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val();
    const record = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gameId}`).get()).val();
    return { index, sync: record?.sync || null, activeSessions: record?.activeSessions || null,
      status: record?.meta?.status || null, generation: record?.meta?.retentionGeneration || null };
  }, (state) => state.index?.currentLocalGameId === gameId
    && !!state.sync?.gameOwnerSessionId && !!state.sync?.trainingOwnerSessionId
    && state.activeSessions?.[state.sync.gameOwnerSessionId]?.gameOwnerSessionId === state.sync.gameOwnerSessionId
    && state.activeSessions?.[state.sync.gameOwnerSessionId]?.trainingOwnerSessionId === state.sync.trainingOwnerSessionId,
  timeoutMs);

  try {
    await loginViaEmulator(page, STUDENT_EMAIL, STUDENT_PASSWORD);
    await page.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    const initialGameId = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
    expect(initialGameId).toMatch(/^ltg_[A-Za-z0-9_]+$/);
    const initialOwner = await waitForValue(async () => ({
      index: (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val(),
      record: (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${initialGameId}`).get()).val()
    }), (state) => state.index?.currentLocalGameId === initialGameId
      && !!state.record?.sync?.gameOwnerSessionId && !!state.record?.sync?.trainingOwnerSessionId
      && state.record.activeSessions?.[state.record.sync.gameOwnerSessionId]?.trainingOwnerSessionId === state.record.sync.trainingOwnerSessionId, 15_000);
    expect(initialOwner.index.currentLocalGameId).toBe(initialGameId);
    let gameId = null;
    const checkpoints = new Set([12, 13, 14, 15, 29, 30, 31, 54, 100]);
    for (let i = 0; i < uciLine.length; i += 1) {
      await clickChessMove(page, uciLine[i]);
      if (uciLine[i].length > 4) await page.getByRole("button", { name: "Queen", exact: true }).click();
      const ply = i + 1;
      const renderedMoves = page.locator(".board-wrapper").locator(":scope > div").last().locator("button:not(.copy-pgn-button)");
      await expect(renderedMoves, `browser-rendered move count at ply ${ply} after ${uciLine[i]} (${sanLine[i]})`).toHaveCount(ply, { timeout: 8_000 });
      if (!checkpoints.has(ply)) continue;
      const games = (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames`).get()).val() || {};
      gameId ||= Object.keys(games).find((id) => games[id]?.status === "active");
      expect(gameId, `active game exists at ${ply} plies`).toBeTruthy();
      await verifySaved(gameId, ply);
      if (ply === 13 || ply === 31) {
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
        await verifySaved(gameId, ply);
        await waitForOwnedGame(gameId);
      }
      if (ply === 54) {
        await context.setOffline(true);
        await page.waitForTimeout(1_000);
        await context.setOffline(false);
        await expect(renderedMoves, "same browser resumes after network reconnect").toHaveCount(ply, { timeout: 20_000 });
        await verifySaved(gameId, ply);
        await waitForOwnedGame(gameId, 30_000);
      }
    }
    await waitForOwnedGame(gameId);
    const activeRecord = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gameId}`).get()).val();
    expect(activeRecord, 'the 100-ply active game still has its canonical local ownership record').toBeTruthy();
    const finalized = await page.evaluate(async ({ id, record }) => {
      const { finalizePreviousPlayGameCall } = await import("/src/services/playTrainingService.js");
      return finalizePreviousPlayGameCall({ gameId: id, reason: "left", expectedCurrentGameId: id,
        gameSessionId: record.sync.gameOwnerSessionId, trainingSessionId: record.sync.trainingOwnerSessionId,
        expectedGeneration: record.meta.retentionGeneration });
    }, { id: gameId, record: activeRecord });
    expect(finalized).toBeTruthy();
    const compact = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameId}`).get()).val(),
      (value) => value?.retentionSchemaVersion === 2 && value?.legalPlies === 100, 20_000);
    expect(compact.moves.trim().split(/\s+/)).toEqual(uciLine);
    expect(compact.status).toBe("left");
  } finally {
    await context.close().catch(() => {});
    await clearStudentRtdbState();
  }
});

test("Play New Game retention boundary is verified from browser gameplay and canonical RTDB records", async ({ browser }) => {
  test.setTimeout(600_000);
  await clearStudentRtdbState();
  const context = await browser.newContext();
  const page = await context.newPage();
  const targets = [12, 13, 14, 15, 29, 30, 31, 54, 100];
  const chess = new Chess();
  const uciLine = [];
  const seen = new Set([chess.fen().split(" ").slice(0, 4).join(" ")]);
  let state = 5317;
  const random = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
  while (uciLine.length < 100) {
    const candidates = chess.moves({ verbose: true }).sort(() => random() - 0.5);
    let selected = null;
    for (const candidate of candidates) {
      const probe = new Chess(chess.fen());
      const moved = probe.move(candidate);
      const key = probe.fen().split(" ").slice(0, 4).join(" ");
      if (moved && !probe.isGameOver() && !seen.has(key)) { selected = candidate; seen.add(key); break; }
    }
    if (!selected) throw new Error(`Could not build a legal boundary line at ply ${uciLine.length + 1}`);
    chess.move(selected);
    uciLine.push(`${selected.from}${selected.to}${selected.promotion || ""}`);
  }

  try {
    await loginViaEmulator(page, STUDENT_EMAIL, STUDENT_PASSWORD);
    await page.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    for (const target of targets) {
      const gameId = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
      expect(gameId).toMatch(/^ltg_[A-Za-z0-9_]+$/);
      for (let ply = 0; ply < target; ply += 1) {
        await clickChessMove(page, uciLine[ply]);
        if (uciLine[ply].length > 4) await page.getByRole("button", { name: "Queen", exact: true }).click();
      }
      const active = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameId}`).get()).val(),
        (record) => Array.isArray(record?.moveHistory) && record.moveHistory.length === target, 20_000);
      const expectedChess = new Chess();
      for (let ply = 0; ply < target; ply += 1) {
        const move = uciLine[ply];
        expectedChess.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) });
      }
      expect(active.fen).toBe(expectedChess.fen());
      const finishedGameId = gameId;
      await page.getByTestId("play-new-game").click();
      const nextGameId = await waitForValue(async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val(),
        (id) => typeof id === "string" && id !== finishedGameId, 20_000);
      expect(nextGameId).not.toBe(finishedGameId);

      const savedPath = `liveBoards/${STUDENT_UID}/savedPlayGames/${finishedGameId}`;
      const localPath = `users/${STUDENT_UID}/playTraining/localGames/${finishedGameId}`;
      const indexPath = `adminWatchIndex/savedGames/${STUDENT_UID}/${finishedGameId}`;
      if (target < 30) {
        const deletion = await waitForValue(async () => ({
          saved: (await adminDb.ref(savedPath).get()).exists(),
          local: (await adminDb.ref(localPath).get()).exists(),
          index: (await adminDb.ref(indexPath).get()).exists(),
          fence: (await adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}/${finishedGameId}/status`).get()).val()
        }), (value) => !value.saved && !value.local && !value.index && value.fence === "deleted", 20_000);
        expect(deletion).toEqual({ saved: false, local: false, index: false, fence: "deleted" });
      } else {
        const retained = await waitForValue(async () => (await adminDb.ref(savedPath).get()).val(),
          (record) => record?.status === "left" && record?.retentionSchemaVersion === 2 && record?.legalPlies === target, 20_000);
        expect(retained.moveHistory).toBeUndefined();
        expect(retained.moves.trim().split(/\s+/)).toHaveLength(target);
        expect(retained.expiresAt).toBeGreaterThanOrEqual(Date.now() + 47 * 60 * 60 * 1000);
        expect((await adminDb.ref(localPath).get()).exists()).toBe(false);
        expect((await adminDb.ref(indexPath).get()).val()?.finished).toBe(false);
        const queue = (await adminDb.ref("expiryQueue").get()).val() || {};
        expect(Object.values(queue).some((entry) => entry?.category === "savedPlayGames" && entry.identity === finishedGameId
          && entry.expiresAt === retained.expiresAt), `expiry queue includes retained ${target}-ply LEFT game`).toBe(true);
      }
      expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val()).toBe(nextGameId);
      expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${nextGameId}/meta/status`).get()).val()).toBe("active");
      console.log(`Browser LEFT ${target} plies: ${target < 30 ? "saved record + local record + Admin index removed and fenced" : "v2 compact record + 48h queue retained; local resumable record removed"}`);
    }
  } finally {
    await context.close().catch(() => {});
    await clearStudentRtdbState();
  }
});

test("Phase 5 Admin receives live student training candidates and removals before submission", async ({ browser }) => {
  test.setTimeout(180_000);
  await clearStudentRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();
  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(studentPage, "e2e4");
    await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val(), Boolean, 15_000);
    await studentPage.getByTestId("play-new-game").click();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const detection = studentPage.getByTestId("board-opportunity-detection-toggle");
    await detection.uncheck();
    await expect(detection).not.toBeChecked();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    // WatchSelector commits the lease asynchronously. Wait for the server-side
    // authorization state before starting the Student session whose projection
    // this test measures; a rendered selection alone is not the publication gate.
    const watchPath = `authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}/watch`;
    const activeWatch = await waitForValue(async () => (await adminDb.ref(watchPath).get()).val(),
      (watch) => watch?.enabled === true && Number(watch.leaseUntil) > Date.now()
        && Number.isFinite(Number(watch.watchGeneration)), 15_000);
    expect(activeWatch.enabled).toBe(true);
    await studentPage.getByTestId("training-toggle").click();
    if (!(await studentPage.getByTestId("training-panel").isVisible().catch(() => false))) {
      await studentPage.getByTestId("training-open-panel").click();
    }
    const panel = studentPage.getByTestId("training-panel");
    await expect(panel).toBeVisible();
    // Emulator accounts can retain a server-side lease from a prior run even
    // when each test gets a fresh browser context. Claim it through the same
    // user-facing control before expecting a search turn.
    const takeOver = panel.getByRole("button", { name: "Take Over" });
    const moveSubmission = panel.getByText("Move Submission", { exact: true });
    const trainingReadyState = await Promise.race([
      takeOver.waitFor({ state: "visible", timeout: 15_000 }).then(() => "take-over").catch(() => null),
      moveSubmission.waitFor({ state: "visible", timeout: 15_000 }).then(() => "ready").catch(() => null)
    ]);
    if (trainingReadyState === "take-over") {
      await takeOver.click();
      await expect(moveSubmission).toBeVisible({ timeout: 15_000 });
    } else if (trainingReadyState !== "ready") {
      throw new Error("Training reached neither an owned submission phase nor the visible Take Over control.");
    }
    const localGameId = await studentPage.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
    expect(localGameId).toMatch(/^ltg_[A-Za-z0-9_]+$/);
    const localGamePath = `users/${STUDENT_UID}/playTraining/localGames/${localGameId}`;
    const hasValidOwner = (record) => !!record?.sync?.gameOwnerSessionId && !!record?.sync?.trainingOwnerSessionId
      && Object.keys(record.activeSessions || {}).length === 1;
    let ownerRecord = null;
    const ownershipDeadline = Date.now() + 15_000;
    while (Date.now() < ownershipDeadline && !ownerRecord) {
      const current = (await adminDb.ref(localGamePath).get()).val();
      if (hasValidOwner(current)) {
        ownerRecord = current;
        break;
      }
      if (await takeOver.isVisible().catch(() => false)) {
        await takeOver.click();
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    ownerRecord ||= await waitForValue(async () => (await adminDb.ref(localGamePath).get()).val(), hasValidOwner, 15_000);
    expect(ownerRecord.activeSessions[ownerRecord.sync.gameOwnerSessionId]?.trainingOwnerSessionId).toBe(ownerRecord.sync.trainingOwnerSessionId);

    const trainingMovesToggle = teacherPage.locator('button[aria-label="Expand student opportunity moves"], button[aria-label="Collapse student opportunity moves"]');
    await expect(trainingMovesToggle).toBeVisible({ timeout: 20_000 });
    if (await trainingMovesToggle.getAttribute("aria-label") === "Expand student opportunity moves") await trainingMovesToggle.click();
    const metrics = { student: [], mirror: [], index: [], projection: [], adminRender: [] };
    const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];
    const generation = await waitForValue(async () => (await adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}/teacherView/activeGeneration`).get()).val(), Number.isFinite, 15_000);
    const mirrorPath = `liveBoards/${STUDENT_UID}/playTraining/session`;
    const indexPath = `adminWatchIndex/students/${STUDENT_UID}/playTraining/session`;
    const projectionPath = `authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}/teacherView/generations/${generation}/data/playTraining/session`;
    for (let operation = 0; operation < 30; operation += 1) {
      const start = Date.now();
      await clickChessMove(studentPage, "e2e4");
      await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });
      const studentRenderedAt = Date.now();
      const mirroredSession = await waitForValue(async () => (await adminDb.ref(mirrorPath).get()).val(),
        (session) => Array.isArray(session?.submissions) && session.submissions.length === 1 && session.submissions[0].san === "e4" && Number(session.updatedAt) >= start, 15_000);
      const mirrorAt = Date.now();
      expect(mirroredSession.submissions[0].san).toBe("e4");
      const indexedSession = await waitForValue(async () => (await adminDb.ref(indexPath).get()).val(),
        (session) => Array.isArray(session?.submissions) && session.submissions.length === 1 && session.submissions[0].san === "e4" && Number(session.updatedAt) >= Number(mirroredSession.updatedAt), 15_000);
      const indexedAt = Date.now();
      expect(indexedSession.enabled).toBe(true);
      expect(indexedSession.turnKey).toBeTruthy();
      expect(indexedSession.studentOpportunityDetectionEnabled).toBe(false);
      const published = await waitForValue(async () => (await adminDb.ref(projectionPath).get()).val(),
        (session) => Array.isArray(session?.submissions) && session.submissions.length === 1 && session.submissions[0].san === "e4" && Number(session.updatedAt) >= Number(indexedSession.updatedAt), 15_000);
      const projectedAt = Date.now();
      expect(published.submissions[0].san).toBe("e4");
      await expect(teacherPage.locator(".admin-training-san").filter({ hasText: "e4" })).toBeVisible({ timeout: 20_000 });
      const renderedAt = Date.now();
      metrics.student.push(studentRenderedAt - start);
      metrics.mirror.push(mirrorAt - studentRenderedAt);
      metrics.index.push(indexedAt - mirrorAt);
      metrics.projection.push(projectedAt - indexedAt);
      metrics.adminRender.push(renderedAt - projectedAt);

      await panel.getByRole("button", { name: "Remove move e4" }).click();
      await expect(panel.getByText("Added moves (0)")).toBeVisible();
      await expect(teacherPage.locator(".admin-training-san").filter({ hasText: "e4" })).toHaveCount(0, { timeout: 20_000 });
      await waitForValue(async () => (await adminDb.ref(mirrorPath).get()).val(),
        (session) => !Array.isArray(session?.submissions) || session.submissions.length === 0, 15_000);
    }
    const summarize = (values) => ({ median: percentile(values, 0.5), p95: percentile(values, 0.95), max: Math.max(...values) });
    console.log(`Phase 5 Student→Admin latency ms, 30 add operations: ${JSON.stringify(Object.fromEntries(Object.entries(metrics).map(([key, values]) => [key, summarize(values)])))}`);
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await detection.check();
    await expect(detection).toBeChecked();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const enabledSession = await waitForValue(async () => (await adminDb.ref(`adminWatchIndex/students/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => session?.studentOpportunityDetectionEnabled === true, 15_000);
    expect(enabledSession.studentOpportunityDetectionEnabled).toBe(true);
    for (const values of Object.values(metrics)) expect(values).toHaveLength(30);

    const ownerBeforeTakeover = ownerRecord.sync.gameOwnerSessionId;
    let releaseHeldSave;
    let heldSaveStarted;
    const heldStarted = new Promise((resolve) => { heldSaveStarted = resolve; });
    const heldRelease = new Promise((resolve) => { releaseHeldSave = resolve; });
    let holdOneSave = true;
    await studentPage.route("**/*saveLocalGameSnapshotCallable*", async (route) => {
      if (!holdOneSave) return route.continue();
      holdOneSave = false;
      heldSaveStarted();
      await heldRelease;
      await route.continue();
    });
    await studentPage.getByTestId("training-toggle").click();
    await heldStarted;
    const secondStudentPage = await studentCtx.newPage();
    await secondStudentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(secondStudentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await secondStudentPage.getByTestId("training-toggle").click();
    if (!(await secondStudentPage.getByTestId("training-panel").isVisible().catch(() => false))) {
      await secondStudentPage.getByTestId("training-open-panel").click();
    }
    const secondPanel = secondStudentPage.getByTestId("training-panel");
    const takeoverButton = secondPanel.getByRole("button", { name: "Take Over" });
    await expect(takeoverButton).toBeVisible({ timeout: 20_000 });
    const takeoverAt = Date.now();
    await takeoverButton.click();
    const takenOverRecord = await waitForValue(async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${localGameId}`).get()).val(),
      (record) => !!record?.sync?.gameOwnerSessionId && record.sync.gameOwnerSessionId !== ownerBeforeTakeover, 20_000);
    expect(takenOverRecord.sync.trainingOwnerSessionId).toBeTruthy();
    expect(takenOverRecord.activeSessions).toEqual({
      [takenOverRecord.sync.gameOwnerSessionId]: expect.objectContaining({
        gameOwnerSessionId: takenOverRecord.sync.gameOwnerSessionId,
        trainingOwnerSessionId: takenOverRecord.sync.trainingOwnerSessionId
      })
    });
    console.log(`Phase 5 stale ownership takeover click-to-server-owner: ${Date.now() - takeoverAt}ms`);

    // First let a second real snapshot from the previous owner reach the
    // callable so its UI offers Take Over while the first request remains
    // paused in the browser. Reclaim ownership, then return the paused request
    // after the claim: its stale response must not revoke the new owner state.
    await studentPage.getByTestId("training-toggle").click();
    const studentPanel = studentPage.getByTestId("training-panel");
    const reclaimButton = studentPanel.getByRole("button", { name: "Take Over" });
    await expect(reclaimButton).toBeVisible({ timeout: 20_000 });
    await reclaimButton.click();
    const returnedOwner = await waitForValue(async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${localGameId}`).get()).val(),
      (record) => !!record?.sync?.gameOwnerSessionId && record.sync.gameOwnerSessionId !== takenOverRecord.sync.gameOwnerSessionId, 20_000);
    await expect(studentPanel.getByText("This device now owns the training game.", { exact: true })).toBeVisible({ timeout: 15_000 });
    releaseHeldSave();
    await expect(studentPanel.getByText("This device now owns the training game.", { exact: true })).toBeVisible({ timeout: 15_000 });
    const finalOwner = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${localGameId}`).get()).val();
    expect(finalOwner.sync.gameOwnerSessionId).toBe(returnedOwner.sync.gameOwnerSessionId);
    expect(finalOwner.sync.trainingOwnerSessionId).toBeTruthy();
    expect(finalOwner.sync.gameOwnerSessionId).toBeTruthy();
    console.log("Take Over race: the late old-session snapshot rejection did not clear the reclaimed owner UI or RTDB lease.");
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearStudentRtdbState();
  }
});

test("Training Take Over rejects retired history and requires a fresh identity", async ({ browser }) => {
  test.setTimeout(150_000);
  await clearStudentRtdbState();
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await loginViaEmulator(page, STUDENT_EMAIL, STUDENT_PASSWORD);
    await page.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    const moves = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6", "e1g1", "f8e7", "f1e1", "b7b5"];
    const expectedChess = new Chess();
    const moveHistory = moves.map((move) => {
      const played = expectedChess.move({ from: move.slice(0, 2), to: move.slice(2, 4) });
      expect(played).toBeTruthy();
      return { san: played.san, fen: played.after, before: played.before, from: played.from, to: played.to, promotion: played.promotion || null };
    });
    const oldGameId = `ltg_retired_e2e_${Date.now().toString(36)}`;
    const fixtureGameSessionId = "gs_retired_fixture_01";
    const fixtureTrainingSessionId = "ts_retired_fixture_01";
    const priorCurrentGameId = `ltg_prior_${Date.now().toString(36)}`;
    const priorCurrentGameSessionId = "gs_prior_owner_001";
    const priorCurrentTrainingSessionId = "tos_prior_owner_001";
    const priorCurrentGeneration = `lg_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
    const priorCurrentAt = Date.now();
    await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${priorCurrentGameId}`).set({
      uid: STUDENT_UID,
      meta: { kind: "local", gameId: priorCurrentGameId, status: "active", startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        createdAt: priorCurrentAt, updatedAt: priorCurrentAt, lastActivityAt: priorCurrentAt, retentionSchemaVersion: 1,
        retentionGeneration: priorCurrentGeneration },
      gameState: { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moveHistory: [], gameEnded: false },
      training: {},
      sync: { gameOwnerSessionId: priorCurrentGameSessionId, trainingOwnerSessionId: priorCurrentTrainingSessionId },
      activeSessions: { [priorCurrentGameSessionId]: { schemaVersion: 1, gameOwnerSessionId: priorCurrentGameSessionId,
        trainingOwnerSessionId: priorCurrentTrainingSessionId, startedAt: priorCurrentAt, lastActiveAt: priorCurrentAt } }
    });
    await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).set({ currentLocalGameId: priorCurrentGameId,
      currentLocalGameGeneration: priorCurrentGeneration, updatedAt: priorCurrentAt });
    const fixture = await page.evaluate(async ({ uid, gameId, gameSessionId, trainingSessionId, gameState, trainingState,
      priorGameId, priorGameSessionId, priorTrainingSessionId, priorGeneration }) => {
      const service = await import("/src/services/playTrainingService.js");
      await service.claimLocalTrainingGameSession({ gameId, gameSessionId,
        trainingSessionId, intent: "new-game", expectedPreviousGameId: priorGameId,
        previousGameSessionId: priorGameSessionId, previousTrainingSessionId: priorTrainingSessionId,
        expectedPreviousGeneration: priorGeneration });
      return service.saveLocalTrainingGameSnapshot({ uid, gameId, gameSessionId, trainingSessionId,
        mode: "local", startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        gameState, trainingState });
    }, { uid: STUDENT_UID, gameId: oldGameId, gameSessionId: fixtureGameSessionId, trainingSessionId: fixtureTrainingSessionId,
      priorGameId: priorCurrentGameId, priorGameSessionId: priorCurrentGameSessionId,
      priorTrainingSessionId: priorCurrentTrainingSessionId, priorGeneration: priorCurrentGeneration,
      gameState: { fen: expectedChess.fen(), moveHistory, orientation: "white", aiMode: "none", gameEnded: false },
      trainingState: { enabled: true, level: 3, config: { enabled: true, level: 3 }, phase: "idle" } });
    expect(fixture.ok).toBe(true);
    const fixtureGeneration = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${oldGameId}/meta/retentionGeneration`).get()).val();
    await page.evaluate(({ uid, gameId, fen, moveHistory }) => {
      localStorage.setItem(`iq4u_play_saved_game_id_${uid}`, gameId);
      localStorage.setItem(`iq4u_play_saved_game_ply_${uid}`, "12");
      localStorage.setItem(`iq4u_play_saved_game_started_${uid}`, String(Date.now()));
      localStorage.setItem(`iq4u_training_enabled_v1_${uid}`, "true");
      localStorage.setItem(`iq4u_play_fen_${uid}`, JSON.stringify({ fen, startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moveHistory, updatedAt: Date.now() }));
      localStorage.setItem(`iq4u_play_session_${uid}`, JSON.stringify({ roomId: null, localFen: fen,
        localStartingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", localMoveHistory: moveHistory,
        trainingLocalGameId: gameId, trainingEnabled: true }));
    }, { uid: STUDENT_UID, gameId: oldGameId, fen: expectedChess.fen(), moveHistory });
    const finalized = await page.evaluate(async ({ uid, gameId, gameSessionId, trainingSessionId, expectedGeneration }) => {
      const service = await import("/src/services/playTrainingService.js");
      return service.finalizePreviousPlayGameCall({ gameId, reason: "new-game-started",
        expectedCurrentGameId: gameId, gameSessionId, trainingSessionId, expectedGeneration });
    }, { uid: STUDENT_UID, gameId: oldGameId, gameSessionId: fixtureGameSessionId,
      trainingSessionId: fixtureTrainingSessionId, expectedGeneration: fixtureGeneration });
    expect(finalized.action).toBe("deleted-short-left-game");
    expect((await adminDb.ref(`retentionFences/localGames/${STUDENT_UID}/${oldGameId}`).get()).exists()).toBe(true);
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${oldGameId}`).get()).exists()).toBe(false);
    const retiredCallableBodies = [];
    page.on("response", (response) => {
      if (!response.url().includes("claimLocalGameSessionCallable") || response.status() !== 400) return;
      retiredCallableBodies.push(response.text().catch(() => ""));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    if (!(await page.getByTestId("training-panel").isVisible().catch(() => false))) {
      await page.getByTestId("training-open-panel").click();
    }
    await page.getByTestId("training-toggle").click();
    await expect(page.getByTestId("training-toggle")).toContainText("OFF");
    await page.getByTestId("training-toggle").click();
    await expect(page.getByTestId("training-toggle")).toContainText("ON");
    const panel = page.getByTestId("training-panel");
    const takeOver = panel.getByRole("button", { name: "Take Over" });
    await expect(takeOver).toBeVisible({ timeout: 20_000 });
    await takeOver.click();
    await expect(panel.getByText("This game was finalized or deleted. Start a new game, or take over again to revalidate.", { exact: true })).toBeVisible({ timeout: 20_000 });
    const errorBodies = await Promise.all(retiredCallableBodies);
    expect(errorBodies.some((body) => /retired.*review-only|review-only.*retired|has been retired/i.test(body))).toBe(true);
    const newGameId = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
    expect(newGameId).toBe(oldGameId);
    const sessionIdentity = await page.evaluate((uid) => JSON.parse(localStorage.getItem(`iq4u_play_session_${uid}`) || "{}").trainingLocalGameId, STUDENT_UID);
    // A rejected Take Over must not write the retired id into the session (the retired marker
    // is the blocker) and must not mint a fresh active identity. The saved game id stays pinned
    // above; a null/absent session identity is the approved fix's behavior for a deleted game.
    expect(sessionIdentity === null || sessionIdentity === oldGameId).toBe(true);
    expect(await page.evaluate((uid) => localStorage.getItem(`iq4u_play_retired_game_id_${uid}`), STUDENT_UID)).toBe(oldGameId);
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${oldGameId}`).get()).exists()).toBe(false);
    expect((await adminDb.ref(`retentionFences/localGames/${STUDENT_UID}/${oldGameId}`).get()).exists()).toBe(true);
    const activeGameId = `ltg_active_e2e_${Date.now().toString(36)}`;
    const activeGameSessionId = "gs_active_e2e_001";
    const activeTrainingSessionId = "tos_active_e2e_001";
    await page.evaluate(async ({ uid, gameId, previousGameId, gameSessionId, trainingSessionId, gameState }) => {
      const service = await import("/src/services/playTrainingService.js");
      await service.claimLocalTrainingGameSession({ gameId, gameSessionId, trainingSessionId,
        intent: "new-game", expectedPreviousGameId: previousGameId });
      return service.saveLocalTrainingGameSnapshot({ uid, gameId, gameSessionId, trainingSessionId,
        mode: "local", startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        gameState, trainingState: { enabled: true, level: 3, config: { enabled: true, level: 3 }, phase: "idle" } });
    }, { uid: STUDENT_UID, gameId: activeGameId, previousGameId: oldGameId,
      gameSessionId: activeGameSessionId, trainingSessionId: activeTrainingSessionId,
      gameState: { fen: expectedChess.fen(), moveHistory, orientation: "white", aiMode: "none", gameEnded: false } });
    const activePath = `users/${STUDENT_UID}/playTraining/localGames/${activeGameId}`;
    const activeBeforeStaleClaim = (await adminDb.ref(activePath).get()).val();
    const indexBeforeStaleClaim = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val();
    expect(activeBeforeStaleClaim.gameState.moveHistory).toHaveLength(12);
    const staleClaimResult = await page.evaluate(async ({ gameId }) => {
      const service = await import("/src/services/playTrainingService.js");
      try {
        await service.claimLocalTrainingGameSession({ gameId, gameSessionId: "gs_stale_browser_001",
          trainingSessionId: "tos_stale_browser_001", intent: "takeover", takeover: true });
        return { rejected: false };
      } catch (error) { return { rejected: true, code: error?.code, message: error?.message }; }
    }, { gameId: oldGameId });
    expect(staleClaimResult.rejected).toBe(true);
    expect(staleClaimResult.code).toContain("failed-precondition");
    expect((await adminDb.ref(activePath).get()).val()).toEqual(activeBeforeStaleClaim,
      "a stale authenticated claim cannot alter current position, notation, scores, ownership or activity time");
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val()).toEqual(indexBeforeStaleClaim,
      "the current-game pointer does not rewind to the retired ID");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    if (!(await page.getByTestId("training-panel").isVisible().catch(() => false))) {
      await page.getByTestId("training-open-panel").click();
    }
    await expect.poll(() => page.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID),
      { timeout: 20_000 }).toBe(activeGameId);
    const refreshedPanel = page.getByTestId("training-panel");
    const refreshedTakeover = refreshedPanel.getByRole("button", { name: "Take Over" });
    await expect(refreshedTakeover).toBeVisible({ timeout: 20_000 });
    await refreshedTakeover.click();
    await expect(page.getByText("This device now owns the training game.", { exact: true })).toBeVisible({ timeout: 20_000 });
    const activeAfterTakeover = (await adminDb.ref(activePath).get()).val();
    expect(activeAfterTakeover.gameState.moveHistory).toEqual(activeBeforeStaleClaim.gameState.moveHistory);
    expect(activeAfterTakeover.gameState.fen).toBe(activeBeforeStaleClaim.gameState.fen);
    expect(activeAfterTakeover.training.completedTurns).toEqual(activeBeforeStaleClaim.training.completedTurns);
    await waitForValue(async () => (await adminDb.ref(`${activePath}/activeSessions/${activeAfterTakeover.sync.gameOwnerSessionId}`).get()).val(),
      (marker) => marker?.gameOwnerSessionId === activeAfterTakeover.sync.gameOwnerSessionId, 15_000);
    await expect(page.getByTestId("training-panel")).toBeVisible();
    await expect(page.getByTestId("training-toggle")).toContainText("ON");
    const indexAfterLegitimateTakeover = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val();
    expect(indexAfterLegitimateTakeover.currentLocalGameId).toBe(indexBeforeStaleClaim.currentLocalGameId);
    expect(indexAfterLegitimateTakeover.currentLocalGameGeneration).toBe(indexBeforeStaleClaim.currentLocalGameGeneration);
    console.log(`Authenticated retired-game Take Over was rejected without changing the active ${activeGameId} record; refresh restored the indexed live game and same-game Take Over preserved all 12 plies.`);
  } finally {
    await context.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 Student Decision reflects the played exact-best move and score", async ({ browser }) => {
  test.setTimeout(120_000);
  await clearStudentRtdbState();
  const studentContext = await browser.newContext();
  const teacherContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  const teacherPage = await teacherContext.newPage();
  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(studentPage, "e2e4");
    await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val(), Boolean, 15_000);
    await studentPage.getByTestId("play-new-game").click();
    const gameId = await studentPage.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
    expect(gameId).toMatch(/^ltg_[A-Za-z0-9_]+$/);
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const detection = studentPage.getByTestId("board-opportunity-detection-toggle");
    await detection.uncheck();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    await studentPage.getByTestId("training-toggle").click();
    if (!(await studentPage.getByTestId("training-panel").isVisible().catch(() => false))) {
      await studentPage.getByTestId("training-open-panel").click();
    }
    const panel = studentPage.getByTestId("training-panel");
    const takeOver = panel.getByRole("button", { name: "Take Over" });
    const moveSubmission = panel.getByText("Move Submission", { exact: true });
    const trainingReadyState = await Promise.race([
      takeOver.waitFor({ state: "visible", timeout: 15_000 }).then(() => "take-over").catch(() => null),
      moveSubmission.waitFor({ state: "visible", timeout: 15_000 }).then(() => "ready").catch(() => null)
    ]);
    if (trainingReadyState === "take-over") {
      await takeOver.click();
      await expect(moveSubmission).toBeVisible({ timeout: 20_000 });
    } else {
      expect(trainingReadyState, "Training should be owned or expose its Take Over action").toBe("ready");
    }

    await clickChessMove(studentPage, "e2e4");
    await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });
    await panel.getByTestId("training-finish-analysis").click();
    await panel.getByTestId("training-start-dm").click();
    const chooseMove = panel.getByRole("button", { name: "Choose" }).first();
    await expect(chooseMove).toBeEnabled({ timeout: 20_000 });
    await chooseMove.click();

    const scoredSession = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => session?.decisionMove?.san === "e4" && session?.scores?.winningAccuracyIsBest === true
        && Number.isFinite(session?.scores?.decisionMakingAccuracy), 60_000);
    expect(scoredSession.decisionMove.san).toBe("e4");
    expect(scoredSession.scores.winningAccuracyIsBest).toBe(true);
    expect(scoredSession.scores.decisionMakingAccuracy).toBe(100);
    expect(scoredSession.scores.studentMoveSan).toBe("e4");
    const saved = await waitForValue(async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gameId}`).get()).val(),
      (record) => typeof record?.gameState?.fen === "string" && record.gameState.fen.split(/\s+/)[1] === "b", 20_000);
    expect(saved.gameState.fen.split(/\s+/)[1]).toBe("b");
    expect(scoredSession.decisionTurnKey).toMatch(/:ply:0:/);
    const scoreByPly = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => Number.isFinite(session?.scoresByPly?.["0"]?.winningAccuracyCpl)
        && session.scoresByPly["0"].studentColor === "white", 20_000);
    expect(scoreByPly.scoresByPly["0"].winningAccuracyCpl).toBe(0);
    console.log(`Phase 5 exact-best Student Decision: ${scoredSession.decisionMove.san}, accuracy ${scoredSession.scores.decisionMakingAccuracy}%, turn ${scoredSession.decisionTurnKey}, score ply 0`);

    const lockBtn = teacherPage.getByTestId("board-controls-lock-toggle");
    await lockBtn.click();
    await expect(lockBtn).toContainText("🔒", { timeout: 10_000 });
    await expect(studentPage.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 10_000 });

    const watchedBoardBefore = (await adminDb.ref(`liveBoards/${STUDENT_UID}`).get()).val();
    const completedDecisionBefore = watchedBoardBefore.playTraining.session;
    const retiredGameId = `ltg_cleanup_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const completedAt = Date.now() - 72 * 60 * 60 * 1000;
    const initialFen = new Chess().fen();
    const expiredReview = { uid: STUDENT_UID, gameId: retiredGameId, status: "finished", finished: true,
      startingFen: initialFen, fen: initialFen, moveHistory: [], scoresByPly: { "0": {
        winningAccuracyCpl: 0, studentColor: "white", completedAt } }, trainingColor: "white",
      startedAt: completedAt - 60_000, updatedAt: completedAt, completedAt,
      retentionLifecycleAt: completedAt, expiresAt: completedAt + 48 * 60 * 60 * 1000,
      retentionSchemaVersion: 2, retentionBytes: 0, retentionHash: "" };
    expiredReview.retentionHash = computeRecordHash(expiredReview);
    expiredReview.retentionBytes = retentionRecordByteLength(expiredReview);
    const previousDeleteFlag = process.env.RTDB_RETENTION_DELETE_ENABLED;
    const staleReviewPath = `liveBoards/${STUDENT_UID}/savedPlayGames/${retiredGameId}`;
    let cleanupQueueKey;
    try {
      process.env.RTDB_RETENTION_DELETE_ENABLED = "true";
      const retention = await import(`../functions/src/rtdbRetention.js?protected-sync-cleanup=${Date.now()}`);
      const queueEntry = retention.expiryQueueEntryFor("savedPlayGames", retiredGameId, STUDENT_UID, expiredReview,
        { now: Date.now() });
      expect(queueEntry).not.toBeNull();
      cleanupQueueKey = queueEntry.key;
      await adminDb.ref(staleReviewPath).set(expiredReview);
      await adminDb.ref(`expiryQueue/${queueEntry.key}`).set(queueEntry.value);
      await adminDb.ref("retentionConfig/emergencyDisableDeletion").set(false);

      const cleanup = await retention.runScheduledRetention({
        event: { scheduleTime: "2026-12-24T02:30:00.000Z" }, database: adminDb, now: Date.now()
      });
      expect(cleanup.mode).toBe("delete-enabled");
      expect(cleanup.cleanup.categories.savedPlayGames).toBe(1);
      expect((await adminDb.ref(staleReviewPath).get()).exists()).toBe(false);
      expect((await adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}/${retiredGameId}`).get()).val()?.status)
        .toBe("deleted");

      const watchedBoardAfter = (await adminDb.ref(`liveBoards/${STUDENT_UID}`).get()).val();
      expect(watchedBoardAfter.fen).toBe(watchedBoardBefore.fen);
      expect(watchedBoardAfter.moveHistory).toEqual(watchedBoardBefore.moveHistory);
      expect(watchedBoardAfter.playTraining.session.decisionMove).toEqual(completedDecisionBefore.decisionMove);
      expect(watchedBoardAfter.playTraining.session.scoresByPly).toEqual(completedDecisionBefore.scoresByPly);
      expect((await adminDb.ref(`boardControlsLocks/${STUDENT_UID}/enabled`).get()).val()).toBe(true);
      expect(await teacherPage.getByTestId("board-controls-lock-toggle").innerText()).toContain("🔒");
      expect(await studentPage.getByTestId("training-panel").isVisible()).toBe(true);
      console.log("Cleanup concurrency regression: deleted one expired review while Student/Admin Training, exact-best score, notation history and Board Lock remained live and unchanged.");
    } finally {
      if (previousDeleteFlag === undefined) delete process.env.RTDB_RETENTION_DELETE_ENABLED;
      else process.env.RTDB_RETENTION_DELETE_ENABLED = previousDeleteFlag;
      await adminDb.ref(staleReviewPath).remove();
      if (cleanupQueueKey) await adminDb.ref(`expiryQueue/${cleanupQueueKey}`).remove();
      await adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}/${retiredGameId}`).remove();
      await adminDb.ref("retentionConfig/emergencyDisableDeletion").remove();
      if (await lockBtn.isVisible().catch(() => false)) await lockBtn.click().catch(() => {});
    }
  } finally {
    await studentContext.close();
    await teacherContext.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 Black Student Decision keeps Stockfish scores in Black perspective", async ({ browser }) => {
  test.setTimeout(120_000);
  await clearStudentRtdbState();
  const studentContext = await browser.newContext();
  const teacherContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  const teacherPage = await teacherContext.newPage();
  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(studentPage, "e2e4");
    await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/fen`).get()).val(),
      (fen) => typeof fen === "string" && fen.split(/\s+/)[1] === "b", 15_000);
    const gameId = await studentPage.evaluate((uid) => localStorage.getItem(`iq4u_play_saved_game_id_${uid}`), STUDENT_UID);
    expect(gameId).toMatch(/^ltg_[A-Za-z0-9_]+$/);

    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const detection = studentPage.getByTestId("board-opportunity-detection-toggle");
    await detection.uncheck();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    const trainingToggle = studentPage.getByTestId("training-toggle");
    if (await trainingToggle.getAttribute("aria-checked") !== "true") await trainingToggle.click();
    const panel = studentPage.getByTestId("training-panel");
    if (!(await panel.isVisible().catch(() => false))) await studentPage.getByTestId("training-open-panel").click();
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await panel.getByRole("button", { name: "Training settings" }).click();
    await panel.getByTestId("training-side").selectOption("black");
    await panel.getByRole("button", { name: "Training settings" }).click();
    const takeOver = panel.getByRole("button", { name: "Take Over" });
    const moveSubmission = panel.getByText("Move Submission", { exact: true });
    const readiness = await Promise.race([
      takeOver.waitFor({ state: "visible", timeout: 15_000 }).then(() => "take-over").catch(() => null),
      moveSubmission.waitFor({ state: "visible", timeout: 15_000 }).then(() => "ready").catch(() => null)
    ]);
    if (readiness === "take-over") {
      await takeOver.click();
      await expect(moveSubmission).toBeVisible({ timeout: 20_000 });
    } else {
      expect(readiness).toBe("ready");
    }

    await clickChessMove(studentPage, "e7e5");
    await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });
    await panel.getByTestId("training-finish-analysis").click();
    await panel.getByTestId("training-start-dm").click();
    const chooseMove = panel.getByRole("button", { name: "Choose" }).first();
    await expect(chooseMove).toBeEnabled({ timeout: 20_000 });
    await chooseMove.click();
    const blackSession = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => session?.decisionMove?.san === "e5" && session?.scores?.studentMoveSan === "e5"
        && Number.isFinite(session?.scores?.winningAccuracyCpl), 60_000);
    expect(blackSession.decisionMove.san).toBe("e5");
    expect(blackSession.scores.bestEvaluationPerspective).toBe("black");
    expect(blackSession.scores.playedEvaluationPerspective).toBe("black");
    const blackPlyScore = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => Number.isFinite(session?.scoresByPly?.["1"]?.winningAccuracyCpl)
        && session.scoresByPly["1"].studentColor === "black", 20_000);
    expect(blackPlyScore.scoresByPly["1"].studentColor).toBe("black");
    console.log(`Phase 5 Black-perspective score: move ${blackSession.decisionMove.san}, score ply 1, raw CPL ${blackSession.scores.winningAccuracyCpl}`);
  } finally {
    await studentContext.close();
    await teacherContext.close();
    await clearStudentRtdbState();
  }
});

test("Phase 5 Be3 to h3 cross-turn scoring stays attached to each White ply", async ({ browser }) => {
  test.setTimeout(120_000);
  await clearStudentRtdbState();
  const studentContext = await browser.newContext();
  const teacherContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  const teacherPage = await teacherContext.newPage();
  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(studentPage, "d2d3");
    await clickChessMove(studentPage, "a7a6");
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    const detection = studentPage.getByTestId("board-opportunity-detection-toggle");
    await detection.uncheck();
    await studentPage.getByRole("button", { name: "Settings", exact: true }).click();
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);
    const trainingToggle = studentPage.getByTestId("training-toggle");
    if (await trainingToggle.getAttribute("aria-checked") !== "true") await trainingToggle.click();
    const panel = studentPage.getByTestId("training-panel");
    if (!(await panel.isVisible().catch(() => false))) await studentPage.getByTestId("training-open-panel").click();
    await expect(panel).toBeVisible({ timeout: 20_000 });
    const takeOver = panel.getByRole("button", { name: "Take Over" });
    const moveSubmission = panel.getByText("Move Submission", { exact: true });
    const readiness = await Promise.race([
      takeOver.waitFor({ state: "visible", timeout: 15_000 }).then(() => "take-over").catch(() => null),
      moveSubmission.waitFor({ state: "visible", timeout: 15_000 }).then(() => "ready").catch(() => null)
    ]);
    if (readiness === "take-over") {
      await takeOver.click();
      await expect(moveSubmission).toBeVisible({ timeout: 20_000 });
    } else {
      expect(readiness).toBe("ready");
    }

    const playDecision = async (uci, san, ply) => {
      await clickChessMove(studentPage, uci);
      await expect(panel.getByText("Added moves (1)")).toBeVisible({ timeout: 10_000 });
      await panel.getByTestId("training-finish-analysis").click();
      await panel.getByTestId("training-start-dm").click();
      const choose = panel.getByRole("button", { name: "Choose" }).first();
      await expect(choose).toBeEnabled({ timeout: 20_000 });
      await choose.click();
      return waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
        (session) => session?.decisionMove?.san === san && session?.decisionTurnKey?.includes(`:ply:${ply}:`)
          && Number.isFinite(session?.scoresByPly?.[String(ply)]?.winningAccuracyCpl), 60_000);
    };

    const be3 = await playDecision("c1e3", "Be3", 2);
    expect(be3.decisionTurnKey).toMatch(/:ply:2:/);
    const be3Score = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => Number.isFinite(session?.scoresByPly?.["2"]?.winningAccuracyCpl)
        && session.scoresByPly["2"].studentColor === "white", 20_000);
    await clickChessMove(studentPage, "a6a5");
    await expect(panel.getByText("Move Submission", { exact: true })).toBeVisible({ timeout: 20_000 });
    const h3 = await playDecision("h2h3", "h3", 4);
    expect(h3.decisionTurnKey).toMatch(/:ply:4:/);
    const h3Score = await waitForValue(async () => (await adminDb.ref(`liveBoards/${STUDENT_UID}/playTraining/session`).get()).val(),
      (session) => Number.isFinite(session?.scoresByPly?.["4"]?.winningAccuracyCpl)
        && session.scoresByPly["4"].studentColor === "white", 20_000);
    expect(h3Score.scoresByPly["2"].turnKey).toBe(be3Score.scoresByPly["2"].turnKey);
    expect(h3Score.scoresByPly["4"].turnKey).toBe(h3.decisionTurnKey);
    expect(h3.decisionMove.san).toBe("h3");
    console.log(`Phase 5 cross-turn scoring: Be3 ply 2 ${be3Score.scoresByPly["2"].winningAccuracyCpl} CPL; h3 ply 4 ${h3Score.scoresByPly["4"].winningAccuracyCpl} CPL`);
  } finally {
    await studentContext.close();
    await teacherContext.close();
    await clearStudentRtdbState();
  }
});

test("Admin loads saved-game notation and scores despite delayed/mismatched summary FEN", async ({ browser }) => {
  await clearStudentRtdbState();
  const teacherContext = await browser.newContext();
  const teacherPage = await teacherContext.newPage();
  const now = Date.now();
  const gameId = `ltg_delayed_fen_${now}`;
  const chess = new Chess();
  const startFen = chess.fen();
  chess.move("f3");
  const delayedSummaryFen = chess.fen();
  chess.move("e5");
  chess.move("g4");
  chess.move("Qh4#");
  const finalFen = chess.fen();
  const expiresAt = now + 48 * 60 * 60 * 1000;

  try {
    await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameId}`).set({
      gameId,
      fen: finalFen,
      startingFen: startFen,
      moves: "f3 e5 g4 Qh4#",
      moveCount: 4,
      legalPlies: 4,
      finished: true,
      status: "finished",
      result: "0-1",
      retentionSchemaVersion: 2,
      startedAt: now - 60_000,
      updatedAt: now - 5_000,
      completedAt: now - 5_000,
      expiresAt,
      scoresByPly: {
        "0": { winningAccuracyCpl: 25, qualityTag: "good", studentColor: "white", completedAt: now - 4_000 }
      }
    });
    // Wait for the real Functions index projection, then force an older/mismatched summary FEN.
    await waitForValue(
      async () => (await adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}/${gameId}`).get()).val(),
      (val) => val && val.finished === true && Number(val.reviewExpiresAt) > Date.now(),
      15_000
    ).catch(() => null);
    await adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}/${gameId}`).update({
      gameId,
      fen: delayedSummaryFen,
      moveCount: 4,
      finished: true,
      status: "finished",
      startedAt: now - 60_000,
      updatedAt: now - 5_000,
      reviewExpiresAt: expiresAt,
      label: "Delayed Fen Student"
    });

    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `saved:${STUDENT_UID}:${gameId}`);

    await expect(teacherPage.getByRole("button", { name: "f3" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "e5" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "g4" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "Qh4#" })).toBeVisible({ timeout: 15_000 });

    const expectedPct = Math.round(100 * Math.exp(-25 / 250));
    const firstPlyToken = teacherPage.locator(".move-notation__token").filter({ has: teacherPage.getByRole("button", { name: "f3" }) });
    await expect(firstPlyToken.locator(".move-notation__score")).toContainText(new RegExp(`^${expectedPct}%$`), { timeout: 10_000 });
    await teacherPage.getByRole("button", { name: "f3" }).click();
    await expect(teacherPage.getByRole("button", { name: "f3" })).toHaveClass(/is-selected/);
  } finally {
    await teacherContext.close();
    await clearStudentRtdbState();
  }
});

test("Admin rapid saved-game switching ignores late prior response with no cross-game contamination", async ({ browser }) => {
  await clearStudentRtdbState();
  const teacherContext = await browser.newContext();
  const teacherPage = await teacherContext.newPage();
  const now = Date.now();
  const gameA = `ltg_rapid_a_${now}`;
  const gameB = `ltg_rapid_b_${now}`;
  const expiresAt = now + 48 * 60 * 60 * 1000;

  const chessA = new Chess();
  const startFenA = chessA.fen();
  for (const san of ["f3", "e5", "g4", "Qh4#"]) chessA.move(san);
  const chessB = new Chess();
  const startFenB = chessB.fen();
  for (const san of ["e4", "e5", "Nf3", "Nc6"]) chessB.move(san);

  try {
    await Promise.all([
      adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameA}`).set({
        gameId: gameA, fen: chessA.fen(), startingFen: startFenA, moves: "f3 e5 g4 Qh4#",
        moveCount: 4, legalPlies: 4, finished: true, status: "finished", result: "0-1",
        retentionSchemaVersion: 2, startedAt: now - 120_000, updatedAt: now - 20_000, completedAt: now - 20_000, expiresAt,
        scoresByPly: { "0": { winningAccuracyCpl: 125, qualityTag: "inaccuracy", studentColor: "white", completedAt: now - 19_000 } }
      }),
      adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gameB}`).set({
        gameId: gameB, fen: chessB.fen(), startingFen: startFenB, moves: "e4 e5 Nf3 Nc6",
        moveCount: 4, legalPlies: 4, finished: true, status: "finished", result: "*",
        retentionSchemaVersion: 2, startedAt: now - 60_000, updatedAt: now - 10_000, completedAt: now - 10_000, expiresAt,
        scoresByPly: { "0": { winningAccuracyCpl: 0, qualityTag: "best", studentColor: "white", completedAt: now - 9_000 } }
      })
    ]);
    await waitForValue(
      async () => (await adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}`).get()).val(),
      (val) => Boolean(val?.[gameA] && val?.[gameB]),
      15_000
    ).catch(() => null);
    await Promise.all([
      adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}/${gameA}`).update({
        gameId: gameA, fen: chessA.fen(), moveCount: 4, finished: true, status: "finished",
        startedAt: now - 120_000, updatedAt: now - 20_000, reviewExpiresAt: expiresAt, label: "Rapid Game A"
      }),
      adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}/${gameB}`).update({
        gameId: gameB, fen: chessB.fen(), moveCount: 4, finished: true, status: "finished",
        startedAt: now - 60_000, updatedAt: now - 10_000, reviewExpiresAt: expiresAt, label: "Rapid Game B"
      })
    ]);

    // Test-only artificial delay on getSavedPlayGame for gameA so it resolves after gameB.
    await teacherPage.route("**/src/services/firebase.js*", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (body.includes("export async function getSavedPlayGame")) {
        body = body.replace(
          "export async function getSavedPlayGame",
          "async function __origGetSavedPlayGame"
        ) + `\nexport async function getSavedPlayGame(uid, gameId) {
  const delayMs = window.__e2eSavedGameDelays?.[gameId] || 0;
  const result = await __origGetSavedPlayGame(uid, gameId);
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  return result;
}\n`;
      }
      await route.fulfill({ response, body });
    });

    await teacherPage.addInitScript(({ delayedId }) => {
      window.__e2eSavedGameDelays = { [delayedId]: 1200 };
    }, { delayedId: gameA });

    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await expect(teacherPage.getByTestId("watch-select")).toBeVisible({ timeout: 20_000 });

    // Select gameA (delayed 1200ms), then immediately switch to gameB (no delay).
    await selectWatchOption(teacherPage, `saved:${STUDENT_UID}:${gameA}`);
    await selectWatchOption(teacherPage, `saved:${STUDENT_UID}:${gameB}`);

    await expect(teacherPage.getByRole("button", { name: "e4" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "Nf3" })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByRole("button", { name: "Nc6" })).toBeVisible({ timeout: 15_000 });
    const gameBFirstPly = teacherPage.locator(".move-notation__token").filter({ has: teacherPage.getByRole("button", { name: "e4" }) });
    await expect(gameBFirstPly.locator(".move-notation__score")).toContainText(/^100%$/, { timeout: 10_000 });

    // Wait well past gameA's late response window and verify no cross-game contamination occurred.
    await teacherPage.waitForTimeout(2000);
    await expect(teacherPage.getByRole("button", { name: "e4" })).toBeVisible();
    await expect(teacherPage.getByRole("button", { name: "Nf3" })).toBeVisible();
    await expect(teacherPage.getByRole("button", { name: "Nc6" })).toBeVisible();
    await expect(teacherPage.getByRole("button", { name: "Qh4#" })).toHaveCount(0);
    await expect(teacherPage.getByRole("button", { name: "g4" })).toHaveCount(0);
    await expect(gameBFirstPly.locator(".move-notation__score")).toContainText(/^100%$/);
  } finally {
    await teacherContext.close();
    await clearStudentRtdbState();
  }
});

test("Admin renders live Tactics student puzzleStats without offline Tactics group or cross-student contamination", async ({ browser }) => {
  await clearStudentRtdbState();
  const secondEmail = `tactics-live-${Date.now()}@example.test`;
  const secondUser = await adminApp.auth().createUser({ email: secondEmail, displayName: "Tactics Live B" });
  const secondUid = secondUser.uid;
  const teacherContext = await browser.newContext();
  const teacherPage = await teacherContext.newPage();
  const now = Date.now();
  const expiresAt = now + 48 * 60 * 60 * 1000;
  const startFen = new Chess().fen();

  try {
    await Promise.all([
      adminDb.ref(`authorization/users/${secondUid}`).set({ accountStatus: "active", roles: { student: true }, lessonPermissions: {}, lessonPermissionRevision: 0, revokedAfterAuthTimeSeconds: 0 }),
      adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).set({ assignment: { active: true, createdAt: now }, watch: { enabled: false, leaseUntil: null } }),
      adminDb.ref(`authorization/studentTeacherIndex/${secondUid}/${TEACHER_UID}`).set({ active: true }),
      adminDb.ref(`profiles/${STUDENT_UID}`).set({ displayName: "Tactics Live A" }),
      adminDb.ref(`profiles/${secondUid}`).set({ displayName: "Tactics Live B" }),
      adminDb.ref(`liveBoards/${STUDENT_UID}`).set({
        fen: startFen, page: "tactics", updatedAt: now,
        puzzlesCount: 7, incorrectCount: 3, rating: 1450, balance: 12
      }),
      adminDb.ref(`adminWatchIndex/students/${STUDENT_UID}`).set({
        fen: startFen, page: "tactics", updatedAt: now,
        puzzlesCount: 7, incorrectCount: 3, rating: 1450, balance: 12
      }),
      adminDb.ref(`liveBoards/${secondUid}`).set({
        fen: startFen, page: "tactics", updatedAt: now,
        puzzlesCount: 2, incorrectCount: 8, rating: 1120, balance: 4
      }),
      adminDb.ref(`adminWatchIndex/students/${secondUid}`).set({
        fen: startFen, page: "tactics", updatedAt: now,
        puzzlesCount: 2, incorrectCount: 8, rating: 1120, balance: 4
      }),
      adminDb.ref(`adminWatchIndex/tacticsReviews/${STUDENT_UID}/offline_attempt_a`).set({
        attemptId: "offline_attempt_a", puzzleId: "pzA", rating: 1400, result: "solved", accuracy: 100, completedAt: now, reviewExpiresAt: expiresAt
      }),
      adminDb.ref(`adminWatchIndex/tacticsReviews/${secondUid}/offline_attempt_b`).set({
        attemptId: "offline_attempt_b", puzzleId: "pzB", rating: 1100, result: "solved", accuracy: 50, completedAt: now, reviewExpiresAt: expiresAt
      })
    ]);

    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await teacherPage.getByTestId("watch-select").click();
    await expect(teacherPage.getByText("Offline Tactics Reviews", { exact: false })).toHaveCount(0);
    await expect(teacherPage.locator('[data-watch-value^="tactics:"]')).toHaveCount(0);

    // Watch Student A and confirm live Puzzle Stats render accurately without offline review card.
    await teacherPage.locator(`#watch-options-0 [data-watch-value="student:${STUDENT_UID}"]`).click();
    await expect(teacherPage.getByText("Puzzle Stats", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByText("Puzzles solved: 7")).toBeVisible();
    await expect(teacherPage.getByText("Incorrect: 3")).toBeVisible();
    await expect(teacherPage.getByText("Accuracy: 70%")).toBeVisible();
    await expect(teacherPage.getByText("Rating: 1450")).toBeVisible();
    await expect(teacherPage.getByText("Remaining: 12")).toBeVisible();
    await expect(teacherPage.getByTestId("tactics-review-card-0")).toHaveCount(0);

    // Switch to Student B and verify zero cross-student contamination.
    await selectWatchOption(teacherPage, `student:${secondUid}`);
    await expect(teacherPage.getByText("Puzzles solved: 2")).toBeVisible({ timeout: 15_000 });
    await expect(teacherPage.getByText("Incorrect: 8")).toBeVisible();
    await expect(teacherPage.getByText("Accuracy: 20%")).toBeVisible();
    await expect(teacherPage.getByText("Rating: 1120")).toBeVisible();
    await expect(teacherPage.getByText("Remaining: 4")).toBeVisible();
    await expect(teacherPage.getByText("Rating: 1450")).toHaveCount(0);
    await expect(teacherPage.getByText("Accuracy: 70%")).toHaveCount(0);
  } finally {
    await teacherContext.close();
    await Promise.all([
      clearStudentRtdbState(),
      adminDb.ref(`liveBoards/${secondUid}`).remove(),
      adminDb.ref(`profiles/${secondUid}`).remove(),
      adminDb.ref(`adminWatchIndex/students/${secondUid}`).remove(),
      adminDb.ref(`adminWatchIndex/tacticsReviews/${secondUid}`).remove(),
      adminDb.ref(`authorization/users/${secondUid}`).remove(),
      adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${secondUid}`).remove(),
      adminDb.ref(`authorization/studentTeacherIndex/${secondUid}/${TEACHER_UID}`).remove(),
      adminApp.auth().deleteUser(secondUid).catch(() => {})
    ]);
  }
});

