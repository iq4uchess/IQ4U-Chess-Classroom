import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.route(/src\/pages\/admin\.jsx$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    console.log("First 500 chars of admin.jsx response:");
    console.log(body.substring(0, 500));
    await route.fulfill({ status: 200, body });
  });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(3000);
  await browser.close();
})();
