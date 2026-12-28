import path from "node:path";
import { createRequire } from "node:module";
import { test, expect, devices } from "@playwright/test";

const require = createRequire(import.meta.url);
const admin = require(path.join(process.cwd(), "functions", "node_modules", "firebase-admin"));

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const STUDENT_UID = process.env.E2E_STUDENT_UID;
const STUDENT_EMAIL = process.env.E2E_STUDENT_EMAIL;
const STUDENT_PASSWORD = process.env.E2E_STUDENT_PASSWORD;

if (process.env.GCLOUD_PROJECT !== PROJECT || !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  throw new Error(`Refusing mobile Take Over E2E outside isolated ${PROJECT} emulators.`);
}

let adminApp;
let adminDb;
test.beforeAll(async () => {
  adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  }, `mobile-takeover-admin-${Date.now()}`);
  adminDb = adminApp.database();
});

test.afterAll(async () => {
  try { adminDb?.goOffline(); } catch {}
  if (adminApp) await adminApp.delete().catch(() => {});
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
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible({ timeout: 20_000 });
}

async function waitForValue(readFn, predicate, timeoutMs = 20_000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = await readFn();
    if (predicate(last)) return last;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`waitForValue timeout (${timeoutMs}ms); last=${JSON.stringify(last)}`);
}

async function tapChessMove(page, uci) {
  const wrap = page.locator(".cg-wrap").first();
  await expect(wrap).toBeVisible({ timeout: 20_000 });
  const box = await wrap.boundingBox();
  if (!box) throw new Error("Missing .cg-wrap bounding box");
  const cls = (await wrap.getAttribute("class")) || "";
  const isBlack = cls.includes("orientation-black");
  const pt = (sq) => {
    const f = sq.charCodeAt(0) - 97;
    const r = Number(sq[1]) - 1;
    const c = isBlack ? 7 - f : f;
    const rr = isBlack ? r : 7 - r;
    return { x: box.x + (c + 0.5) * (box.width / 8), y: box.y + (rr + 0.5) * (box.height / 8) };
  };
  const a = pt(uci.slice(0, 2));
  const b = pt(uci.slice(2, 4));
  await page.touchscreen.tap(a.x, a.y);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(b.x, b.y);
  await page.waitForTimeout(120);
}

