import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.__STATE_MOVE_LOG = [];
  });

  // First capture the URL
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
  console.log("cgUrl after first nav:", cgUrl);

  if (!cgUrl) {
    console.log("No chessground URL found, aborting");
    await browser.close();
    return;
  }

  const pattern = new RegExp("^" + cgUrl.replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "$");
  console.log("Intercept pattern:", pattern);

  await page.route(pattern, async (route) => {
    const response = await route.fetch();
    const body = await response.text();

    console.log("Original body length:", body.length);
    console.log("Contains callUserFunction:", body.includes("function callUserFunction"));
    console.log("Contains state.events.move:", body.includes("state.events.move"));

    const patched = body.replace(
      /function callUserFunction\(f, \.\.\.args\) \{\n  if \(f\)\n    setTimeout\(\(\) => f\(\.\.args\), 1\);\n\}/,
      `function callUserFunction(f, ...args) { window.__STATE_MOVE_LOG = window.__STATE_MOVE_LOG || []; }`
    );

    console.log("Patched body length:", patched.length);
    console.log("Patch changed body:", body !== patched);

    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched,
    });
  });

  console.log("Reloading page...");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  const log = await page.evaluate(() => window.__STATE_MOVE_LOG);
  console.log("STATE_MOVE_LOG:", log);

  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-patch-debug.png" });
  await browser.close();
})();
