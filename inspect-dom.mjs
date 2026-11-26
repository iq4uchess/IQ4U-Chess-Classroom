import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

const fs = await import("fs");
const path = await import("path");

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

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
  await page.evaluate(() => undefined);
  await page.waitForSelector("button:has-text('Login')", { timeout: 15000 });
  await page.locator("button:has-text('Login')").first().click();
  await page.waitForSelector('input[type="email"]', { timeout: 5000 });
  await page.fill('input[type="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click("button:has-text('Login')");
  await page.waitForTimeout(3000);
  await page.waitForSelector("button:has-text('Logout')", { timeout: 15000 });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
  await page.waitForTimeout(2000);

  const offBtn = page.locator("button:has-text('Engine OFF')").first();
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  }

  // Wait for worker messages
  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  }, { timeout: 30000 }).catch(() => {});

  await page.waitForTimeout(1000);

  // Dump all chessground-related DOM from board containers
  const dom = await page.evaluate(() => {
    const boards = document.querySelectorAll('.cg-wrap');
    const result = [];
    boards.forEach((board, i) => {
      const svg = board.querySelector('svg');
      const arrows = svg ? Array.from(svg.querySelectorAll('g.arrows line, g.arrows path')).map(el => ({
        tag: el.tagName,
        attrs: Array.from(el.attributes).map(a => ({ name: a.name, value: a.value }))
      })) : [];
      result.push({
        boardIndex: i,
        boardHTML: board.innerHTML.substring(0, 2000),
        arrows
      });
    });

    // Also dump any global chessground instances if exposed by modules
    const scripts = Array.from(document.querySelectorAll('script'));
    const moduleScripts = scripts.map(s => s.src).filter(s => s.includes('chessground'));

    return {
      boardCount: boards.length,
      boards: result,
      moduleScripts,
      windowKeys: Object.keys(window).filter(k => k.includes('Chessground') || k.includes('engine') || k.includes('ground')).sort()
    };
  });

  const outPath = path.join(OUT_DIR, "dom-inspector.json");
  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(outPath, JSON.stringify(dom, null, 2));
  console.log(`Wrote DOM inspector to ${outPath}`);

  await page.screenshot({ path: path.join(OUT_DIR, "dom-inspector.png"), fullPage: true });

  await browser.close();
})();
