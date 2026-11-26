import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });

  // Step 1: capture the URL in a fresh context
  const ctx1 = await browser.newContext();
  const page1 = await ctx1.newPage();
  let cgUrl = null;
  page1.on("response", async (resp) => {
    const url = resp.url();
    if (/chessground\.js(\?v=[^&]+)?$/.test(url)) {
      cgUrl = url;
    }
  });
  await page1.goto(`${BASE_URL}/#/play`);
  await page1.waitForTimeout(3000);
  await ctx1.close();
  console.log("Captured URL:", cgUrl);

  if (!cgUrl) {
    await browser.close();
    return;
  }

  const pattern = new RegExp("^" + cgUrl.replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "$");

  // Step 2: fresh context with route interception
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();

  await page2.addInitScript(() => {
    window.__STATE_MOVE_LOG = [];
    window.__POINTER_EVENTS = [];
  });

  await page2.route(pattern, async (route) => {
    const response = await route.fetch();
    const body = await response.text();

    const startMarker = "function callUserFunction(f, ...args) {\n  if (f)\n    setTimeout(() => f(...args), 1);\n}";
    const startIdx = body.indexOf(startMarker);
    if (startIdx >= 0) {
      const endIdx = body.indexOf("\nfunction toggleOrientation", startIdx + startMarker.length);
      const replacement = `function callUserFunction(f, ...args) {
  if (!f) return;
  window.__INSTRUMENTED_CALL_USER_FUNCTION = true;
  setTimeout(() => f(...args), 1);
}`;
      const newBody = body.substring(0, startIdx) + replacement + body.substring(endIdx);
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: newBody,
      });
      console.log("Patched and fulfilled");
    } else {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: body,
      });
      console.log("Marker not found");
    }
  });

  await page2.goto(`${BASE_URL}/#/play`);
  await page2.waitForTimeout(3000);

  const instrumented = await page2.evaluate(() => window.__INSTRUMENTED_CALL_USER_FUNCTION);
  console.log("Instrumented:", instrumented);

  await ctx2.close();
  await browser.close();
})();
