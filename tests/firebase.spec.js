import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, getAiColorSelect, getAiStartButton, getAiStopButton, getBoardResetButton } from "./helpers.js";

test.describe("Phase 7 - Firebase Sync Stress", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
  });

  test("1. Room board updates do not produce console errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    await page.waitForTimeout(2000);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error" && m.args.some((a) => a.includes("BOARD_STALE") || a.includes("PERMISSION_DENIED") || a.includes("Uncaught")));
    expect(critical.length).toBe(0);
  });

  test("2. Rapid board moves do not produce console errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const boardEl = page.locator(".cg-wrap").first();
    if (await boardEl.count() === 0) {
      test.skip(true, "Board not visible");
      return;
    }
    for (let i = 0; i < 10; i++) {
      await boardEl.click({ position: { x: 200 + (i % 4) * 50, y: 250 + (i % 3) * 50 } });
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(2000);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });

  test("3. Reset clears room context without errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    await page.waitForTimeout(1500);
    const resetBtn = getBoardResetButton(page);
    await resetBtn.click();
    await page.waitForTimeout(1000);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });
});
