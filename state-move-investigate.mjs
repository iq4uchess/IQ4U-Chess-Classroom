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
    const origBaseMove = board.baseMove.bind(board);
    board.baseMove = function(state, orig, dest) {
      const captured = (state.pieces.get(dest) && state.pieces.get(dest).color !== (state.pieces.get(orig) || {}).color)
        ? state.pieces.get(dest)
        : undefined;
      window.__STATE_MOVE_LOG.push({
        phase: "before",
        orig,
        dest,
        captured: captured ? { role: captured.role, color: captured.color } : null,
        ts: Date.now(),
        stack: new Error().stack?.split("\\n").slice(0, 12).join("\\n")
      });
      const result = origBaseMove(state, orig, dest);
      window.__STATE_MOVE_LOG.push({
        phase: "after",
        orig,
        dest,
        result,
        ts: Date.now(),
        stack: (new Error().stack || "").split("\\n").slice(0, 8).join("\\n")
      });
      return result;
    };
  } catch {}
  return g;
}
export { __wrappedChessground as Chessground, initModule };
`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  let cgUrl = null;
  page.on("response", async (response) => {
    const url = response.url();
    if (/chessground\.js(\?v=[^&]+)?$/.test(url)) {
      cgUrl = url;
    }
  });

  await page.addInitScript(() => {
    window.__WORKER_MESSAGES = [];
    window.__STATE_MOVE_LOG = [];
    window.__POINTER_EVENTS = [];
    window.__CG_MOVE_LOG = [];
    window.__DOM_MOVE_LOG = [];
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

    const origAddEventListener = window.addEventListener.bind(window);
    window.addEventListener = function(type, listener, options) {
      if (type === "pointerdown" || type === "pointermove" || type === "pointerup") {
        const wrapped = function(...args) {
          const target = args[0];
          const ct = target.composedPath ? target.composedPath() : [];
          const board = ct.find(n => n && (n.tagName === "CG-BOARD" || (n._isChessgroundBoard)));
          window.__POINTER_EVENTS.push({
            type,
            targetTag: target ? target.tagName : null,
            onBoard: !!board,
            ts: Date.now()
          });
          return listener.apply(this, args);
        };
        origAddEventListener.call(window, type, wrapped, options);
        return;
      }
      return origAddEventListener.apply(this, arguments);
    };
  });

  await page.goto(`${BASE_URL}/`);
  await page.waitForSelector("button:has-text('Login')", { timeout: 15000 });
  await page.locator("button:has-text('Login')").first().click();
  await page.waitForSelector('input[type="email"]', { timeout: 5000 });
  await page.fill('input[type="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click("button:has-text('Login')");
  await page.waitForSelector("text=Logout", { timeout: 15000 });

  if (!cgUrl) {
    console.log("NO chessground URL found during page load");
    await browser.close();
    process.exit(1);
  }

  console.log("Intercepting chessground module:", cgUrl);
  await page.route(cgUrl, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const patched = body.replace(/export\s*\{\s*Chessground\s*,\s*initModule\s*\};/, WRAPPER);
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched
    });
  });

  // Reload to apply patch
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  await page.waitForSelector("text=Logout", { timeout: 15000 });

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(6000);

  const data = await page.evaluate(() => {
    return {
      workerMessages: window.__WORKER_MESSAGES,
      stateMoveLog: window.__STATE_MOVE_LOG,
      pointerEvents: window.__POINTER_EVENTS,
      cgMoveLog: window.__CG_MOVE_LOG,
      domMoveLog: window.__DOM_MOVE_LOG,
      chessgroundPatched: typeof window.Chessground === "function"
    };
  });

  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "state-move-investigation.json"), JSON.stringify(data, null, 2));
  console.log("stateMoveLog length:", data.stateMoveLog.length);
  for (const entry of data.stateMoveLog) {
    console.log(JSON.stringify(entry, null, 2));
  }
  console.log("\npointerEvents length:", data.pointerEvents.length);
  for (const entry of data.pointerEvents) {
    console.log(JSON.stringify(entry, null, 2));
  }
  await page.screenshot({ path: path.join(OUT_DIR, "state-move-admin.png"), fullPage: true });
  await browser.close();
})();
