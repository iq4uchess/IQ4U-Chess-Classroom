import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const logs = [];
  page.on("console", msg => logs.push(`${msg.type()}: ${msg.text()}`));
  page.on("pageerror", err => logs.push(`pageerror: ${err.message}`));

  await page.addInitScript(() => {
    window.__AUTO_SHAPES_LOG = [];
    window.__ENGINE_SHAPES_LOG = [];
    window.__COMBINED_SHAPES_LOG = [];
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

    const OrigChessground = window.Chessground;
    window.Chessground = function ChessgroundProxy(el, config) {
      const g = OrigChessground(el, config);
      try {
        const origSetAutoShapes = g.setAutoShapes.bind(g);
        g.setAutoShapes = function (shapes) {
          window.__AUTO_SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
          return origSetAutoShapes(shapes);
        };
        const origSet = g.set.bind(g);
        g.set = function (opts) {
          const res = origSet(opts);
          if (opts && typeof opts === 'object' && ('drawable' in opts || 'autoShapes' in opts)) {
            window.__COMBINED_SHAPES_LOG.push({ opts: JSON.parse(JSON.stringify(opts)), ts: Date.now() });
          }
          return res;
        };
      } catch {}
      return g;
    };
  });

  await page.evaluate(() => undefined);

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(6000);

  // Turn engine ON
  const offBtn = page.locator("button:has-text('Engine OFF')").first();
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(3000);
  }

  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  }, { timeout: 30000 }).catch(() => {});

  await page.waitForTimeout(2000);

  const data = await page.evaluate(() => {
    return {
      autoShapesLog: window.__AUTO_SHAPES_LOG,
      combinedLog: window.__COMBINED_SHAPES_LOG,
      workerMsgs: window.__WORKER_MESSAGES,
      grounds: window.__CHESSGROUNDS?.map(({el, g}) => ({
        autoShapes: g.state?.drawable?.autoShapes,
        shapes: g.state?.drawable?.shapes
      }))
    };
  });

  const fs = await import("fs");
  const path = await import("path");
  const out = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\admin-investigation.json";
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  await fs.promises.writeFile(out, JSON.stringify(data, null, 2));
  console.log("Wrote", out, "autoShapesLog count", data.autoShapesLog.length, "combinedLog count", data.combinedLog.length);
  console.log("Console:\n", logs.join("\n"));

  await page.screenshot({ path: "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\admin-final.png", fullPage: true });
  await browser.close();
})();
