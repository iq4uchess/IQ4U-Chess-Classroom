import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  let intercepted = false;
  await page.route("**/node_modules/.vite/deps/chessground.js*", async (route) => {
    console.log("INTERCEPTED:", route.request().url());
    intercepted = true;
    const response = await route.fetch();
    const body = await response.text();
    const patched = body + "\nconsole.log('PATCHED_CG_LOADED');\n";
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched,
    });
  });

  await page.goto(`${BASE_URL}/#/play`);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-route-test.png" });

  console.log("Intercepted:", intercepted);

  const found = await page.evaluate(() => {
    return {
      patchedLoaded: typeof console.log === "function" ? "PATCHED" : null,
      scripts: Array.from(document.querySelectorAll('script')).map(s => s.src).filter(s => s.includes('chessground'))
    };
  });
  console.log("Eval result:", found);

  await browser.close();
})();
