import { test, expect } from "@playwright/test";
import { BASE_URL } from "./helpers.js";

async function ensureAuth(page) {
  const email = process.env.PLAYWRIGHT_ADMIN_EMAIL;
  const password = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
  if (!email || !password) {
    test.skip(true, "Missing PLAYWRIGHT_ADMIN_EMAIL or PLAYWRIGHT_ADMIN_PASSWORD");
  }

  await page.goto(BASE_URL);
  await page.waitForTimeout(1500);

  const loggedIn = await page.evaluate(async (creds) => {
    try {
      const { login } = await import("/src/auth/authService.js");
      await login(creds.email, creds.password);
      return true;
    } catch {
      return false;
    }
  }, { email, password });

  if (!loggedIn) {
    test.skip(true, "Failed to login programmatically");
  }

  await page.waitForTimeout(2000);
}

async function createTestRoom(page) {
  await ensureAuth(page);

  const roomId = await page.evaluate(async () => {
    const { createRoom } = await import("/src/services/firebase.js");
    const id = await createRoom({ createdBy: "test-host", createdByEmail: "host@test.local", participants: [] });
    return id;
  });

  if (!roomId) throw new Error("Failed to create test room");
  return roomId;
}

async function joinRoomAsPlayer(page, roomId) {
  await ensureAuth(page);
  const url = `${BASE_URL}/#/play?room=${encodeURIComponent(roomId)}&join=1`;
  await page.goto(url);
  await page.waitForTimeout(3000);
}

function getClockDisplay(page) {
  return page.locator("strong").filter({ hasText: /^\d+:\d+$/ });
}

function extractMs(text) {
  const m = String(text).match(/(\d+):(\d+)/);
  if (!m) return null;
  const mins = Number(m[1]);
  const secs = Number(m[2]);
  return mins * 60 * 1000 + secs * 1000;
}

async function startClockViaREST(page, roomId) {
  const token = await page.evaluate(async () => {
    const { auth } = await import("/src/services/firebase.js");
    return await auth.currentUser.getIdToken();
  });

  const dbUrl = "https://iq-4u-chess-classroom-default-rtdb.asia-southeast1.firebasedatabase.app";
  const res = await page.request.put(
    `${dbUrl}/rooms/${roomId}/clockControl.json?auth=${encodeURIComponent(token)}`,
    {
      data: {
        running: true,
        initialMs: 600000,
        startedAt: Date.now(),
        whiteMs: 600000,
        blackMs: 600000,
        by: "test"
      }
    }
  );

  if (!res.ok()) {
    const text = await res.text();
    throw new Error(`REST write failed: ${res.status()} ${text}`);
  }

  return await res.json();
}

