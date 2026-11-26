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
  const pattern = new RegExp("^" + cgUrl.replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "$");

  await page.route(pattern, async (route) => {
    const response = await route.fetch();
    const body = await response.text();

    const startMarker = "function callUserFunction(f, ...args) {\n  if (f)\n    setTimeout(() => f(...args), 1);\n}";
    const startIdx = body.indexOf(startMarker);
    if (startIdx >= 0) {
      const endIdx = body.indexOf("\nfunction toggleOrientation", startIdx + startMarker.length);
      const replacement = `function callUserFunction(f, ...args) {
  if (!f) return;
  window.__STATE_MOVE_LOG = window.__STATE_MOVE_LOG || [];
  window.__STATE_MOVE_LOG.push({
    event: 'scheduled',
    ts: Date.now(),
    argsCount: args.length,
    args: args.map(a => typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a).slice(0, 4)
  });
  setTimeout(() => {
    window.__STATE_MOVE_LOG.push({
      event: 'executing',
      ts: Date.now()
    });
    const t0 = Date.now();
    const res = f(...args);
    window.__STATE_MOVE_LOG.push({
      event: 'completed',
      duration: Date.now() - t0,
      ts: Date.now()
    });
    return res;
  }, 1);
  console.log('PATCHED_CALL_USER_FUNCTION_RAN');
}`;
      const newBody = body.substring(0, startIdx) + replacement + body.substring(endIdx);
      console.log("Patched body length:", newBody.length);
      console.log("Has PATCHED_CALL_USER_FUNCTION_RAN:", newBody.includes("PATCHED_CALL_USER_FUNCTION_RAN"));

      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: newBody,
      });
    } else {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: body,
      });
    }
  });

  await page.on("console", msg => {
    console.log("CONSOLE:", msg.type(), msg.text());
  });

  await page.on("pageerror", err => {
    console.log("PAGE ERROR:", err.message);
  });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(5000);

  const log = await page.evaluate(() => window.__STATE_MOVE_LOG);
  console.log("STATE_MOVE_LOG:", JSON.stringify(log, null, 2));

  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-drag-test2.png" });
  await browser.close();
})();
