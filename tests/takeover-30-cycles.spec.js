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
  throw new Error(`Refusing 30-cycle Take Over E2E outside isolated ${PROJECT} emulators.`);
}

let adminApp;
let adminDb;
test.beforeAll(async () => {
  adminApp = admin.initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  }, `takeover-30-admin-${Date.now()}`);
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
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`waitForValue timeout (${timeoutMs}ms); last=${JSON.stringify(last)}`);
}

async function ensureTrainingOn(page) {
  const toggle = page.getByTestId("training-toggle");
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  if (!/ON/i.test((await toggle.innerText().catch(() => "")).trim())) await toggle.click();
  const panel = page.getByTestId("training-panel");
  if (!(await panel.isVisible().catch(() => false))) await page.getByTestId("training-open-panel").click();
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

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
  await page.waitForTimeout(100);
}

test("30 consecutive UI Take Over cycles between independent contexts preserve game identity, single owner, and reject stale writes", async ({ browser }) => {
  test.setTimeout(300_000);
  await clearState();
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const latenciesMs = [];
  let passed = 0;
  let failed = 0;

  try {
    for (const [label, p] of [["A", pageA], ["B", pageB]]) {
      p.on("response", async (res) => {
        if (res.url().includes("claimLocalGameSessionCallable")) {
          const body = await res.text().catch(() => "");
          console.log(`CLAIM_RESP[${label}] status=${res.status()} body=${body.slice(0, 200)}`);
        }
      });
      p.on("pageerror", (err) => console.log(`PAGEERR[${label}] ${err.message}`));
    }
    await loginStudent(pageA);
    await loginStudent(pageB);

    await pageA.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(pageA.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await clickChessMove(pageA, "e2e4");
    await pageA.getByTestId("play-new-game").click();
    await ensureTrainingOn(pageA);
    const panelA = pageA.getByTestId("training-panel");
    const takeOverA = panelA.getByRole("button", { name: "Take Over" });
    if (await takeOverA.isVisible().catch(() => false)) await takeOverA.click();
    await clickChessMove(pageA, "e2e4");
    const gid = await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val(),
      (v) => typeof v === "string" && v.startsWith("ltg_"),
      25_000
    );
    await waitForValue(
      async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val(),
      (v) => v?.meta?.status === "active" && typeof v?.gameState?.fen === "string",
      25_000
    );

    // Ensure pageA owns gid before pageB opens.
    await expect(pageA.getByTestId("training-panel").getByRole("button", { name: "Take Over" })).toHaveCount(0, { timeout: 15_000 });
    await pageB.goto("/#/play", { waitUntil: "domcontentloaded" });
    await expect(pageB.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
    await ensureTrainingOn(pageB);
    await expect(pageB.getByTestId("training-panel").getByRole("button", { name: "Take Over" })).toBeVisible({ timeout: 20_000 });

    const baselineSnap = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val();
    let prevOwner = baselineSnap?.sync?.gameOwnerSessionId;
    let prevTrainingOwner = baselineSnap?.sync?.trainingOwnerSessionId;
    const baseFen = baselineSnap?.gameState?.fen;

    for (let cycle = 1; cycle <= 30; cycle += 1) {
      const targetPage = cycle % 2 === 1 ? pageB : pageA;
      const beforeSnap = (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val();
      prevOwner = beforeSnap?.sync?.gameOwnerSessionId;
      prevTrainingOwner = beforeSnap?.sync?.trainingOwnerSessionId;
      const panel = targetPage.getByTestId("training-panel");
      const takeOverBtn = panel.getByRole("button", { name: "Take Over" });
      if (!(await takeOverBtn.isVisible().catch(() => false))) {
        await targetPage.reload({ waitUntil: "domcontentloaded" });
        await expect(targetPage.locator(".cg-wrap")).toBeVisible({ timeout: 20_000 });
        await ensureTrainingOn(targetPage);
      }
      await expect(takeOverBtn).toBeVisible({ timeout: 20_000 });
      await expect(takeOverBtn).toBeEnabled({ timeout: 10_000 });
      console.log(`CYCLE_${cycle}_START target=${cycle % 2 === 1 ? "B" : "A"} prevOwner=${prevOwner}`);
      const t0 = Date.now();
      await takeOverBtn.click();
      try {
        const snap = await waitForValue(
          async () => (await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames/${gid}`).get()).val(),
          (val) => Boolean(val?.sync?.gameOwnerSessionId && val.sync.gameOwnerSessionId !== prevOwner),
          20_000
        );
        await expect(takeOverBtn).toHaveCount(0, { timeout: 20_000 });
        const dt = Date.now() - t0;
        console.log(`CYCLE_${cycle}_OK dt=${dt}ms newOwner=${snap.sync.gameOwnerSessionId}`);
        latenciesMs.push(dt);
        expect(snap.meta.status).toBe("active");
        expect(snap.gameState.fen).toBe(baseFen);
        expect((await adminDb.ref(`users/${STUDENT_UID}/playTraining/index/currentLocalGameId`).get()).val()).toBe(gid);
        expect(Object.keys((await adminDb.ref(`users/${STUDENT_UID}/playTraining/localGames`).get()).val() || {})).toEqual([gid]);
        expect((await adminDb.ref(`retentionFences/localGames/${STUDENT_UID}/${gid}`).get()).exists()).toBe(false);

        // Verify previous owner write is rejected (sample every 5th cycle + cycle 1 + cycle 30 to keep test crisp).
        if (cycle === 1 || cycle === 30 || cycle % 5 === 0) {
          const staleWriteRejected = await targetPage.evaluate(async ({ gameId, oldGs, oldTs, fen }) => {
            const service = await import("/src/services/playTrainingService.js");
            try {
              await service.saveLocalTrainingGameSnapshot({
                uid: "ignored", gameId, gameSessionId: oldGs, trainingSessionId: oldTs,
                mode: "local", startingFen: fen,
                gameState: { fen, moveHistory: [], orientation: "white", aiMode: "none", gameEnded: false },
                trainingState: { enabled: true, level: 3, config: { enabled: true, level: 3 }, phase: "idle" }
              });
              return false;
            } catch { return true; }
          }, { gameId: gid, oldGs: prevOwner, oldTs: prevTrainingOwner, fen: baseFen });
          expect(staleWriteRejected, `Cycle ${cycle}: previous owner write must be rejected`).toBe(true);
        }

        prevOwner = snap.sync.gameOwnerSessionId;
        prevTrainingOwner = snap.sync.trainingOwnerSessionId;
        passed += 1;
      } catch (err) {
        failed += 1;
        throw err;
      }
    }

    const sorted = [...latenciesMs].sort((a, b) => a - b);
    const metrics = {
      cycles: 30,
      passed,
      failed,
      medianMs: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      maxMs: sorted[sorted.length - 1]
    };
    console.log(`TAKEOVER_30_CYCLE_METRICS ${JSON.stringify(metrics)}`);
    expect(passed).toBe(30);
    expect(failed).toBe(0);
  } finally {
    await ctxA.close().catch(() => {});
    await ctxB.close().catch(() => {});
  }
});