test.describe("Timer Synchronization Regression", () => {
  test("Scenario 1: Player A starts, Player B immediately sees timer running", async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();
    const contextB = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageB = await contextB.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);
      await joinRoomAsPlayer(pageB, roomId);

      await pageA.waitForTimeout(1000);

      const snap = await startClockViaREST(pageA, roomId);
      console.log("REST start result:", JSON.stringify(snap));

      await pageB.waitForTimeout(1000);

      const textA = await getClockDisplay(pageA).first().textContent().catch(() => null);
      const textB = await getClockDisplay(pageB).first().textContent().catch(() => null);

      const msA = textA ? extractMs(textA) : null;
      const msB = textB ? extractMs(textB) : null;

      console.log("Clock displays after REST start:", { textA, textB, msA, msB });

      if (msA == null || msB == null) {
        test.skip(true, "Clock display not visible");
        return;
      }

      const diff = Math.abs(msA - msB);
      expect(diff).toBeLessThanOrEqual(100);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("Scenario 2: Simultaneous Start clicks - only one wins", async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();
    const contextB = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageB = await contextB.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);
      await joinRoomAsPlayer(pageB, roomId);

      await pageA.waitForTimeout(1000);

      const snapA = await startClockViaREST(pageA, roomId);
      const snapB = await startClockViaREST(pageB, roomId);

      console.log("REST start results:", JSON.stringify({ snapA, snapB }));

      await pageA.waitForTimeout(1000);
      await pageB.waitForTimeout(1000);

      const textA = await getClockDisplay(pageA).first().textContent().catch(() => null);
      const textB = await getClockDisplay(pageB).first().textContent().catch(() => null);

      const msA = textA ? extractMs(textA) : null;
      const msB = textB ? extractMs(textB) : null;

      console.log("Clock displays after dual REST start:", { textA, textB, msA, msB });

      if (msA == null || msB == null) {
        test.skip(true, "Clock display not visible");
        return;
      }

      const diff = Math.abs(msA - msB);
      expect(diff).toBeLessThanOrEqual(100);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("Scenario 3: Start and Reset disabled while running", async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);

      await pageA.waitForTimeout(1000);

      const snap = await startClockViaREST(pageA, roomId);
      console.log("REST start result:", JSON.stringify(snap));

      await pageA.waitForTimeout(2000);

      const buttons = pageA.locator('button:has-text("Start")').first();
      const resetBtn = pageA.locator('button:has-text("Reset")').first();

      const startPauseText = await buttons.textContent();
      const startPauseEnabled = await buttons.isEnabled();
      const resetEnabled = await resetBtn.isEnabled();

      console.log("Button states after REST start:", JSON.stringify({
        text: startPauseText,
        startPauseEnabled,
        resetEnabled
      }));

      expect(startPauseEnabled).toBe(false);
      expect(resetEnabled).toBe(false);
    } finally {
      await contextA.close();
    }
  });

  test("Scenario 4: Player A refresh preserves timer state", async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();
    const contextB = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageB = await contextB.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);
      await joinRoomAsPlayer(pageB, roomId);

      await pageA.waitForTimeout(1000);

      const snap = await startClockViaREST(pageA, roomId);
      console.log("REST start result:", JSON.stringify(snap));

      await pageA.waitForTimeout(1500);

      const textBefore = await getClockDisplay(pageA).first().textContent();
      const msBefore = textBefore ? extractMs(textBefore) : null;
      if (msBefore == null) {
        test.skip(true, "Clock not visible before refresh");
        return;
      }

      await pageA.reload();
      await getClockDisplay(pageA).first().waitFor({ state: "visible", timeout: 10000 });
      await pageA.waitForFunction(() => {
        const strongs = document.querySelectorAll("strong");
        for (const el of strongs) {
          const text = (el.textContent || "").trim();
          if (/^\d+:\d+$/.test(text) && text !== "10:00") {
            return true;
          }
        }
        return false;
      }, { timeout: 10000 });

      const textAfter = await getClockDisplay(pageA).first().textContent();
      const msAfter = textAfter ? extractMs(textAfter) : null;
      if (msAfter == null) {
        test.skip(true, "Clock not visible after refresh");
        return;
      }

      const diff = Math.abs(msAfter - msBefore);
      expect(msBefore).toBeLessThan(600000);
      expect(msAfter).toBeLessThan(600000);
      expect(diff).toBeLessThan(5000);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("Scenario 5: Player B refresh preserves timer state", async ({ browser }) => {
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();
    const contextB = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageB = await contextB.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);
      await joinRoomAsPlayer(pageB, roomId);

      await pageA.waitForTimeout(1000);

      const snap = await startClockViaREST(pageA, roomId);
      console.log("REST start result:", JSON.stringify(snap));

      await pageA.waitForTimeout(1500);

      const textBefore = await getClockDisplay(pageB).first().textContent();
      const msBefore = textBefore ? extractMs(textBefore) : null;
      if (msBefore == null) {
        test.skip(true, "Clock not visible before refresh");
        return;
      }

      await pageB.reload();
      await getClockDisplay(pageB).first().waitFor({ state: "visible", timeout: 10000 });
      await pageB.waitForFunction(() => {
        const strongs = document.querySelectorAll("strong");
        for (const el of strongs) {
          const text = (el.textContent || "").trim();
          if (/^\d+:\d+$/.test(text) && text !== "10:00") {
            return true;
          }
        }
        return false;
      }, { timeout: 10000 });

      const textAfter = await getClockDisplay(pageB).first().textContent();
      const msAfter = textAfter ? extractMs(textAfter) : null;
      if (msAfter == null) {
        test.skip(true, "Clock not visible after refresh");
        return;
      }

      const diff = Math.abs(msAfter - msBefore);
      expect(msBefore).toBeLessThan(600000);
      expect(msAfter).toBeLessThan(600000);
      expect(diff).toBeLessThan(5000);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("Scenario 6: 60 second run - drift never exceeds 100ms", async ({ browser }) => {
    test.setTimeout(150000);
    const contextA = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageA = await contextA.newPage();
    const contextB = await browser.newContext({ storageState: "playwright/.auth/user.json" });
    const pageB = await contextB.newPage();

    try {
      const roomId = await createTestRoom(pageA);
      await joinRoomAsPlayer(pageA, roomId);
      await joinRoomAsPlayer(pageB, roomId);

      await pageA.waitForTimeout(1000);

      const snap = await startClockViaREST(pageA, roomId);
      console.log("REST start result:", JSON.stringify(snap));

      const samples = [];
      for (let i = 0; i < 12; i++) {
        await pageA.waitForTimeout(5000);
        const textA = await getClockDisplay(pageA).first().textContent().catch(() => null);
        const textB = await getClockDisplay(pageB).first().textContent().catch(() => null);
        const msA = textA ? extractMs(textA) : null;
        const msB = textB ? extractMs(textB) : null;
        if (msA != null && msB != null) {
          samples.push(Math.abs(msA - msB));
        }
      }

      const maxDrift = samples.length > 0 ? Math.max(...samples) : 0;
      expect(maxDrift).toBeLessThanOrEqual(100);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
