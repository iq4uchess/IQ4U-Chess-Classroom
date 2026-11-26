import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

const WRAPPER = `
const __origChessground = Chessground;
function __wrappedChessground(element, config) {
  const g = new __origChessground(element, config);
  try {
    const origSetAutoShapes = g.setAutoShapes.bind(g);
    g.setAutoShapes = function(shapes) {
      window.__AUTO_SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
      return origSetAutoShapes(shapes);
    };
  } catch {}
  return g;
}
export { __wrappedChessground as Chessground, initModule };
`;

const ADMIN_PATCH = `
import.meta.hot = {};
`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.route(/node_modules\/\.vite\/deps\/chessground\.js\?v=9b4e5b96$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: body.replace(/export\s*\{\s*Chessground\s*,\s*initModule\s*\};/, WRAPPER)
    });
  });

  await page.route(/src\/pages\/admin\.jsx$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: ADMIN_PATCH + body
    });
  });

  await page.addInitScript(() => {
    window.__WORKER_MESSAGES = [];
    window.__AUTO_SHAPES_LOG = [];
    window.__PARSE_PV_LOG = [];
    window.__SET_BOARD_SHAPES_LOG = [];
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
      autoShapesLog: window.__AUTO_SHAPES_LOG,
      parsePvLog: window.__PARSE_PV_LOG,
      setBoardShapesLog: window.__SET_BOARD_SHAPES_LOG,
    };
  });

  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "patched-admin-final.json"), JSON.stringify(data, null, 2));
  console.log("parsePvLog length:", data.parsePvLog.length);
  console.log("setBoardShapesLog length:", data.setBoardShapesLog.length);
  console.log("autoShapesLog length:", data.autoShapesLog.length);
  console.log("workerMessages:", data.workerMessages.length);

  // Show last 10 parsePvLog entries
  for (const entry of data.parsePvLog.slice(-10)) {
    console.log("parsePv:", JSON.stringify(entry));
  }

  await page.screenshot({ path: path.join(OUT_DIR, "patched-admin-final.png"), fullPage: true });
  await browser.close();
})();
