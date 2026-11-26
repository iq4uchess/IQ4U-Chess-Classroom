import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(5000);

  const result = await page.evaluate(() => {
    const has = typeof window.Chessground;
    if (has !== "function") return { has, missing: true };
    return {
      has,
      missing: false,
      keys: Object.keys(window.Chessground),
      protoKeys: Object.getOwnPropertyNames(window.Chessground.prototype || {}).slice(0, 20)
    };
  });

  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})();
