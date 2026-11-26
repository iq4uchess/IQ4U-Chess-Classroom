import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(4000);

  const res = await page.evaluate(async () => {
    try {
      const mod = await import("chessground");
      const keys = Object.keys(mod);
      const has = typeof mod.Chessground;
      return { keys, has, exported: !!mod.Chessground };
    } catch (e) {
      return { error: String(e) };
    }
  });

  console.log(JSON.stringify(res, null, 2));
  await browser.close();
})();
