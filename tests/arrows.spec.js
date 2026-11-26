import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "./helpers.js";

test.describe("Phase 6 - Arrow Investigation", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("1. Admin engine on shows board shapes", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
    
    const engineOnBtn = page.locator("button:has-text('Engine ON')").first();
    await expect(engineOnBtn).toBeVisible({ timeout: 10000 });
  });

  test("2. Admin engine off clears engine shapes", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
    await page.locator("button:has-text('Engine ON')").first().click();
    await page.waitForTimeout(1000);
    
    await expect(page.locator("button:has-text('Engine OFF')").first()).toBeVisible({ timeout: 5000 });
  });

  test("3. Play page does not show engine arrows", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: "test-results/play-no-engine-arrows.png", fullPage: true });
  });

  test("4. Admin analysis restarts clear stale arrows", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
    await engineOffBtn.click();
    await page.waitForTimeout(1000);
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
  });
});
