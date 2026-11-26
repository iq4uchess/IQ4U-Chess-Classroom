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

  // Patch chessground module response
  await page.route(/node_modules\/\.vite\/deps\/chessground\.js\?v=9b4e5b96$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const patched = body + "\nwindow.__Chessground = Chessground;\n";
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched
    });
  });

  await page.addInitScript(() => {
    window.__WORKER_MESSAGES = [];
    window.__AUTO_SHAPES_LOG = [];
    window.__SET_SHAPES_LOG = [];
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

    const patchChessground = () => {
      if (window.__ChessgroundPatched) return;
      const Cg = window.__Chessground;
      if (typeof Cg !== "function") return;
      window.__ChessgroundPatched = true;
      const Wrapped = function (el, config) {
        const g = new Cg(el, config);
        try {
          const origSetAutoShapes = g.setAutoShapes.bind(g);
          g.setAutoShapes = function (shapes) {
            window.__AUTO_SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
            return origSetAutoShapes(shapes);
          };
          const origSet = g.set.bind(g);
          g.set = function (opts) {
            const res = origSet(opts);
            if (opts && typeof opts === "object" && ('drawable' in opts || 'autoShapes' in opts)) {
              window.__SET_SHAPES_LOG.push({ opts: JSON.parse(JSON.stringify(opts)), ts: Date.now() });
            }
            return res;
          };
        } catch {}
        return g;
      };
      window.Chessground = Wrapped;
      // Also patch instances by proxying the already-created ones? We can't easily.
    };

    window.__cgPatchInterval = setInterval(patchChessground, 50);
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

  // Stop patching interval to save resources
  await page.evaluate(() => clearInterval(window.__cgPatchInterval));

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
      setShapesLog: window.__SET_SHAPES_LOG,
      chessgroundPatched: !!window.__ChessgroundPatched,
      hasChessground: typeof window.Chessground === "function"
    };
  });

  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "patched-investigation.json"), JSON.stringify(data, null, 2));
  console.log("Patched investigation:");
  console.log("  chessgroundPatched:", data.chessgroundPatched);
  console.log("  autoShapesLog length:", data.autoShapesLog.length);
  console.log("  setShapesLog length:", data.setShapesLog.length);
  console.log("  workerMessages:", data.workerMessages.length);
  await page.screenshot({ path: path.join(OUT_DIR, "patched-admin.png"), fullPage: true });
  await browser.close();
})();
