import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  let cgUrl = null;
  page.on("response", async (resp) => {
    const url = resp.url();
    if (/chessground\.js(\?v=[^&]+)?$/.test(url) && !cgUrl) {
      cgUrl = url;
    }
  });

  await page.goto(`${BASE_URL}/#/play`);
  await page.waitForTimeout(3000);

  if (!cgUrl) {
    console.log("No chessground URL found");
    await browser.close();
    return;
  }

  const response = await page.evaluate(async (url) => {
    const resp = await fetch(url);
    const text = await resp.text();
    const idx = text.indexOf("callUserFunction");
    const snippet = text.substring(idx - 20, idx + 200);
    const lines = text.split(/\r?\n/);
    const callUserLineIdx = lines.findIndex(l => l.includes("callUserFunction"));
    const surrounding = lines.slice(Math.max(0, callUserLineIdx - 2), callUserLineIdx + 8).join("\n");
    return { snippet, surrounding, lineCount: lines.length };
  }, cgUrl);

  console.log("=== snippet ===");
  console.log(response.snippet);
  console.log("=== surrounding ===");
  console.log(response.surrounding);

  await browser.close();
})();
