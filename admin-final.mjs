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
  await page.waitForTimeout(4000);

  // First check if Worker proxy is active
  const checkProxy = await page.evaluate(() => {
    return {
      hasWorkerMessages: !!window.__WORKER_MESSAGES,
      workerCount: (window.__WORKER_MESSAGES || []).length,
      isFunction: typeof window.Worker === "function"
    };
  });
  console.log("Proxy check:", checkProxy);

  // Select student
  const firstSelect = page.locator("select").first();
  const opts = await firstSelect.locator("option").all();
  for (const opt of opts) {
    const v = await opt.getAttribute("value");
    if (v && (v.startsWith("student:") || v.startsWith("room:"))) {
      await firstSelect.selectOption(v);
      console.log("Selected:", v);
      break;
    }
  }
  await page.waitForTimeout(3000);

  // Turn engine ON
  const offBtn = page.locator("button:has-text('Engine OFF')").first();
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  }

  // Wait up to 15s for any worker message
  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.length > 0;
  }, { timeout: 15000 }).catch(() => {});

  await page.waitForTimeout(2000);

  const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
  const out = path.join(OUT_DIR, "worker-messages-admin.json");
  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(out, JSON.stringify(msgs, null, 2));
  console.log("Wrote", out, "messages:", msgs.length);

  const summaries = msgs.slice(0, 30).map(m => `${m.dir}: ${String(m.data).substring(0, 40)}`);
  console.log("First 30 messages:", summaries.join("\n"));

  await page.screenshot({ path: path.join(OUT_DIR, "admin-final.png"), fullPage: true });
  await browser.close();
})();