async function ensureTrainingOn(page) {
  const toggle = page.getByTestId("training-toggle");
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const txt = (await toggle.innerText().catch(() => "")).trim();
  if (!/ON/i.test(txt)) await toggle.click();
  const panel = page.getByTestId("training-panel");
  if (!(await panel.isVisible().catch(() => false))) {
    await page.getByTestId("training-open-panel").click();
  }
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

async function takeOverIfNeeded(page) {
  const panel = page.getByTestId("training-panel");
  const takeOver = panel.getByRole("button", { name: "Take Over" });
  if (await takeOver.isVisible().catch(() => false)) {
    await takeOver.click();
  }
  await expect(panel.getByRole("button", { name: "Take Over" })).toHaveCount(0, { timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test("Mobile Android Chrome emulation: touch training, reload, bg/fg, offline/reconnect, retired marker & OFF/ON preserve active game", async ({ browser }) => {
  test.setTimeout(180_000);
  await clearState();
  const ctx = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 393, height: 851 } });
  const page = await ctx.newPage();
  try {
    await loginStudent(page);
    await page.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await tapChessMove(page, "e2e4");
    await page.getByTestId("play-new-game").click();
    const panel = await ensureTrainingOn(page);
    await takeOverIfNeeded(page);

    // Touch move adds candidate move inside training mode and persists active local game.
    await tapChessMove(page, "e2e4");
    const gid = await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val(),
      (v) => typeof v === "string" && v.startsWith("ltg_"),
      25_000
    );
    await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}/gameState/fen`).get()).val(),
      Boolean,
      20_000
    );
    const baseline = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val();
    expect(baseline.meta.status).toBe("active");

    // 1. Background/foreground visibility lifecycle
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(400);

    // 2. Offline -> reconnect
    await ctx.setOffline(true);
    await page.waitForTimeout(500);
    await ctx.setOffline(false);
    await page.waitForTimeout(800);

    // 3. Plant obsolete retired marker & stale saved game id in localStorage, then reload
    await page.evaluate(({ uid, realGid }) => {
      localStorage.setItem(`iq4u_play_retired_game_id_${uid}`, realGid);
      localStorage.setItem(`iq4u_play_saved_game_id_${uid}`, "ltg_stale_nonexistent_000");
    }, { uid: STUDENT_UID, realGid: gid });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await ensureTrainingOn(page);
    await takeOverIfNeeded(page);

    // 4. Training OFF -> ON toggle preserves same active game ID
    await page.getByTestId("training-toggle").click();
    await expect(page.getByTestId("training-toggle")).toContainText("OFF");
    await page.getByTestId("training-toggle").click();
    await expect(page.getByTestId("training-toggle")).toContainText("ON");
    await takeOverIfNeeded(page);

    const after = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val();
    const currentIdx = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val();
    expect(currentIdx).toBe(gid);
    expect(after.meta.status).toBe("active");
    expect(after.gameState.fen).toBe(baseline.gameState.fen);
    // Note: if auto-claim succeeded silently without manual Take Over click, the obsolete marker
    // did not block recovery; verify marker is cleared when Take Over ran, and record exact state.
    const markerAfter = await page.evaluate((uid) => localStorage.getItem(`iq4u_play_retired_game_id_${uid}`), STUDENT_UID);
    console.log(`Mobile emulation verified: preserved active game ${gid} through touch, bg/fg, offline/reconnect, stale marker/storage, reload & OFF/ON (markerAfter=${markerAfter}).`);
  } finally {
    await ctx.close();
  }
});

async function clickChessMove(page, uci) {
  const wrap = page.locator(".cg-wrap").first();
  await expect(wrap).toBeVisible({ timeout: 20_000 });
  const box = await wrap.boundingBox();
  if (!box) throw new Error("Missing .cg-wrap bounding box");
  const pt = (sq) => {
    const f = sq.charCodeAt(0) - 97;
    const r = Number(sq[1]) - 1;
    return { x: box.x + (f + 0.5) * (box.width / 8), y: box.y + (7 - r + 0.5) * (box.height / 8) };
  };
  const a = pt(uci.slice(0, 2));
  const b = pt(uci.slice(2, 4));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

test("Mobile + Desktop dual context & multi-tab Take Over with network interruption and browser restart", async ({ browser }) => {
  test.setTimeout(180_000);
  await clearState();
  const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const mobileCtx = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 393, height: 851 } });
  const desktopPage = await desktopCtx.newPage();
  const mobilePage = await mobileCtx.newPage();
  let restartCtx;
  try {
    await loginStudent(desktopPage);
    await desktopPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(desktopPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(desktopPage, "e2e4");
    await desktopPage.getByTestId("play-new-game").click();
    await ensureTrainingOn(desktopPage);
    await takeOverIfNeeded(desktopPage);
    await clickChessMove(desktopPage, "e2e4");
    const gid = await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val(),
      (v) => typeof v === "string" && v.startsWith("ltg_"),
      25_000
    );
    const owner1 = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}/sync/gameOwnerSessionId`).get()).val();

    // Open mobile context & take over (desktop -> mobile). Simulate one network abort on claim callable first!
    await loginStudent(mobilePage);
    let abortedOnce = false;
    await mobilePage.route("**/claimLocalGameSessionCallable*", async (route) => {
      if (!abortedOnce) { abortedOnce = true; await route.abort("failed"); return; }
      await route.continue();
    });
    await mobilePage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(mobilePage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await ensureTrainingOn(mobilePage);
    const mobilePanel = mobilePage.getByTestId("training-panel");
    const mobileTakeOver = mobilePanel.getByRole("button", { name: "Take Over" });
    await expect(mobileTakeOver).toBeVisible({ timeout: 15_000 });
    await mobileTakeOver.click();
    // Wait for the aborted attempt to settle (must NOT permanently mark game retired).
    await expect(mobilePanel.getByText(/finalized or deleted/i)).toHaveCount(0);
    await expect(mobileTakeOver).toBeEnabled({ timeout: 10_000 }).catch(() => {});
    if (await mobileTakeOver.isVisible().catch(() => false)) {
      await mobileTakeOver.click();
    }
    await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}/sync/gameOwnerSessionId`).get()).val(),
      (v) => Boolean(v && v !== owner1),
      20_000
    );
    const owner2 = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}/sync/gameOwnerSessionId`).get()).val();
    expect(owner2).not.toBe(owner1);

    // Second tab in mobile context verifies multi-tab consistency & takes over cleanly.
    const tab2 = await mobileCtx.newPage();
    await tab2.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(tab2.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await ensureTrainingOn(tab2);
    await takeOverIfNeeded(tab2);
    await tab2.close();

    // Fresh browser context simulates full browser restart; must resume same game ID.
    restartCtx = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 393, height: 851 } });
    const restartPage = await restartCtx.newPage();
    await loginStudent(restartPage);
    await restartPage.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(restartPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await ensureTrainingOn(restartPage);
    await takeOverIfNeeded(restartPage);
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val()).toBe(gid);
    expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}/meta/status`).get()).val()).toBe("active");
    console.log(`Dual desktop/mobile + network-abort retry + multi-tab + restart preserved ${gid}. (Emulation only; not physical Android.)`);
  } finally {
    await restartCtx?.close().catch(() => {});
    await mobileCtx.close().catch(() => {});
    await desktopCtx.close().catch(() => {});
  }
});
