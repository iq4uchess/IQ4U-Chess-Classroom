import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.__STATE_MOVE_LOG = [];
    window.__POINTER_EVENTS = [];
  });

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
    console.log("startIdx:", startIdx);
    if (startIdx >= 0) {
      const endMarker = "\nfunction toggleOrientation";
      const endIdx = body.indexOf(endMarker, startIdx + startMarker.length);
      console.log("endIdx:", endIdx);
      const originalBlock = body.substring(startIdx, endIdx);
      console.log("original block length:", originalBlock.length);
      console.log("original block:", JSON.stringify(originalBlock));

      const replacement = `function callUserFunction(f, ...args) {
  if (!f) return;
  window.__INSTRUMENTED_CALL_USER_FUNCTION = true;
  const isMove = f === state.events.move;
  const fnName = isMove ? 'state.events.move' : 'other';
  window.__STATE_MOVE_LOG = window.__STATE_MOVE_LOG || [];
  window.__STATE_MOVE_LOG.push({
    event: 'scheduled',
    fn: fnName,
    ts: Date.now(),
    stack: (new Error().stack || '').split('\\n').slice(0, 12).join('\\n')
  });
  if (isMove) {
    const __orig = f;
    const __args = args;
    setTimeout(() => {
      window.__STATE_MOVE_LOG.push({
        event: 'executing',
        fn: 'state.events.move',
        ts: Date.now(),
        stack: (new Error().stack || '').split('\\n').slice(0, 10).join('\\n')
      });
      const t0 = Date.now();
      const __res = __orig(...__args);
      window.__STATE_MOVE_LOG.push({
        event: 'completed',
        fn: 'state.events.move',
        duration: Date.now() - t0,
        ts: Date.now(),
        stack: (new Error().stack || '').split('\\n').slice(0, 8).join('\\n')
      });
      return __res;
    }, 1);
    return;
  }
  setTimeout(() => f(...args), 1);
}`;

      const newBody = body.substring(0, startIdx) + replacement + body.substring(endIdx);
      console.log("newBody has replacement:", newBody.includes("INSTRUMENTED"));

      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: newBody,
      });
      console.log("Route fulfilled with patched body");
    } else {
      console.log("Marker not found, fulfilling original");
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: body,
      });
    }
  });

  console.log("Reloading...");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  console.log("Checking instrumentation...");
  const check = await page.evaluate(() => {
    return typeof window.__INSTRUMENTED_CALL_USER_FUNCTION !== "undefined";
  });
  console.log("Instrumented:", check);

  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\cg-patch-debug3.png" });
  await browser.close();
})();
