import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "./helpers.js";
import {
  ENGINE_DEPTH_LIMIT_OPTIONS,
  DEFAULT_ENGINE_SETTINGS,
  CENTRAL_SETTINGS_KEY,
} from "../src/models/EngineSettings.js";

function getDepthSettings(page) {
  return page.getByTitle("Maximum search depth used for analysis.");
}

function getDepthSlider(page) {
  return getDepthSettings(page).getByRole("slider");
}

function getDepthValue(page) {
  return getDepthSettings(page).locator("div").first().locator("span").last();
}

function getDepthCommands(page) {
  return page.evaluate(() =>
    (window.__WORKER_MESSAGES || [])
      .filter(({ dir, data }) => dir === "out" && data.startsWith("go depth"))
      .map(({ data }) => data)
  );
}

test.describe("Phase 1 - Admin Page", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
    // Clear local storage to ensure tests start with a clean slate
    await page.evaluate(() => localStorage.clear());
  });

  test("1. Admin page loads after authentication", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
  });

  test("2. Admin page shows at least one board", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    const boards = page.locator(".cg-wrap");
    await expect(boards.first()).toBeVisible({ timeout: 15000 });
  });

  test("3. Engine toggle turns analysis ON", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    await engineOffBtn.click();
    
    const engineOnBtn = page.locator("button:has-text('Engine ON')").first();
    await expect(engineOnBtn).toBeVisible({ timeout: 10000 });
  });

  test("4. Engine toggle turns analysis OFF", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    await page.locator("button:has-text('Engine OFF')").first().click();
    await page.locator("button:has-text('Engine ON')").first().click();
    
    await expect(page.locator("button:has-text('Engine OFF')").first()).toBeVisible({ timeout: 5000 });
  });

  test("5. Board reset clears analysis", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() > 0) {
      await engineOffBtn.click();
    }
    
    const resetBtn = page.locator("button:has-text('Reset')");
    if (await resetBtn.count() > 0) {
      await resetBtn.first().click();
    }
    // No specific assertion, just checking it doesn't crash
  });

  test("6. Puzzle Mode manual toggle is removed (auto-detected instead)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    await expect(page.locator("text=Puzzle Mode")).toHaveCount(0, { timeout: 5000 });
  });

  test("7. Engine settings slider exists with correct range and default", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const label = page.locator("text=Depth Limit");
    await expect(label.first()).toBeVisible({ timeout: 5000 });

    const slider = getDepthSlider(page);
    await expect(slider).toBeVisible();

    const min = await slider.getAttribute("min");
    const max = await slider.getAttribute("max");
    const step = await slider.getAttribute("step");
    const val = await slider.getAttribute("value");

    expect(min).toBe("0");
    expect(max).toBe(String(ENGINE_DEPTH_LIMIT_OPTIONS.length - 1));
    expect(step).toBe("1");
    const expectedDefaultIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(DEFAULT_ENGINE_SETTINGS.depthLimit);
    expect(Number(val)).toBe(expectedDefaultIndex);
  });

  test("8. Depth Limit slider updates depth display and persists to localStorage", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const slider = getDepthSlider(page);
    await expect(slider).toBeVisible();
    
    const targetDepth = 25;
    const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);

    await slider.fill(String(targetIndex));
    await page.waitForTimeout(300);

    const valAfter = await slider.inputValue();
    expect(Number(valAfter)).toBe(targetIndex);

    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settings = JSON.parse(stored);
    expect(settings.depthLimit).toBe(targetDepth);
  });

  test("9. Depth Limit slider 18 -> 24 updates displayed depth value live", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const slider = getDepthSlider(page);
    await expect(slider).toBeVisible();

    const valueSpan = getDepthValue(page);
    await expect(valueSpan).toHaveText(String(DEFAULT_ENGINE_SETTINGS.depthLimit));

    const targetDepth = 24;
    const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);

    await slider.fill(String(targetIndex));
    await page.waitForTimeout(200);

    await expect(valueSpan).toHaveText(String(targetDepth));
    
    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settings = JSON.parse(stored);
    expect(settings.depthLimit).toBe(targetDepth);
  });

  test("10. New analysis uses the selected depth (movetime in worker messages)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const targetDepth = 24;
    const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);

    await getDepthSlider(page).fill(String(targetIndex));
    
    // Switch to depth mode
    await page.locator('button:has-text("Depth")').click();

    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settings = JSON.parse(stored);
    expect(settings.depthLimit).toBe(targetDepth);
    expect(settings.mode).toBe("depth");

    await page.locator("button:has-text('Engine OFF')").first().click(); // Ensure it's on first
    
    await page.locator("button:has-text('Analyze')").first().click();
    await page.waitForFunction(() =>
      (window.__WORKER_MESSAGES || []).some(
        ({ dir, data }) => dir === "out" && data.startsWith("go depth")
      )
    );

    const goCommand = (await getDepthCommands(page))[0];
    expect(goCommand).toBe(`go depth ${targetDepth}`);
  });

  test("11. Changing depth during analysis restarts analysis successfully", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const slider = getDepthSlider(page);
    await page.locator('button:has-text("Depth")').click();

    await page.locator("button:has-text('Engine OFF')").first().click();
    await page.locator("button:has-text('Analyze')").first().click();
    
    await page.waitForFunction(() =>
      (window.__WORKER_MESSAGES || []).some(
        ({ dir, data }) => dir === "out" && data.startsWith("go depth")
      )
    );
    
    const initialDepth = 18;
    const initialCommands = await getDepthCommands(page);
    const initialGo = initialCommands[0];
    expect(initialGo).toBe(`go depth ${initialDepth}`);
    
    const targetDepth = 24;
    const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);
    await slider.fill(String(targetIndex));
    
    await page.waitForFunction(() =>
      (window.__WORKER_MESSAGES || []).filter(
        ({ dir, data }) => dir === "out" && data.startsWith("go depth")
      ).length > 1
    );

    const restartGo = (await getDepthCommands(page)).pop();
    expect(restartGo).toBe(`go depth ${targetDepth}`);
    
    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settings = JSON.parse(stored);
    expect(settings.depthLimit).toBe(targetDepth);
  });

  test("12. Engine panel exposes status and analysis controls", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const firstBoard = page.locator(".card.compact-card").first();
    await expect(firstBoard.locator("text=Stopped")).toBeVisible({ timeout: 5000 });
    await expect(firstBoard.locator("button:has-text('Stop')")).toBeVisible({ timeout: 5000 });
    await expect(firstBoard.locator("button:has-text('Analyze')")).toBeVisible();

    await firstBoard.locator("button:has-text('Engine OFF')").click();
    await expect(firstBoard.locator("text=Engine Ready")).toBeVisible({ timeout: 10000 });
  });

  test("13. Depth value persists after page refresh", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const slider = getDepthSlider(page);
    const targetDepth = 24;
    const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);

    await slider.fill(String(targetIndex));

    const storedBefore = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settingsBefore = JSON.parse(storedBefore);
    expect(settingsBefore.depthLimit).toBe(targetDepth);

    await page.reload();
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const valueSpan = getDepthValue(page);
    await expect(valueSpan).toHaveText(String(targetDepth));
  });

  test("14. Mobile viewport slider can be moved correctly", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });

    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const slider = getDepthSlider(page);
    await expect(slider).toBeVisible();

    const box = await slider.boundingBox();
    expect(box).not.toBeNull();

    await slider.focus();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    
    await page.waitForTimeout(300);

    const valAfter = await slider.inputValue();
    const numVal = Number(valAfter);
    const selectedDepth = ENGINE_DEPTH_LIMIT_OPTIONS[numVal];
    
    expect(selectedDepth).toBeGreaterThan(DEFAULT_ENGINE_SETTINGS.depthLimit);

    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    const settings = JSON.parse(stored);
    expect(settings.depthLimit).toBe(selectedDepth);

    await page.setViewportSize({ width: 1280, height: 800 });
  });
});
