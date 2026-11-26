import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, getAiColorSelect, getAiStartButton, getAiStopButton } from "./helpers.js";

test.describe("Maia worker cancellation (Play with AI)", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.goto(`${BASE_URL}/#/play`);
  });

  test("Stop cancels a pending Maia result before it can move the board", async ({ page }) => {
    await getAiColorSelect(page).selectOption("black");
    await getAiStartButton(page).click();

    await expect.poll(() => page.evaluate(() => window.__WORKER_COUNT || 0), { timeout: 10000 })
      .toBeGreaterThan(0);
    await getAiStopButton(page).click();
    await expect.poll(() => page.evaluate(
      () => (window.__WORKER_MESSAGES || []).some((message) => message.dir === "terminate")
    )).toBe(true);

    await page.waitForTimeout(3500);
    await expect(page.locator(".board-wrapper button[title='Available after game end']"))
      .toHaveCount(0);
  });
});
