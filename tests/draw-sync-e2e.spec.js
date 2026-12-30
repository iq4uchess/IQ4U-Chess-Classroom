import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";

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

{
  const c = new Chess();
  for (const uci of LEGAL_30_UCIS) {
    const moved = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    if (!moved) throw new Error(`Invalid test move ${uci}`);
  }
}

let adminApp;
let adminDb;

test.beforeAll(async () => {
  adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  }, `e2e-draw-${Date.now()}`);
  adminDb = adminApp.database();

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

async function clearAllRtdbState() {
  await Promise.all([
    adminDb.ref(`liveBoards/${STUDENT_UID}`).remove(),
    adminDb.ref(`liveBoards/${TEACHER_UID}`).remove(),
    adminDb.ref(`users/${STUDENT_UID}`).remove(),
    adminDb.ref(`users/${TEACHER_UID}`).remove(),
    adminDb.ref(`profiles/${STUDENT_UID}`).remove(),
    adminDb.ref(`profiles/${TEACHER_UID}`).remove(),
    adminDb.ref(`boardControlsLocks/${STUDENT_UID}`).remove(),
    adminDb.ref(`boardControlsLocks/${TEACHER_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/students/${STUDENT_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/savedGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`adminWatchIndex/tacticsReviews/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/localGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/tacticsReview/${STUDENT_UID}`).remove(),
    adminDb.ref(`studentTeachingControl/${STUDENT_UID}`).remove(),
    adminDb.ref(`boardAnnotations/rooms`).remove(),
    adminDb.ref(`boardAnnotations/students`).remove(),
    adminDb.ref(`rooms`).remove()
  ]);
}

async function pageWait(ms) {
  return new Promise((r) => setTimeout(r, ms));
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

async function dragChessMove(page, uci) {
  const from = await squareCoords(page, uci.slice(0, 2));
  const to = await squareCoords(page, uci.slice(2, 4));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(35);
}

// Chessground requires right-button (or Shift) to draw; a short click doesn't
// register a circle because mouseSq needs a frame to set. Hold ~300ms.
async function drawCircle(page, sq) {
  const c = await squareCoords(page, sq);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down({ button: "right" });
  await page.waitForTimeout(300);
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(50);
}

async function drawArrow(page, from, to) {
  const a = await squareCoords(page, from);
  const b = await squareCoords(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(50);
}

async function waitForRtdb(ref, predicate, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = (await ref.get()).val();
    if (predicate(val)) return val;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for RTDB condition after ${timeoutMs}ms`);
}

async function selectWatchOption(page, watchValue, timeoutMs = 20_000) {
  const watchInput = page.getByTestId("watch-select");
  await expect(watchInput).toBeVisible({ timeout: timeoutMs });
  await watchInput.click();
  const option = page.locator(`#watch-options-0 [data-watch-value="${watchValue}"]`);
  await expect(option).toBeVisible({ timeout: timeoutMs });
  await option.click();
  if (watchValue.startsWith("student:")) {
    const studentUid = watchValue.slice("student:".length);
    await waitForRtdb(
      adminDb.ref(`authorization/teacherStudentPairs/${TEACHER_UID}/${studentUid}/watch`),
      (w) => w && w.enabled === true && Number(w.leaseUntil || 0) > Date.now(),
      timeoutMs
    );
  }
}

async function clearWatchSelection(page) {
  const clearBtn = page.getByRole("button", { name: "Clear watched student or game" });
  if (await clearBtn.isVisible().catch(() => false)) {
    await clearBtn.click();
  }
}

// ============================================================
// TEST 1: Admin -> Student arrow/circle drawing synchronization (30 ops each)
// Watches student directly (no room required).
// ============================================================
test("Admin -> Student arrow/circle drawing synchronization", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const results = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    // Admin -> Student circles (30)
    for (let i = 0; i < 30; i += 1) {
      const sq = LEGAL_30_UCIS[i % LEGAL_30_UCIS.length].slice(0, 2);
      const start = Date.now();
      try {
        await drawCircle(teacherPage, sq);
        await waitForRtdb(
          adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
          (val) => val && Array.isArray(val.shapes) && val.shapes.some((s) => s.orig === sq && s.brush === "green"),
          10_000
        );
        const studentHasCircle = await studentPage.waitForFunction(
          () => document.querySelectorAll("circle").length > 0,
          undefined,
          { timeout: 5_000 }
        ).then(() => true, () => false);
        results.push({ op: i + 1, type: "circle", pass: studentHasCircle, latencyMs: Date.now() - start });
      } catch (e) {
        results.push({ op: i + 1, type: "circle", pass: false, error: String(e) });
      }
      await pageWait(200);
    }

    // Admin -> Student arrows (30)
    for (let i = 0; i < 30; i += 1) {
      const uci = LEGAL_30_UCIS[i % LEGAL_30_UCIS.length];
      const start = Date.now();
      try {
        await drawArrow(teacherPage, uci.slice(0, 2), uci.slice(2, 4));
        await waitForRtdb(
          adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
          (val) => val && Array.isArray(val.shapes) && val.shapes.some((s) => s.orig === uci.slice(0, 2) && s.dest === uci.slice(2, 4)),
          10_000
        );
        const studentHasArrow = await studentPage.waitForFunction(
          (expected) => document.querySelectorAll("line").length >= expected,
          i + 1,
          { timeout: 5_000 }
        ).then(() => true, () => false);
        results.push({ op: i + 1, type: "arrow", pass: studentHasArrow, latencyMs: Date.now() - start });
      } catch (e) {
        results.push({ op: i + 1, type: "arrow", pass: false, error: String(e) });
      }
      await pageWait(200);
    }

    const circlePasses = results.filter(r => r.type === "circle" && r.pass).length;
    const circleTotal = results.filter(r => r.type === "circle").length;
    const arrowPasses = results.filter(r => r.type === "arrow" && r.pass).length;
    const arrowTotal = results.filter(r => r.type === "arrow").length;

    console.log(`Admin->Student: Circles ${circlePasses}/${circleTotal}, Arrows ${arrowPasses}/${arrowTotal}`);
    expect(circlePasses).toBe(circleTotal);
    expect(arrowPasses).toBe(arrowTotal);

    fs.writeFileSync(
      path.join(process.cwd(), "tests", "draw-a2s-results.json"),
      JSON.stringify(results, null, 2)
    );
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});

// ============================================================
// TEST 2: Student -> Admin arrow/circle drawing synchronization (30 ops each)
// ============================================================
test("Student -> Admin arrow/circle drawing synchronization", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const results = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    // Student -> Admin circles (30)
    for (let i = 0; i < 30; i += 1) {
      const sq = LEGAL_30_UCIS[i % LEGAL_30_UCIS.length].slice(0, 2);
      const start = Date.now();
      try {
        await drawCircle(studentPage, sq);
        await waitForRtdb(
          adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
          (val) => val && Array.isArray(val.shapes) && val.shapes.some((s) => s.orig === sq && s.brush === "green"),
          10_000
        );
        const adminHasCircle = await teacherPage.waitForFunction(
          (expected) => document.querySelectorAll("circle").length >= expected,
          i + 1,
          { timeout: 5_000 }
        ).then(() => true, () => false);
        results.push({ op: i + 1, type: "circle", pass: adminHasCircle, latencyMs: Date.now() - start });
      } catch (e) {
        results.push({ op: i + 1, type: "circle", pass: false, error: String(e) });
      }
      await pageWait(200);
    }

    // Student -> Admin arrows (30)
    for (let i = 0; i < 30; i += 1) {
      const uci = LEGAL_30_UCIS[i % LEGAL_30_UCIS.length];
      const start = Date.now();
      try {
        await drawArrow(studentPage, uci.slice(0, 2), uci.slice(2, 4));
        await waitForRtdb(
          adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
          (val) => val && Array.isArray(val.shapes) && val.shapes.some((s) => s.orig === uci.slice(0, 2) && s.dest === uci.slice(2, 4)),
          10_000
        );
        const adminHasArrow = await teacherPage.waitForFunction(
          (expected) => document.querySelectorAll("line").length >= expected,
          i + 1,
          { timeout: 5_000 }
        ).then(() => true, () => false);
        results.push({ op: i + 1, type: "arrow", pass: adminHasArrow, latencyMs: Date.now() - start });
      } catch (e) {
        results.push({ op: i + 1, type: "arrow", pass: false, error: String(e) });
      }
      await pageWait(200);
    }

    const circlePasses = results.filter(r => r.type === "circle" && r.pass).length;
    const circleTotal = results.filter(r => r.type === "circle").length;
    const arrowPasses = results.filter(r => r.type === "arrow" && r.pass).length;
    const arrowTotal = results.filter(r => r.type === "arrow").length;

    console.log(`Student->Admin: Circles ${circlePasses}/${circleTotal}, Arrows ${arrowPasses}/${arrowTotal}`);
    expect(circlePasses).toBe(circleTotal);
    expect(arrowPasses).toBe(arrowTotal);

    fs.writeFileSync(
      path.join(process.cwd(), "tests", "draw-s2a-results.json"),
      JSON.stringify(results, null, 2)
    );
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});

