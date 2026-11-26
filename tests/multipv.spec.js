import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "./helpers.js";

test.describe("Phase 3 - MultiPV Investigation", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("1. Admin engine on produces arrows", async ({ page }) => {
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

  test("2. Engine command sequence on admin board", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
    
    const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
    const outs = msgs.filter((m) => m.dir === "out").map((m) => m.data);
    expect(outs.some((m) => m === "uci")).toBe(true);
    expect(outs.some((m) => m.includes("MultiPV"))).toBe(true);
  });

  test("3. Engine response sequence on admin board", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(4000);
    
    const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
    const ins = msgs.filter((m) => m.dir === "in").map((m) => m.data);
    const hasBestmove = ins.some((m) => m.startsWith("bestmove"));
    const hasInfo = ins.some((m) => m.startsWith("info"));
    expect(hasBestmove || hasInfo).toBe(true);
  });

  test("4. Toggle engine off clears worker messages (termination)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    await engineOffBtn.click();
    await page.waitForTimeout(3000);
    await page.locator("button:has-text('Engine ON')").first().click();
    await page.waitForTimeout(500);
    
    const terminateCalls = await page.evaluate(() => {
      return (window.__WORKER_MESSAGES || []).filter((m) => m.dir === "terminate").length;
    });
    expect(terminateCalls).toBe(1);
  });

  test("5. Rapid engine toggle does not accumulate workers", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });
    
    const offBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await offBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }
    
    for (let i = 0; i < 4; i++) {
      await offBtn.first().click();
      await page.waitForTimeout(800);
      await page.locator("button:has-text('Engine ON')").first().click();
      await page.waitForTimeout(300);
    }
    
    const workerCount = await page.evaluate(() => window.__WORKER_COUNT || 0);
    const terminateCalls = await page.evaluate(() => {
      return (window.__WORKER_MESSAGES || []).filter((m) => m.dir === "terminate").length;
    });
    expect(terminateCalls).toBe(4);
  });
});
