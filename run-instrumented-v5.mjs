import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

const PATCHED_ADMIN = path.join(OUT_DIR, "admin-patched-v5.js");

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
  });

  await page.route(/src\/pages\/admin\.jsx$/, async (route) => {
    const patched = await fs.promises.readFile(PATCHED_ADMIN, "utf8");
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: patched
    });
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
  await page.waitForTimeout(4000);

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
      combinedLog: window.__COMBINED_LOG,
      engineShapesLog: window.__ENGINE_SHAPES_LOG,
      infoLog: window.__INFO_LOG,
      analyzeLog: window.__ANALYZE_LOG,
    };
  });

  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "instrumented-v5.json"), JSON.stringify(data, null, 2));

  console.log("=== analyzeLog ===");
  for (const entry of (data.analyzeLog || [])) {
    console.log(JSON.stringify(entry));
  }

  console.log("\n=== infoLog count:", data.infoLog ? data.infoLog.length : 0, "===");
  if (data.infoLog) {
    for (const entry of data.infoLog.slice(0, 10)) {
      console.log(JSON.stringify(entry));
    }
  }

  console.log("\n=== parsePvLog ===");
  console.log("Total:", data.parsePvLog.length);
  for (const entry of data.parsePvLog.slice(-10)) {
    console.log(JSON.stringify(entry));
  }

  console.log("\n=== combinedLog ===");
  console.log("Total:", data.combinedLog ? data.combinedLog.length : 0);
  if (data.combinedLog) {
    for (const entry of data.combinedLog.slice(-10)) {
      console.log(JSON.stringify(entry));
    }
  }

  console.log("\n=== setBoardShapesLog ===");
  console.log("Total:", data.setBoardShapesLog ? data.setBoardShapesLog.length : 0);
  if (data.setBoardShapesLog) {
    for (const entry of data.setBoardShapesLog.slice(-10)) {
      console.log(JSON.stringify(entry));
    }
  }

  console.log("\n=== engineShapesLog (last 10) ===");
  console.log("Total:", data.engineShapesLog.length);
  for (const entry of data.engineShapesLog.slice(-10)) {
    console.log(JSON.stringify(entry));
  }

  console.log("\n=== autoShapesLog ===");
  console.log("Total:", data.autoShapesLog.length);

  console.log("\n=== workerMessages bestmove ===");
  const bm = data.workerMessages.find(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  console.log(bm ? String(bm.data) : "NONE");

  await page.screenshot({ path: path.join(OUT_DIR, "instrumented-v5-final.png"), fullPage: true });
  await browser.close();
})();
