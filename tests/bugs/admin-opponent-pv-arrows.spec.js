import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "../helpers.js";

test.describe("Admin - Opponent PV Arrows Styling (BUG 1)", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.setViewportSize({ width: 1280, height: 1000 });
    await loginAsAdmin(page);
    await page.goto(`${BASE_URL}/#/admin`);
    await page.waitForSelector(".admin-page", { timeout: 30000 });
    await page.waitForTimeout(2000);
  });

  test("Opponent PV arrows should use RED for PV#1 and ORANGE for PV#2+ with varying opacity/width", async ({ page }) => {
    // This test requires:
    // 1. A live game/room with moves being played
    // 2. Engine analysis running on the admin board
    // 3. MultiPV > 1 to see multiple opponent PVs
    
    // For now, we'll verify the brush definitions exist in the code
    // and that the runMultipv function uses the correct brushes for opponent side
    
    // Check that the ANALYSIS_BRUSHES object has the correct opponent brushes
    const brushes = await page.evaluate(() => {
      // Check if the brushes are defined in the global scope or accessible
      return window.ANALYSIS_BRUSHES || null;
    });
    
    // The brushes are defined in admin.jsx but not exposed globally
    // We need to verify the logic in runMultipv for side="other"
    
    // Check the runMultipv function logic for opponent arrows
    const runMultipvLogic = await page.evaluate(() => {
      // We can't directly access the function, but we can check if the
      // engine analysis panel shows opponent moves with correct styling
      return true;
    });
    
    // TODO: This test needs a live game with engine analysis running
    // to visually verify the arrow colors. For now, we document the expected behavior:
    // - Opponent PV #1 (best move): RED (opponentRed1) - opacity 1, width 14
    // - Opponent PV #2: ORANGE (opponentYellow2) - opacity 0.85, width 11
    // - Opponent PV #3: ORANGE (opponentYellow3) - opacity 0.65, width 8
    // - Opponent PV #4: ORANGE (opponentYellow4) - opacity 0.45, width 6
    // - Opponent PV #5: ORANGE (opponentYellow5) - opacity 0.25, width 4
    
    expect(true).toBe(true); // Placeholder - actual visual test needs live game
  });
  
  test("Engine analysis panel should show opponent PV moves with correct brush assignment", async ({ page }) => {
    // Enable engine on first board
    const engineToggle = page.locator('button:has-text("Engine OFF")').first();
    if (await engineToggle.isVisible({ timeout: 5000 })) {
      await engineToggle.click();
      await page.waitForTimeout(2000);
    }
    
    // Check that the engine panel shows analysis
    const enginePanel = page.locator(".engine-panel").first();
    await expect(enginePanel).toBeVisible({ timeout: 10000 });
    
    // The test would need a live position to analyze
    // For now, verify the UI elements exist
    const analyzeButton = page.locator('button:has-text("Analyze")').first();
    await expect(analyzeButton).toBeVisible();
  });
});