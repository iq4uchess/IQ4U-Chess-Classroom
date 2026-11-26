import { test, expect } from "@playwright/test";

const BASE_URL = "http://localhost:5173";

test.describe("Flip Board Regression", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    const cgWrap = page.locator(".cg-wrap").first();
    await expect(cgWrap).toBeVisible({ timeout: 20000 });
  });

  test("Flip button toggles board orientation", async ({ page }) => {
    const cgWrap = page.locator(".cg-wrap").first();
    await expect(cgWrap).toBeVisible({ timeout: 20000 });

    async function getOrientation() {
      const cls = await cgWrap.getAttribute("class") || "";
      if (cls.includes("orientation-black")) return "black";
      if (cls.includes("orientation-white")) return "white";
      return cls;
    }

    const before = await getOrientation();
    console.log("Orientation before flip:", before);

    await page.locator("button:has-text('Flip')").first().click();
    await page.waitForTimeout(500);

    const after = await getOrientation();
    console.log("Orientation after flip:", after);

    expect(after).not.toBe(before);
  });
});
