import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  installAuthHook,
  getAiColorSelect,
  getAiLevelSelect,
  getAiStartButton,
  getAiStopButton,
  getBoardResetButton
} from "./helpers.js";

test.describe("Maia worker (Play with AI)", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.goto(`${BASE_URL}/#/play`);
  });

  const startAiAsBlack = async (page) => {
    await getAiColorSelect(page).selectOption("black");
    await getAiStartButton(page).click();
  };

  const waitForMaiaMove = async (page) => {
    await expect(page.getByText("Your turn (black)")).toBeVisible({ timeout: 30000 });
    await expect(page.locator(".board-wrapper button[title='Available after game end']").first())
      .toBeVisible({ timeout: 10000 });
  };

  test("starts Maia and plays a move without invoking Stockfish", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);

    const workerCount = await page.evaluate(() => window.__WORKER_COUNT || 0);
    const stockfishLogs = await page.evaluate(() => window.__engineLogs || []);
    expect(workerCount).toBeGreaterThan(0);
    expect(stockfishLogs).toHaveLength(0);
  });

  test("stopping Play with AI terminates the Maia worker", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
    await getAiStopButton(page).click();

    await expect.poll(() => page.evaluate(
      () => (window.__WORKER_MESSAGES || []).some((message) => message.dir === "terminate")
    )).toBe(true);
  });

  test("shows Maia level and Elo labels", async ({ page }) => {
    const levelSelect = getAiLevelSelect(page);
    await expect(levelSelect.locator("option")).toHaveCount(11);
    await expect(levelSelect.locator("option[value='0']")).toHaveText("Level 0 – 1100");
    await expect(levelSelect.locator("option[value='10']")).toHaveText("Level 10 – 2100");
    await levelSelect.selectOption("10");
    await expect(levelSelect).toHaveValue("10");
  });

  test("restarts Maia after Reset without stale move application", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
    await getBoardResetButton(page).click();
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
  });

  test("rapid Start and Stop does not emit uncaught errors", async ({ page }) => {
    for (let i = 0; i < 3; i++) {
      await getAiStartButton(page).click();
      await page.waitForTimeout(350);
      await getAiStopButton(page).click();
    }
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    expect(errors.filter((message) => message.type === "error")).toHaveLength(0);
  });
});
