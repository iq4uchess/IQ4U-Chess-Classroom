import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`${BASE_URL}/`);
  await page.waitForTimeout(3000);
  console.log("Title:", await page.title());
  console.log("Content snippet:", await page.content().then(c => c.substring(0, 2000)));
  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\home.png", fullPage: true });
  await browser.close();
})();
