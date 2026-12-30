import path from "node:path";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";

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
  throw new Error(`Refusing concurrent cleanup E2E outside isolated ${PROJECT} emulators.`);
}

const HOUR = 60 * 60 * 1000;
let adminDb;

test.beforeAll(async () => {
  const adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`,
  }, `cleanup-conc-${Date.now()}`);
  adminDb = adminApp.database();
  await adminDb.ref(`authorization/users/${TEACHER_UID}`).update({
    accountStatus: "active",
    roles: { platformAdmin: true, teacher: true },
  });
  await adminDb.ref(`authorization/users/${STUDENT_UID}`).update({
    accountStatus: "active",
    roles: { student: true },
  });
  await adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${STUDENT_UID}`).set(true);
});

async function loginAs(page, email, password) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async ({ em, pw }) => {
    const { login } = await import("/src/auth/authService.js");
    await login(em, pw);
  }, { em: email, pw: password });
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible({ timeout: 15000 });
}

function mkTac(attemptId, uid, completedAt, puzzleId) {
  const base = {
    attemptId,
    uid,
    puzzleId,
    rating: "1200",
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moves: "e2e4",
    result: "solved",
    score: { solvedDelta: 1, incorrectDelta: 0, incorrectAttempts: 0, accuracy: 100 },
    completedAt,
    retentionLifecycleAt: completedAt,
    expiresAt: completedAt + 48 * HOUR,
    retentionGeneration: `gen_${attemptId}_${completedAt}`,
    retentionSchemaVersion: 1,
    retentionBytes: 0,
  };
  for (let i = 0; i < 3; i++) base.retentionBytes = Buffer.byteLength(JSON.stringify(base), "utf8");
  return base;
}

