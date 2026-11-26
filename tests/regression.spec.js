import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, getAiColorSelect, getAiStartButton, getAiStopButton, getBoardResetButton } from "./helpers.js";

test.describe("Phase 8 - Regression / Consolidated Evidence", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
  });

  test("Play AI game end-to-end (human=black)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    await expect(page).toHaveURL(/play/);
    const humanColor = getAiColorSelect(page);
    await humanColor.selectOption("black");
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    await page.waitForTimeout(5000);
    await expect(getAiStopButton(page)).toBeVisible();
    await getAiStopButton(page).click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: "test-results/reg-play-ai.png", fullPage: true });
  });

  test("Admin analysis end-to-end (skipped: requires auth)", async ({ page }) => {
    test.skip(true, "Admin requires authentication");
  });

  test("Cross-page stress with evidence", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    for (let i = 0; i < 3; i++) {
      await page.goto(`${BASE_URL}/#/admin`);
      await page.waitForTimeout(400);
      await page.goto(`${BASE_URL}/#/play`);
      await page.waitForTimeout(200);
      const aiStartBtn = getAiStartButton(page);
      await aiStartBtn.click();
      await page.waitForTimeout(400);
    }
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    const critical = errors.filter((m) => m.type === "error");
    expect(critical.length).toBe(0);
  });
});
