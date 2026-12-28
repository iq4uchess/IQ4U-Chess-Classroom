import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";

const require = createRequire(import.meta.url);
const admin = require(path.join(process.cwd(), "functions", "node_modules", "firebase-admin"));

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const STUDENT_UID = process.env.E2E_STUDENT_UID;
const STUDENT_EMAIL = process.env.E2E_STUDENT_EMAIL;
const STUDENT_PASSWORD = process.env.E2E_STUDENT_PASSWORD;

if (process.env.GCLOUD_PROJECT !== PROJECT || !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  throw new Error(`Refusing Playwright emulator E2E outside isolated ${PROJECT} emulators.`);
}

let adminDb;
test.beforeAll(async () => {
  const adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  }, `takeover-fix-admin-${Date.now()}`);
  adminDb = adminApp.database();
});

async function clearState() {
  await Promise.all([
    adminDb.ref(`liveBoards/${STUDENT_UID}`).remove(),
    adminDb.ref(`users/${STUDENT_UID}/playTraining`).remove(),
    adminDb.ref(`retentionFences/savedPlayGames/${STUDENT_UID}`).remove(),
    adminDb.ref(`retentionFences/localGames/${STUDENT_UID}`).remove()
  ]);
}

async function loginStudent(page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async ({ email, pw }) => {
    const { login } = await import("/src/auth/authService.js");
    await login(email, pw);
  }, { email: STUDENT_EMAIL, pw: STUDENT_PASSWORD });
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible({ timeout: 15000 });
}

async function clickChessMove(page, uci) {
  const wrap = page.locator(".cg-wrap").first();
  const w = await wrap.boundingBox();
  const cls = (await wrap.getAttribute("class")) || "";
  const isBlack = cls.includes("orientation-black");
  const pos = (sq) => {
    const f = sq.charCodeAt(0) - 97, r = Number(sq[1]) - 1;
    const c = isBlack ? 7 - f : f, rr = isBlack ? r : 7 - r;
    return { x: w.x + (c + 0.5) * (w.width / 8), y: w.y + (rr + 0.5) * (w.height / 8) };
  };
  const a = pos(uci.slice(0, 2)), b = pos(uci.slice(2, 4));
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(70);
}

async function enableTraining(page) {
  const toggle = page.getByTestId("training-toggle");
  const txt = (await toggle.innerText().catch(() => "")).trim();
  if (!/ON/i.test(txt)) await toggle.click().catch(() => {});
  const panel = page.getByTestId("training-panel");
  if (!(await panel.isVisible().catch(() => false))) await page.getByTestId("training-open-panel").click().catch(() => {});
  await expect(panel).toBeVisible({ timeout: 10000 });
}

async function setupActiveGame(page) {
  await page.goto("/#/play", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
  await clickChessMove(page, "e2e4");
  await page.getByTestId("play-new-game").click();
  await enableTraining(page);
  const panel = page.getByTestId("training-panel");
  const takeOver = panel.getByRole("button", { name: "Take Over" });
  if (await takeOver.isVisible().catch(() => false)) await takeOver.click();
  await clickChessMove(page, "e2e4");
  for (let i = 0; i < 12; i++) {
    const s = await currentState();
    if (s.localStatus === "active") return;
    if (/Added moves \(1\)/.test(await panel.innerText().catch(() => ""))) {
      await page.waitForTimeout(500);
      continue;
    }
    await clickChessMove(page, "e2e4");
    await page.waitForTimeout(500);
  }
}

async function currentState() {
  const index = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index`).get()).val() || {};
  const gid = index.currentLocalGameId;
  const local = gid ? (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val() : null;
  const saved = gid ? (await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${gid}`).get()).val() : null;
  return { gid, localStatus: local?.meta?.status, savedStatus: saved?.status, index };
}

test.describe.configure({ mode: "serial" });

test("FIX1 active local + stale review-only saved now resumes on Take Over", async ({ browser }) => {
  await clearState();
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  try {
    await loginStudent(page);
    await setupActiveGame(page);
    const s = await currentState();
    expect(s.localStatus).toBe("active");
    // Create the known divergence: saved review-only/left while local active.
    await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${s.gid}`).update({ status: "left", finished: false });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await enableTraining(page);
    await page.waitForTimeout(1500);
    const retiredBefore = await page.getByText(/finalized or deleted/i).isVisible().catch(() => false);
    const takeover = page.getByRole("button", { name: "Take Over" });
    if (await takeover.isVisible().catch(() => false)) { await takeover.click(); await page.waitForTimeout(4000); }
    const after = await currentState();
    const marker = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_retired_game_id_${uid}`), STUDENT_UID).catch(() => null);
    console.log("FIX1", JSON.stringify({ gid: s.gid, retiredBefore, afterLocal: after.localStatus, marker, retiredVisible: await page.getByText(/finalized or deleted/i).isVisible().catch(() => false) }));
    // The legitimate active game must recover (not be blocked/retired by the stale saved record).
    expect(after.localStatus).toBe("active");
    expect(await page.getByText(/finalized or deleted/i).isVisible().catch(() => false)).toBe(false);
  } finally { await ctx.close(); }
});

