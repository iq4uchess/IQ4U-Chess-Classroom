import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, getAiColorSelect, getAiStartButton, getAiStopButton, getAiLevelSelect, getBoardResetButton } from "./helpers.js";

test.describe("Phase 4 - Race Conditions", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
  });

  test("1. Rapid board reset + AI start/stop does not emit uncaught errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    for (let i = 0; i < 6; i++) {
      const aiStartBtn = getAiStartButton(page);
      await aiStartBtn.click();
      await page.waitForTimeout(100);
      const resetBtn = getBoardResetButton(page);
      await resetBtn.click();
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(1000);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error" && m.args.some((a) => a.includes("Uncaught") || a.includes("TypeError") || a.includes("Error")));
    expect(critical.length).toBe(0);
  });

  test("2. Rapid AI level changes do not emit uncaught errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const humanColor = getAiColorSelect(page);
    await humanColor.selectOption("black");
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    const levelSelect = getAiLevelSelect(page);
    if (await levelSelect.count() === 0) {
      test.skip(true, "Level select not found");
      return;
    }
    for (let i = 0; i < 8; i++) {
      await levelSelect.first().selectOption(String(i));
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(500);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });

  test("3. Rapid page switching does not emit uncaught errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const routes = ["/#/play", "/#/admin", "/#/tactics", "/#/play"];
    for (const route of routes) {
      await page.goto(`${BASE_URL}${route}`);
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(1000);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });

  test("4. Rapid board clicks during AI thinking do not emit uncaught errors", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    await page.waitForTimeout(500);
    const humanColor = getAiColorSelect(page);
    await humanColor.selectOption("black");
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    await page.waitForTimeout(2000);
    const boardEl = page.locator(".cg-wrap").first();
    if (await boardEl.count() === 0) {
      test.skip(true, "Board not visible");
      return;
    }
    for (let i = 0; i < 5; i++) {
      await boardEl.click({ position: { x: 200 + (i % 4) * 50, y: 250 + (i % 3) * 50 } });
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(1500);
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });

  test("5. Rapid admin engine toggle does not emit errors (skip: admin requires auth)", async ({ page }) => {
    test.skip(true, "Admin page requires authentication");
  });
});