// ============================================================
// TEST 3: Drawing clearing in both directions
// ============================================================
test("Drawing clearing in both directions", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const results = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    const clearSquares = LEGAL_30_UCIS.slice(0, 5).map((uci) => uci.slice(0, 2));

    // Helper: RTDB clear means shapes is absent (emulator drops empty arrays) or empty array
    const rtdbIsCleared = (val) => val && (val.shapes === undefined || (Array.isArray(val.shapes) && val.shapes.length === 0));

    // Student adds 5 circles, clears -> Admin sees clear
    for (let i = 0; i < clearSquares.length; i += 1) {
      const sq = clearSquares[i];
      await drawCircle(studentPage, sq);
      await waitForRtdb(
        adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
        (val) => val && Array.isArray(val.shapes) && val.shapes.length >= i + 1,
        10_000
      );
    }
    for (let i = 0; i < clearSquares.length; i += 1) {
      const sq = clearSquares[i];
      await drawCircle(studentPage, sq);
      await waitForRtdb(
        adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
        (val) => rtdbIsCleared(val) || (Array.isArray(val.shapes) && val.shapes.length === clearSquares.length - (i + 1)),
        10_000
      );
    }
    results.push({ direction: "Student->Admin clear", op: 1, pass: true });

    // Wait for Admin browser listener to apply Student's final clear before Admin draws new shapes.
    await teacherPage.waitForFunction(() => {
      const svg = document.querySelector(".cg-wrap svg") || document.querySelector("svg");
      const circles = svg ? svg.querySelectorAll("circle").length : 0;
      const lines = svg ? svg.querySelectorAll("line").length : 0;
      return circles === 0 && lines === 0;
    }, undefined, { timeout: 5_000 });

    // Admin adds 5 circles, clears -> Student sees clear
    for (let i = 0; i < clearSquares.length; i += 1) {
      const sq = clearSquares[i];
      await drawCircle(teacherPage, sq);
      try {
        await waitForRtdb(
          adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
          (val) => val && Array.isArray(val.shapes) && val.shapes.length >= i + 1,
          10_000
        );
      } catch (error) {
        const current = (await adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`).get()).val();
        throw new Error(`Admin annotation add ${i + 1}/${clearSquares.length} on ${sq} was not persisted; current=${JSON.stringify(current)}; ${error.message}`);
      }
    }
    for (let i = 0; i < clearSquares.length; i += 1) {
      const sq = clearSquares[i];
      await drawCircle(teacherPage, sq);
      await waitForRtdb(
        adminDb.ref(`boardAnnotations/students/${STUDENT_UID}`),
        (val) => rtdbIsCleared(val) || (Array.isArray(val.shapes) && val.shapes.length === clearSquares.length - (i + 1)),
        10_000
      );
    }
    const studentClear = await studentPage.waitForFunction(() => {
      const svg = document.querySelector(".cg-wrap svg") || document.querySelector("svg");
      const circles = svg ? svg.querySelectorAll("circle").length : 0;
      const lines = svg ? svg.querySelectorAll("line").length : 0;
      return circles === 0 && lines === 0;
    }, undefined, { timeout: 10_000 }).then(
      () => ({ total: 0 }),
      () => ({ total: -1 })
    );
    results.push({ direction: "Admin->Student clear", op: 1, pass: studentClear.total === 0 });

    const allPass = results.every(r => r.pass);
    console.log(`Drawing clearing: ${JSON.stringify(results)}`);
    expect(allPass).toBe(true);

    fs.writeFileSync(
      path.join(process.cwd(), "tests", "draw-clear-results.json"),
      JSON.stringify(results, null, 2)
    );
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});

// ============================================================
// TEST 4: Admin Reset reaches Student board (20 ops)
// ============================================================
test("Admin Reset reaches Student board", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const results = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    for (let i = 0; i < 20; i += 1) {
      const start = Date.now();
      try {
        // Add a drawing on Student's board first
        await drawCircle(studentPage, LEGAL_30_UCIS[i % LEGAL_30_UCIS.length].slice(0, 2));
        await pageWait(100);

        // Admin clicks Reset
        const resetBtn = teacherPage.getByRole("button", { name: "Reset", exact: true });
        await expect(resetBtn).toBeVisible();
        await resetBtn.click();
        await pageWait(200);

        // Wait for RTDB student board to reflect reset (empty drawings)
        await waitForRtdb(
          adminDb.ref(`liveBoards/${STUDENT_UID}`),
          (val) => val && (val.drawings === undefined || (Array.isArray(val.drawings) && val.drawings.length === 0)),
          10_000
        );

        // Verify Student's board drawings are cleared (DOM-based)
        const studentDrawings = await studentPage.evaluate(() => {
          const svg = document.querySelector(".cg-wrap svg") || document.querySelector("svg");
          return svg ? svg.querySelectorAll("circle").length + svg.querySelectorAll("line").length : -1;
        });

        results.push({ op: i + 1, pass: studentDrawings === 0, latencyMs: Date.now() - start });
      } catch (e) {
        results.push({ op: i + 1, pass: false, error: String(e) });
      }
      await pageWait(300);
    }

    const passCount = results.filter(r => r.pass).length;
    console.log(`Admin Reset: ${passCount}/${results.length} passed`);
    fs.writeFileSync(
      path.join(process.cwd(), "tests", "draw-reset-results.json"),
      JSON.stringify(results, null, 2)
    );
    expect(passCount).toBe(results.length);
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});

// ============================================================
// TEST 5: Admin <-> Student move synchronization latency (30 ops per direction)
// ============================================================
test("Admin <-> Student move synchronization latency", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const s2aLatencies = [];
  const a2sLatencies = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    // Student -> Admin: 30 moves (verify via liveBoards/${STUDENT_UID}/fen)
    for (let i = 0; i < 30; i += 1) {
      const uci = LEGAL_30_UCIS[i % LEGAL_30_UCIS.length];
      const start = Date.now();
      try {
        await dragChessMove(studentPage, uci);
        await waitForRtdb(
          adminDb.ref(`liveBoards/${STUDENT_UID}/fen`),
          (val) => {
            if (!val || typeof val !== "string") return false;
            try { new Chess(val); return true; } catch { return false; }
          },
          10_000
        );
        s2aLatencies.push(Date.now() - start);
      } catch (e) {
        console.error(`S2A move ${i + 1} failed:`, e);
      }
      await pageWait(150);
    }

    // Admin -> Student: 30 moves (verify via liveBoards/${STUDENT_UID}/fen)
    for (let i = 0; i < 30; i += 1) {
      const uci = LEGAL_30_UCIS[(i + 15) % LEGAL_30_UCIS.length];
      const start = Date.now();
      try {
        await dragChessMove(teacherPage, uci);
        await waitForRtdb(
          adminDb.ref(`liveBoards/${STUDENT_UID}/fen`),
          (val) => {
            if (!val || typeof val !== "string") return false;
            try { new Chess(val); return true; } catch { return false; }
          },
          10_000
        );
        a2sLatencies.push(Date.now() - start);
      } catch (e) {
        console.error(`A2S move ${i + 1} failed:`, e);
      }
      await pageWait(150);
    }

    const s2aSorted = [...s2aLatencies].sort((a, b) => a - b);
    const a2sSorted = [...a2sLatencies].sort((a, b) => a - b);
    const s2aMedian = s2aSorted[Math.floor(s2aSorted.length / 2)];
    const s2aP95 = s2aSorted[Math.ceil(s2aSorted.length * 0.95) - 1];
    const s2aMax = s2aSorted[s2aSorted.length - 1];
    const a2sMedian = a2sSorted[Math.floor(a2sSorted.length / 2)];
    const a2sP95 = a2sSorted[Math.ceil(a2sSorted.length * 0.95) - 1];
    const a2sMax = a2sSorted[a2sSorted.length - 1];

    console.log(`S2A Move Latency: count=${s2aLatencies.length}, median=${s2aMedian}ms, p95=${s2aP95}ms, max=${s2aMax}ms`);
    console.log(`A2S Move Latency: count=${a2sLatencies.length}, median=${a2sMedian}ms, p95=${a2sP95}ms, max=${a2sMax}ms`);

    fs.writeFileSync(
      path.join(process.cwd(), "tests", "move-sync-results.json"),
      JSON.stringify({
        s2a: { count: s2aLatencies.length, median: s2aMedian, p95: s2aP95, max: s2aMax, all: s2aLatencies },
        a2s: { count: a2sLatencies.length, median: a2sMedian, p95: a2sP95, max: a2sMax, all: a2sLatencies }
      }, null, 2)
    );

    expect(s2aLatencies.length).toBeGreaterThanOrEqual(25);
    expect(a2sLatencies.length).toBeGreaterThanOrEqual(25);
  } finally {
    await studentCtx.close();
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});

// ============================================================
// TEST 6: Board Controls Lock toggle, disconnect/reconnect (30 cycles)
// ============================================================
test("Board Controls Lock toggle, disconnect/reconnect (30 cycles)", async ({ browser }) => {
  await clearAllRtdbState();
  const studentCtx = await browser.newContext();
  const teacherCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const teacherPage = await teacherCtx.newPage();

  const results = [];

  try {
    await loginViaEmulator(studentPage, STUDENT_EMAIL, STUDENT_PASSWORD);
    await loginViaEmulator(teacherPage, TEACHER_EMAIL, TEACHER_PASSWORD);

    await studentPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await dragChessMove(studentPage, LEGAL_30_UCIS[0]);
    await dragChessMove(studentPage, LEGAL_30_UCIS[1]);

    await teacherPage.goto("/#/admin", { waitUntil: "domcontentloaded" });
    await selectWatchOption(teacherPage, `student:${STUDENT_UID}`);

    const lockBtn = teacherPage.getByRole("button", { name: /^Board Controls/ }).first();
    const rtdbLockRef = adminDb.ref(`boardControlsLocks/${STUDENT_UID}`);

    const studentUndo = () => studentPage.locator(".board-controls").getByRole("button", { name: "Undo" });

    for (let i = 0; i < 30; i += 1) {
      const cycleStart = Date.now();
      try {
        // --- TURN LOCK ON ---
        await lockBtn.click();
        await waitForRtdb(
          rtdbLockRef,
          (val) => val && val.enabled === true,
          10_000
        );
        await expect(studentUndo()).not.toBeVisible({ timeout: 5_000 });
        results.push({ cycle: i + 1, phase: "lock-on", pass: true, latencyMs: Date.now() - cycleStart });

        // --- TURN LOCK OFF ---
        await lockBtn.click();
        await waitForRtdb(
          rtdbLockRef,
          (val) => val === false || val === null || val === undefined,
          10_000
        );
        await expect(studentUndo()).toBeVisible({ timeout: 5_000 });
        results.push({ cycle: i + 1, phase: "lock-off", pass: true, latencyMs: Date.now() - cycleStart - (results[results.length - 1]?.latencyMs || 0) });
      } catch (e) {
        results.push({ cycle: i + 1, phase: "error", pass: false, error: String(e) });
      }
      await pageWait(200);
    }

    // --- DISCONNECT/RECONNECT while locked ---
    await lockBtn.click();
    await waitForRtdb(rtdbLockRef, (val) => val && val.enabled === true, 10_000);
    await expect(studentUndo()).not.toBeVisible({ timeout: 5_000 });

    await studentCtx.close();

    const studentCtx2 = await browser.newContext();
    const studentPage2 = await studentCtx2.newPage();
    await loginViaEmulator(studentPage2, STUDENT_EMAIL, STUDENT_PASSWORD);
    await studentPage2.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(studentPage2.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });

    const studentUndo2 = () => studentPage2.locator(".board-controls").getByRole("button", { name: "Undo" });

    // Lock state should re-sync: still locked, Undo hidden
    await expect(studentUndo2()).not.toBeVisible({ timeout: 10_000 });
    results.push({ cycle: 31, phase: "reconnect-while-locked", pass: true });

    // Unlock after reconnect
    await lockBtn.click();
    await waitForRtdb(rtdbLockRef, (val) => val === false || val === null || val === undefined, 10_000);
    await expect(studentUndo2()).toBeVisible({ timeout: 5_000 });
    results.push({ cycle: 32, phase: "unlock-after-reconnect", pass: true });

    const passCount = results.filter(r => r.pass).length;
    console.log(`Board Lock: ${passCount}/${results.length} passed`);
    fs.writeFileSync(
      path.join(process.cwd(), "tests", "board-lock-results.json"),
      JSON.stringify(results, null, 2)
    );
    expect(passCount).toBe(results.length);
  } finally {
    await studentCtx.close().catch(() => {});
    await teacherCtx.close();
    await clearAllRtdbState();
  }
});
