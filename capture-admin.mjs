import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  let capturedUrl = null;
  let capturedBody = null;

  await page.route(/src\/pages\/admin\.jsx$/, async (route) => {
    capturedUrl = route.request().url();
    const response = await route.fetch();
    capturedBody = await response.text();
    await route.fulfill({ status: 200, body: capturedBody });
  });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(3000);

  console.log("Captured URL:", capturedUrl);
  console.log("Body length:", capturedBody.length);
  console.log("First 100 chars:", capturedBody.substring(0, 100));
  await browser.close();
})();
