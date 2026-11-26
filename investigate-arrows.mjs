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
    window.__SET_INTERVAL_CALLS = [];
    window.__SET_TIMEOUT_CALLS = [];
    window.__CHESSGROUNDS = [];
    window.__AUTO_SHAPES_LOG = [];
    window.__SHAPES_LOG = [];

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

    const origSetInterval = window.setInterval;
    window.setInterval = function (fn, ms) {
      const id = origSetInterval(fn, ms);
      window.__SET_INTERVAL_CALLS.push({ id, ms, ts: Date.now() });
      return id;
    };

    const origSetTimeout = window.setTimeout;
    window.setTimeout = function (fn, ms) {
      const id = origSetTimeout(fn, ms);
      window.__SET_TIMEOUT_CALLS.push({ id, ms, ts: Date.now() });
      return id;
    };

    const OrigChessground = window.Chessground;
    window.Chessground = function ChessgroundProxy(el, config) {
      const g = OrigChessground(el, config);
      window.__CHESSGROUNDS.push({ el, g });
      try {
        const origSetAutoShapes = g.setAutoShapes.bind(g);
        g.setAutoShapes = function (shapes) {
          window.__AUTO_SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
          return origSetAutoShapes(shapes);
        };
        const origSetShapes = g.setShapes.bind(g);
        g.setShapes = function (shapes) {
          window.__SHAPES_LOG.push({ shapes: JSON.parse(JSON.stringify(shapes)), ts: Date.now() });
          return origSetShapes(shapes);
        };
      } catch {}
      return g;
    };
  });

  await page.evaluate(() => undefined);

  // Login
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
  await page.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
  await page.waitForTimeout(1000);

  async function turnEngineOn() {
    const offBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await offBtn.count() > 0) {
      await offBtn.click();
      await page.waitForTimeout(500);
    }
  }

  async function turnEngineOff() {
    const onBtn = page.locator("button:has-text('Engine ON')").first();
    if (await onBtn.count() > 0) {
      await onBtn.click();
      await page.waitForTimeout(500);
    }
  }

  async function getGroundInstances() {
    return await page.evaluate(() => {
      return window.__CHESSGROUNDS.map(({ el, g }) => {
        try {
          return {
            autoShapes: g.state?.drawable?.autoShapes,
            shapes: g.state?.drawable?.shapes,
            fen: g.state?.fen,
          };
        } catch (e) {
          return null;
        }
      });
    });
  }

  async function captureSnapshot(label) {
    const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
    const grounds = await getGroundInstances();
    const autoLog = await page.evaluate(() => window.__AUTO_SHAPES_LOG || []);
    const shapesLog = await page.evaluate(() => window.__SHAPES_LOG || []);

    const snapshot = {
      label,
      time: Date.now(),
      workerMessagesCount: msgs.length,
      autoShapesCount: grounds?.[0]?.autoShapes?.length || 0,
      currentAutoShapes: grounds?.[0]?.autoShapes || [],
      currentShapes: grounds?.[0]?.shapes || [],
      autoShapesLog: autoLog.slice(-10),
      shapesLog: shapesLog.slice(-10),
    };

    const filePath = path.join(OUT_DIR, `snapshot-${label.replace(/\s+/g, '_')}.json`);
    await fs.promises.mkdir(OUT_DIR, { recursive: true });
    await fs.promises.writeFile(filePath, JSON.stringify(snapshot, null, 2));
    await page.screenshot({ path: path.join(OUT_DIR, `screenshot-${label.replace(/\s+/g, '_')}.png`), fullPage: true });
    console.log(`Captured ${label}: autoShapes=${snapshot.autoShapesCount}`);
    return snapshot;
  }

  // 1. Initial state
  await captureSnapshot("01-initial");

  // 2. Turn engine ON
  await turnEngineOn();
  await page.waitForTimeout(2000);

  // 3. Wait for bestmove
  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  }, { timeout: 30000 }).catch(() => {});
  await captureSnapshot("02-after-first-analysis");

  // 4. Reset
  const resetBtn = page.locator("button:has-text('Reset')").first();
  if (await resetBtn.count() > 0) {
    await resetBtn.click();
    await page.waitForTimeout(500);
    await captureSnapshot("03-after-reset");
  }

  // 5. Engine OFF
  await turnEngineOff();
  await captureSnapshot("04-after-engine-off");

  // 6. Engine ON again
  await turnEngineOn();
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  }, { timeout: 30000 }).catch(() => {});
  await captureSnapshot("05-after-engine-on-again");

  // Dump all messages
  const allMsgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
  await fs.promises.writeFile(path.join(OUT_DIR, "worker-messages.json"), JSON.stringify(allMsgs, null, 2));
  console.log(`Wrote ${allMsgs.length} worker messages`);

  const autoLog = await page.evaluate(() => window.__AUTO_SHAPES_LOG || []);
  await fs.promises.writeFile(path.join(OUT_DIR, "auto-shapes-log.json"), JSON.stringify(autoLog, null, 2));
  console.log(`Wrote ${autoLog.length} autoShapes updates`);

  const shapesLog = await page.evaluate(() => window.__SHAPES_LOG || []);
  await fs.promises.writeFile(path.join(OUT_DIR, "shapes-log.json"), JSON.stringify(shapesLog, null, 2));
  console.log(`Wrote ${shapesLog.length} shapes updates`);

  await browser.close();
})();
