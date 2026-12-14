import { expect, test } from "@playwright/test";

test("Admin fits the viewport at mobile, tablet, and desktop widths", async ({ page }) => {
  await page.goto("/#/admin");
  await expect(page.getByText("Admin - Teacher Panel")).toBeVisible();
  await expect(page.locator(".compact-card")).toHaveCount(1);

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction((expectedWidth) => document.documentElement.scrollWidth <= expectedWidth, width, { timeout: 3_000 });
    const widths = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    expect(widths.document, `document overflow at ${width}px: ${JSON.stringify(widths)}`).toBeLessThanOrEqual(width);
    expect(widths.body, `body overflow at ${width}px: ${JSON.stringify(widths)}`).toBeLessThanOrEqual(width);
  }

  await page.setViewportSize({ width: 375, height: 900 });
  const boardCount = page.getByTestId("admin-board-count");
  await boardCount.fill("12");
  await boardCount.press("Enter");
  await expect(page.locator(".compact-card")).toHaveCount(12);

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction((expectedWidth) => document.documentElement.scrollWidth <= expectedWidth, width, { timeout: 3_000 });
    const widths = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    expect(widths.document, `12-board document overflow at ${width}px: ${JSON.stringify(widths)}`).toBeLessThanOrEqual(width);
    expect(widths.body, `12-board body overflow at ${width}px: ${JSON.stringify(widths)}`).toBeLessThanOrEqual(width);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("button", { name: "Grid" })).toBeVisible();
  await expect(page.getByRole("button", { name: "List" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate link" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible();
});
