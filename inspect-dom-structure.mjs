import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.__WORKER_MESSAGES = [];
    const OrigWorker = window.Worker;
    window.Worker = function WorkerProxy(url, opts) {
      const worker = new OrigWorker(url, opts);
      const origPost = worker.postMessage.bind(worker);
      const origTerminate = worker.terminate.bind(worker);
      worker.postMessage = function (msg) {
        window.__WORKER_MESSAGES.push({ dir: "out", data: String(msg), ts: Date.now() });
        return origPost(msg);
      };
      worker.terminate = function () {
        window.__WORKER_MESSAGES.push({ dir: "terminate", ts: Date.now() });
        return origTerminate();
      };
      worker.addEventListener("message", (e) => {
        window.__WORKER_MESSAGES.push({ dir: "in", data: String(e.data), ts: Date.now() });
      });
      return worker;
    };
  });

  await page.goto(`${BASE_URL}/`);
  await page.waitForSelector("button:has-text('Login')", { timeout: 15000 });
  await page.locator("button:has-text('Login')").first().click();
  await page.waitForSelector('input[type="email"]', { timeout: 5000 });
  await page.fill('input[type="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click("button:has-text('Login')");
  await page.waitForTimeout(3000);
  await page.waitForSelector("button:has-text('Logout')", { timeout: 15000 });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(5000);

  const firstSelect = page.locator("select").first();
  await firstSelect.selectOption("room:grcb4mo0");
  await page.waitForTimeout(4000);

  // Inspect DOM structure of cg-wrap before engine on
  const domBefore = await page.evaluate(() => {
    const wraps = Array.from(document.querySelectorAll('.cg-wrap'));
    return wraps.map((wrap, idx) => {
      const children = Array.from(wrap.children).map(c => c.tagName + (c.className ? '.' + c.className : ''));
      const canvasCount = wrap.querySelectorAll('canvas').length;
      const svgCount = wrap.querySelectorAll('svg').length;
      return { idx, childCount: wrap.children.length, children: children.slice(0, 20), canvasCount, svgCount };
    });
  });
  console.log("DOM before engine on:", JSON.stringify(domBefore, null, 2));

  // Turn engine ON
  const offBtn = page.locator("button:has-text('Engine OFF')").first();
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  }

  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove") && !String(m.data).includes("(none)"));
  }, { timeout: 30000 }).catch(() => {});

  await page.waitForTimeout(2000);

  const domAfter = await page.evaluate(() => {
    const wraps = Array.from(document.querySelectorAll('.cg-wrap'));
    return wraps.map((wrap, idx) => {
      const children = Array.from(wrap.children).map(c => c.tagName + (c.className ? '.' + c.className : ''));
      const canvasCount = wrap.querySelectorAll('canvas').length;
      const svgCount = wrap.querySelectorAll('svg').length;
      const svgArrows = wrap.querySelectorAll('svg g.arrows').length;
      return { idx, childCount: wrap.children.length, children: children.slice(0, 20), canvasCount, svgCount, svgArrows };
    });
  });
  console.log("DOM after engine on:", JSON.stringify(domAfter, null, 2));

  await page.screenshot({ path: path.join(OUT_DIR, "dom-structure.png"), fullPage: true });
  await browser.close();
})();