test("FIX2 retired marker does not block Take Over on a valid active game", async ({ browser }) => {
  await clearState();
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  try {
    await loginStudent(page);
    await setupActiveGame(page);
    const s = await currentState();
    // Plant a stale retired marker for the CURRENT valid active game.
    await page.evaluate(({ uid, gid }) => localStorage.setItem(`iq4u_play_retired_game_id_${uid}`, gid), { uid: STUDENT_UID, gid: s.gid });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await enableTraining(page);
    await page.waitForTimeout(1500);
    const takeover = page.getByRole("button", { name: "Take Over" });
    if (await takeover.isVisible().catch(() => false)) { await takeover.click(); await page.waitForTimeout(4000); }
    const marker = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_retired_game_id_${uid}`), STUDENT_UID).catch(() => null);
    const after = await currentState();
    console.log("FIX2", JSON.stringify({ gid: s.gid, markerAfter: marker, afterLocal: after.localStatus, retiredVisible: await page.getByText(/finalized or deleted/i).isVisible().catch(() => false) }));
    // Marker must not permanently block: either it auto-recovered or Take Over recovered it.
    expect(after.localStatus).toBe("active");
    expect(await page.getByText(/finalized or deleted/i).isVisible().catch(() => false)).toBe(false);
  } finally { await ctx.close(); }
});

test("FIX3 genuinely fenced local game is NOT resurrected", async ({ browser }) => {
  await clearState();
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  try {
    await loginStudent(page);
    await setupActiveGame(page);
    const s = await currentState();
    // Wait for persistArchive to create the saved record before fencing.
    for (let i = 0; i < 20; i++) {
      const saved = await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${s.gid}`).get();
      if (saved.exists()) break;
      await page.waitForTimeout(250);
    }
    // Genuine local deletion fence + saved left => must stay retired (no resurrection).
    await adminDb.ref(`retentionFences/localGames/${STUDENT_UID}/${s.gid}`).set({ status: "deleted", reason: "test" });
    await adminDb.ref(`liveBoards/${STUDENT_UID}/savedPlayGames/${s.gid}`).update({ status: "left", finished: false });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20000 });
    await enableTraining(page);
    await page.waitForTimeout(1500);
    const takeover = page.getByRole("button", { name: "Take Over" });
    if (await takeover.isVisible().catch(() => false)) { await takeover.click(); await page.waitForTimeout(4000); }
    const after = await currentState();
    const fenceStill = !!(await adminDb.ref(`retentionFences/localGames/${STUDENT_UID}/${s.gid}`).get()).val();
    const blocked = await page.getByText(/finalized or deleted/i).isVisible().catch(() => false);
    console.log("FIX3", JSON.stringify({ gid: s.gid, afterLocal: after.localStatus, fenceStill, blocked }));
    // A genuine local deletion fence must block (not silently become an owned active game).
    expect(blocked).toBe(true);
    expect(fenceStill).toBe(true);
  } finally { await ctx.close(); }
});

test("FIX4 new game clears obsolete retired marker and starts fresh", async ({ browser }) => {
  await clearState();
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  try {
    await loginStudent(page);
    await setupActiveGame(page);
    const s = await currentState();
    await page.evaluate(({ uid, gid }) => localStorage.setItem(`iq4u_play_retired_game_id_${uid}`, gid), { uid: STUDENT_UID, gid: s.gid });
    await page.getByTestId("play-new-game").click();
    await page.waitForTimeout(4000);
    const after = await currentState();
    const marker = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_retired_game_id_${uid}`), STUDENT_UID).catch(() => null);
    console.log("FIX4", JSON.stringify({ oldGid: s.gid, newGid: after.gid, markerAfter: marker, newLocal: after.localStatus }));
    expect(after.gid).not.toBe(s.gid);
    expect(after.localStatus).toBe("active");
    expect(marker).toBeFalsy();
  } finally { await ctx.close(); }
});
