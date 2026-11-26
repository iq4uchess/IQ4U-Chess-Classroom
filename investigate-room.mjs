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
    window.__AUTO_SHAPES_LOG = [];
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
    const OrigChessground = window.Chessground;
    window.Chessground = function ChessgroundProxy(el, config) {
      const g = OrigChessground(el, config);
      try {
        const origSetAutoShapes = g.setAutoShapes.bind(g);
        g.setAutoShapes = function (shapes) {
          window.__AUTO_SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
          return origSetAutoShapes(shapes);
        };
      } catch {}
      return g;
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

  // Select room
  const firstSelect = page.locator("select").first();
  await firstSelect.selectOption("room:grcb4mo0");
  console.log("Selected room: arjun vs afsal");
  await page.waitForTimeout(4000);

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

  const data = await page.evaluate(() => {
    return {
      workerMessages: window.__WORKER_MESSAGES,
      autoShapesLog: window.__AUTO_SHAPES_LOG
    };
  });

  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "room-investigation.json"), JSON.stringify(data, null, 2));
  console.log("Wrote room-investigation.json with", data.workerMessages.length, "worker messages and", data.autoShapesLog.length, "autoShapes updates");

  const bm = data.workerMessages.find(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  console.log("Bestmove:", bm ? String(bm.data) : "NONE");

  await page.screenshot({ path: path.join(OUT_DIR, "room-admin.png"), fullPage: true });
  await browser.close();
})();
