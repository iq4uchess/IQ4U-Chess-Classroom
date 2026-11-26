import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const urls = new Set();
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/node_modules/.vite/deps/")) {
      urls.add(url);
    }
  });

  await page.goto(`${BASE_URL}/#/play`);
  await page.waitForTimeout(3000);

  console.log("Vite dep URLs:");
  for (const u of Array.from(urls).sort()) {
    console.log(u);
  }

  await browser.close();
})();
