import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, getAiColorSelect, getAiLevelSelect, getAiStartButton, getAiStopButton, getBoardResetButton } from "./helpers.js";

test.describe("Phase 1 - Play Page", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.goto(`${BASE_URL}/#/play`);
  });

  test("1. Play page loads correctly", async ({ page }) => {
    await expect(page).toHaveURL(/play/);
    await expect(page).toHaveTitle(/IQ 4U/i);
    const board = page.locator(".cg-wrap").first();
    await expect(board).toBeVisible({ timeout: 20000 });
  });

  test("2. AI Level selector changes option", async ({ page }) => {
    const levelSelect = getAiLevelSelect(page);
    if (await levelSelect.count() > 0) {
      await levelSelect.first().selectOption("10");
      await expect(levelSelect.first()).toHaveValue("10");
    }
  });

  test("3. AI game starts and Stop appears", async ({ page }) => {
    const aiStartBtn = getAiStartButton(page);
    await expect(aiStartBtn).toBeVisible({ timeout: 15000 });
    await aiStartBtn.click();
    await page.waitForTimeout(1000);
    await expect(getAiStopButton(page)).toBeVisible({ timeout: 10000 });
  });

  test("4. Board reset clears AI mode", async ({ page }) => {
    const aiStartBtn = getAiStartButton(page);
    await aiStartBtn.click();
    await page.waitForTimeout(1500);
    const resetBtn = getBoardResetButton(page);
    await resetBtn.click();
    await page.waitForTimeout(500);
    await expect(getAiStartButton(page)).toBeVisible({ timeout: 10000 });
  });

  test("5. Rapid reset + start does not crash", async ({ page }) => {
    for (let i = 0; i < 5; i++) {
      const aiStartBtn = getAiStartButton(page);
      await aiStartBtn.click();
      await page.waitForTimeout(200);
      const resetBtn = getBoardResetButton(page);
      await resetBtn.click();
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(1000);
  });
});
