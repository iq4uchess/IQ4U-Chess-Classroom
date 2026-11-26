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
  await page.evaluate(() => undefined);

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

  // Capture dropdown options
  const dropdowns = await page.evaluate(() => {
    const selects = Array.from(document.querySelectorAll('select'));
    return selects.map((sel, i) => {
      const opts = Array.from(sel.options).map(o => ({ value: o.value, text: o.textContent }));
      return { idx: i, options: opts.slice(0, 10) };
    });
  });
  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(OUT_DIR, "dropdowns.json"), JSON.stringify(dropdowns, null, 2));
  console.log("Dropdowns count:", dropdowns.length);

  // Select first available student/watch target on board 0 if possible
  const firstSelect = page.locator("select").first();
  const value = await firstSelect.inputValue();
  console.log("First select value:", value);

  if (!value) {
    const opts = await firstSelect.locator("option").all();
    for (const opt of opts) {
      const v = await opt.getAttribute("value");
      if (v && v.startsWith("student:")) {
        await firstSelect.selectOption(v);
        console.log("Selected student:", v);
        break;
      }
      if (v && v.startsWith("room:")) {
        await firstSelect.selectOption(v);
        console.log("Selected room:", v);
        break;
      }
    }
  }

  await page.waitForTimeout(3000);

  // Turn engine ON
  const offBtn = page.locator("button:has-text('Engine OFF')").first();
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  }

  await page.waitForFunction(() => {
    const msgs = window.__WORKER_MESSAGES || [];
    return msgs.some(m => m.dir === "in" && String(m.data).startsWith("bestmove"));
  }, { timeout: 30000 }).catch(() => {});

  await page.waitForTimeout(1000);

  // Capture DOM again
  const data = await page.evaluate(() => {
    const wraps = Array.from(document.querySelectorAll('.cg-wrap'));
    const result = [];
    wraps.forEach((wrap, idx) => {
      const svg = wrap.querySelector('svg');
      const arrows = [];
      if (svg) {
        const arrowEls = svg.querySelectorAll('g.arrows line, g.arrows path');
        arrowEls.forEach(el => {
          const attrs = {};
          for (const a of el.attributes) attrs[a.name] = a.value;
          arrows.push({ tag: el.tagName, attrs });
        });
      }
      result.push({ idx, arrowCount: arrows.length, arrows });
    });
    return { wrapCount: wraps.length, boards: result };
  });

  await fs.promises.writeFile(path.join(OUT_DIR, "dom-arrows-with-target.json"), JSON.stringify(data, null, 2));
  console.log("Arrows on board 0:", data.boards[0]?.arrowCount || 0);
  await page.screenshot({ path: path.join(OUT_DIR, "admin-with-target.png"), fullPage: true });
  await browser.close();
})();