test("REQ 4: manual cleanup during active classroom (Board Lock, Drawing, Training, Take Over, Mobile, Online Room) preserves all live state", async ({ browser }) => {
  const now = Date.now();
  const oldTacId = `tac_conc_old_${now}`;
  const activeRoomId = `rm_conc_${now}`;
  const activeGameId = `g_conc_${now}`;

  // Seed eligible expired review (MUST be deleted)
  await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldTacId}`).set(mkTac(oldTacId, STUDENT_UID, now - 72 * HOUR, "pz_conc_old"));
  // Seed active classroom protected fixtures (MUST ALL survive!)
  const activeRoom = {
    roomId: activeRoomId,
    status: "active",
    participants: { [TEACHER_UID]: { color: "white" }, [STUDENT_UID]: { color: "black" } },
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    meta: { createdAt: now - 5 * HOUR, lastActivityAt: now - 5 * HOUR },
  };
  await adminDb.ref(`rooms/${activeRoomId}`).set(activeRoom);
  await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${activeGameId}`).set({
    gameId: activeGameId,
    uid: STUDENT_UID,
    status: "active",
    finished: false,
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e4"],
    updatedAt: now - 5 * HOUR,
    startedAt: now - 5 * HOUR,
    retentionSchemaVersion: 1,
  });
  await adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`).set({
    updatedBy: TEACHER_UID,
    updatedAt: now,
    shapes: [{ orig: "e2", dest: "e4", brush: "green" }],
  });
  await adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).set({
    locked: true,
    lockedBy: TEACHER_UID,
    updatedAt: now,
  });
  await adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).set({
    active: true,
    teacherUid: TEACHER_UID,
    updatedAt: now,
  });
  await adminDb.ref(`presence/${STUDENT_UID}`).set({
    online: true,
    lastActive: now,
    connections: { c1: { online: true, lastActive: now } },
  });

  // 3 concurrent authenticated contexts: Desktop Student, Mobile Student (Pixel 5), Platform Admin
  const studentCtx = await browser.newContext();
  const mobileCtx = await browser.newContext({ viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true });
  const adminCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const mobilePage = await mobileCtx.newPage();
  const adminPage = await adminCtx.newPage();

  try {
    await Promise.all([
      loginAs(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD),
      loginAs(mobilePage, STUDENT_EMAIL, STUDENT_PASSWORD),
      loginAs(adminPage, TEACHER_EMAIL, TEACHER_PASSWORD),
    ]);

    // Student opens Play (Training) on desktop & mobile; Admin opens Authorization Admin cleanup
    await Promise.all([
      studentPage.goto("/#/play", { waitUntil: "domcontentloaded" }),
      mobilePage.goto("/#/play", { waitUntil: "domcontentloaded" }),
      adminPage.goto("/#/authorization-admin", { waitUntil: "domcontentloaded" }),
    ]);

    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await expect(mobilePage.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await expect(adminPage.getByTestId("manual-cleanup-section")).toBeVisible({ timeout: 20000 });

    // Record before-snapshots of all active classroom nodes
    const beforeAnno = (await adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`).get()).val();
    const beforeLock = (await adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).get()).val();
    const beforeTeach = (await adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).get()).val();
    const beforeRoom = (await adminDb.ref(`rooms/${activeRoomId}`).get()).val();
    const beforeActiveGame = (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${activeGameId}`).get()).val();

    // Run manual cleanup at 1h threshold (aggressive) WHILE classroom is actively open!
    await adminPage.getByTestId("manual-cleanup-hours").selectOption("1");
    await adminPage.getByTestId("manual-cleanup-preview-btn").click();
    await expect(adminPage.getByTestId("manual-cleanup-preview-summary")).toBeVisible({ timeout: 30000 });

    // Perform live classroom writes concurrently right as cleanup executes (drawing + board lock update + candidate score)
    await adminPage.getByTestId("manual-cleanup-run-btn").click();
    const liveWritePromise = Promise.all([
      adminDb.ref(`boardAnnotations/students/${STUDENT_UID}/shapes`).set([
        { orig: "e2", dest: "e4", brush: "green" },
        { orig: "d2", dest: "d4", brush: "blue" },
      ]),
      adminDb.ref(`boardControlsLocks/${STUDENT_UID}/updatedAt`).set(Date.now()),
      adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${activeGameId}/scoresByPly/0`).set({
        winningAccuracyCpl: 15, qualityTag: "good", studentColor: "white", completedAt: Date.now(),
      }),
    ]);
    await adminPage.getByTestId("manual-cleanup-confirm-yes").click();
    await liveWritePromise;
    await expect(adminPage.getByTestId("manual-cleanup-status")).toHaveText(/Completed|Partially completed/i, { timeout: 60000 });

    // Simulate mobile reconnect right after cleanup
    await mobilePage.reload({ waitUntil: "domcontentloaded" });
    await expect(mobilePage.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 10000 });

    // Verify eligible expired review deleted, ALL active classroom records & live concurrent updates intact!
    expect((await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldTacId}`).get()).exists()).toBe(false);
    const afterAnno = (await adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`).get()).val();
    expect(afterAnno?.shapes?.length).toBe(2);
    expect((await adminDb.ref(`boardControlsLocks/${STUDENT_UID}/locked`).get()).val()).toBe(beforeLock.locked);
    expect((await adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).get()).val()).toEqual(beforeTeach);
    expect((await adminDb.ref(`rooms/${activeRoomId}`).get()).val()).toEqual(beforeRoom);
    const afterActiveGame = (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${activeGameId}`).get()).val();
    expect(afterActiveGame?.status).toBe("active");
    expect(afterActiveGame?.scoresByPly?.[0]?.winningAccuracyCpl).toBe(15);
  } finally {
    await studentCtx.close();
    await mobileCtx.close();
    await adminCtx.close();
    await Promise.all([
      adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldTacId}`).remove(),
      adminDb.ref(`retentionFences/tacticsReview/${STUDENT_UID}/${oldTacId}`).remove(),
      adminDb.ref(`rooms/${activeRoomId}`).remove(),
      adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${activeGameId}`).remove(),
      adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`).remove(),
      adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).remove(),
      adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).remove(),
      adminDb.ref(`presence/${STUDENT_UID}`).remove(),
    ]);
  }
});
