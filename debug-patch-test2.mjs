import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.__STATE_MOVE_LOG = [];
  });

  let cgUrl = null;
  page.on("response", async (resp) => {
    const url = resp.url();
    if (/chessground\.js(\?v=[^&]+)?$/.test(url) && !cgUrl) {
      cgUrl = url;
      console.log("Found chessground URL:", url);
    }
  });

  await page.goto(`${BASE_URL}/#/play`);
  await page.waitForTimeout(3000);

  if (!cgUrl) {
    console.log("No chessground URL found");
    await browser.close();
    return;
  }

  const pattern = new RegExp("^" + cgUrl.replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "$");

  await page.route(pattern, async (route) => {
    const response = await route.fetch();
    const body = await response.text();

    const exactMatch = body.match(/function callUserFunction[\s\S]*?setTimeout\(\(\) => f\(\.\.args\), 1\);/);
    console.log("Exact match found:", !!exactMatch);
    if (exactMatch) {
      console.log("Matched text:", JSON.stringify(exactMatch[0]));
    }

    const flexibleRegex = /function callUserFunction\(f, \.\.\.args\)\s*\{[\s\S]*?setTimeout\(\(\) => f\(\.\.args\), 1\);\s*\}/;
    console.log("Flexible regex matches:", flexibleRegex.test(body));

    const patched = body.replace(
      flexibleRegex,
      `function callUserFunction(f, ...args) { window.__INSTRUMENTED_CALL_USER_FUNCTION = true; }`
    );

    console.log("Patched body length:", patched.length);
    console.log("Patch changed body:", body !== patched);

    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched,
    });
  });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  const instrumented = await page.evaluate(() => window.__INSTRUMENTED_CALL_USER_FUNCTION);
  console.log("INSTRUMENTED_CALL_USER_FUNCTION:", instrumented);

  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-patch-debug2.png" });
  await browser.close();
})();
