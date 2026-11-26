import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const urls = [];
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("chessground") || url.includes(".vite")) {
      urls.push(url);
    }
  });

  await page.goto(`${BASE_URL}/#/play`);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-url-debug.png" });

  console.log("Chessground-related URLs:");
  for (const u of urls) {
    console.log(u);
  }

  await browser.close();
})();
