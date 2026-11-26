import { chromium } from "playwright";
import fs from "fs";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("http://localhost:5173/#/play");
  await page.waitForTimeout(3000);

  const response = await page.evaluate(async () => {
    const resp = await fetch("/node_modules/.vite/deps/chessground.js?v=358d7e90");
    return await resp.text();
  });

  fs.writeFileSync(
    "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-bundle.js",
    response
  );
  console.log("Wrote bundle, length:", response.length);
  await browser.close();
})();
