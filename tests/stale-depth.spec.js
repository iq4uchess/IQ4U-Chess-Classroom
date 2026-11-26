import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "./helpers.js";

test.describe("Stale Depth Investigation", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("Trace depth updates and rendered value", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 20000 });

    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }

    await engineOffBtn.click();
    await page.waitForTimeout(500);

    const mpvBtn = page.locator("button:has-text('OFF')").first();
    if (await mpvBtn.count() > 0) {
      await mpvBtn.click();
      await page.waitForTimeout(200);
    }

    await page.waitForTimeout(12000);

    const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
    const infos = msgs.filter((m) => m.dir === "in" && String(m.data).startsWith("info") && String(m.data).includes("multipv"));
    
    const depths = infos.map((m) => {
      const line = String(m.data);
      const dm = line.match(/depth (\d+)/);
      const pm = line.match(/multipv (\d+)/);
      return { depth: dm ? Number(dm[1]) : null, multipv: pm ? Number(pm[1]) : null, line };
    }).filter((d) => d.multipv === 1);

    console.log("DEPTHS:", JSON.stringify(depths.slice(-20), null, 2));

    const renderedDepths = await page.evaluate(() => {
      const els = document.querySelectorAll('[data-multipv-depth]');
      return Array.from(els).map((el) => el.textContent?.trim());
    });

    console.log("RENDERED:", JSON.stringify(renderedDepths, null, 2));

    const lastDepth = depths[depths.length - 1];
    if (lastDepth && renderedDepths.length > 0) {
      const renderedText = renderedDepths[renderedDepths.length - 1];
      const renderedDepth = renderedText ? Number(renderedText.replace("depth ", "").replace("-", "NaN")) : NaN;
      console.log("COMPARISON:", { lastDepth: lastDepth.depth, renderedDepth, match: lastDepth.depth === renderedDepth });
    }
  });
});
