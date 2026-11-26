import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.route(/src\/pages\/admin\.jsx$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    // Write full source to file for inspection
    const fs = await import("fs");
    await fs.promises.writeFile("C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\admin-transformed.js", body);
    await route.fulfill({ status: 200, body });
  });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(3000);
  await browser.close();
})();
