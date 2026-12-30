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
  throw new Error(`Refusing Playwright manual cleanup E2E outside isolated ${PROJECT} emulators.`);
}

let adminDb;
const HOUR = 60 * 60 * 1000;

test.beforeAll(async () => {
  const adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`,
  }, `manual-cleanup-e2e-${Date.now()}`);
  adminDb = adminApp.database();
  // Ensure TEACHER_UID has platformAdmin role in isolated emulator for Authorization Admin page
  await adminDb.ref(`authorization/users/${TEACHER_UID}`).update({
    accountStatus: "active",
    roles: { platformAdmin: true, teacher: true },
  });
  await adminDb.ref(`authorization/users/${STUDENT_UID}`).update({
    accountStatus: "active",
    roles: { student: true },
  });
});

async function loginAs(page, email, password) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async ({ em, pw }) => {
    const { login } = await import("/src/auth/authService.js");
    await login(em, pw);
  }, { em: email, pw: password });
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible({ timeout: 15000 });
}

test("authenticated Platform Admin preview, confirm, execute, progress, history, and unauthorized student block", async ({ browser }) => {
  const now = Date.now();
  const oldId = `tac_ui_old_${now}`;
  const freshId = `tac_ui_fresh_${now}`;
  const mkTac = (attemptId, completedAt, puzzleId) => {
    const base = {
      attemptId,
      uid: STUDENT_UID,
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
  };
  await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldId}`).set(mkTac(oldId, now - 72 * HOUR, "pz_old"));
  await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${freshId}`).set(mkTac(freshId, now - 10 * 60 * 1000, "pz_fresh"));

  const adminCtx = await browser.newContext();
  const studentCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  const studentPage = await studentCtx.newPage();

  try {
    // 1) Student actively opens Play page concurrently during cleanup
    await loginAs(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });

    // Student cannot access Authorization Admin manual cleanup panel
    await studentPage.goto("/#/authorization-admin", { waitUntil: "domcontentloaded" });
    await expect(studentPage.getByTestId("manual-cleanup-section")).toHaveCount(0);

    // Return student to active Play board
    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });

    // 2) Platform Admin opens Authorization Admin Database Cleanup panel
    await loginAs(adminPage, TEACHER_EMAIL, TEACHER_PASSWORD);
    await adminPage.goto("/#/authorization-admin", { waitUntil: "domcontentloaded" });
    const section = adminPage.getByTestId("manual-cleanup-section");
    await expect(section).toBeVisible({ timeout: 20000 });

    // Verify all 6 approved threshold options exist and default is 48
    const select = adminPage.getByTestId("manual-cleanup-hours");
    await expect(select).toHaveValue("48");
    const optionValues = await select.locator("option").evaluateAll((els) => els.map((e) => e.value));
    expect(optionValues).toEqual(["1", "5", "12", "24", "48", "72"]);

    // Verify Clean Up Now is disabled before preview!
    await expect(adminPage.getByTestId("manual-cleanup-run-btn")).toBeDisabled();

    // 3) Read-only preview at 48h
    await adminPage.getByTestId("manual-cleanup-preview-btn").click();
    await expect(adminPage.getByTestId("manual-cleanup-preview-summary")).toBeVisible({ timeout: 30000 });
    expect((await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldId}`).get()).exists()).toBe(true);

    // Changing selected hours MUST invalidate preview and disable Clean Up Now!
    await select.selectOption("24");
    await expect(adminPage.getByTestId("manual-cleanup-run-btn")).toBeDisabled();
    await select.selectOption("48");
    await adminPage.getByTestId("manual-cleanup-preview-btn").click();
    await expect(adminPage.getByTestId("manual-cleanup-preview-summary")).toBeVisible({ timeout: 30000 });
    await expect(adminPage.getByTestId("manual-cleanup-run-btn")).toBeEnabled();

    // 4) Single confirmation flow + execute
    await adminPage.getByTestId("manual-cleanup-run-btn").click();
    await expect(adminPage.getByTestId("manual-cleanup-confirm")).toBeVisible();
    await adminPage.getByTestId("manual-cleanup-confirm-cancel").click();
    await expect(adminPage.getByTestId("manual-cleanup-confirm")).toHaveCount(0);

    await adminPage.getByTestId("manual-cleanup-run-btn").click();
    await adminPage.getByTestId("manual-cleanup-confirm-yes").click();
    await expect(adminPage.getByTestId("manual-cleanup-progress")).toBeVisible({ timeout: 30000 });
    await expect(adminPage.getByTestId("manual-cleanup-status")).toHaveText(/Completed|Partially completed/i, { timeout: 30000 });

    // Old record deleted, fresh record preserved, Student Play session still healthy
    expect((await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldId}`).get()).exists()).toBe(false);
    expect((await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${freshId}`).get()).exists()).toBe(true);
    await expect(studentPage.locator(".cg-wrap")).toBeVisible();

    // 5) Load History
    await adminPage.getByTestId("manual-cleanup-history-btn").click();
    await expect(adminPage.getByTestId("manual-cleanup-history")).toBeVisible({ timeout: 15000 });
  } finally {
    await adminCtx.close();
    await studentCtx.close();
    await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${oldId}`).remove();
    await adminDb.ref(`users/${STUDENT_UID}/tacticsReview/${freshId}`).remove();
    await adminDb.ref(`retentionFences/tacticsReview/${STUDENT_UID}/${oldId}`).remove();
  }
});
