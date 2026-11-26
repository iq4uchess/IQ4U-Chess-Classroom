import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const urls = [];
  page.on("request", req => urls.push(req.url()));

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(3000);

  const adminUrls = urls.filter(u => u.includes('admin'));
  const srcUrls = urls.filter(u => u.includes('/src/'));
  console.log("Admin URLs:", adminUrls);
  console.log("Src URLs sample:", srcUrls.slice(0, 10));
  await browser.close();
})();
