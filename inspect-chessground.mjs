import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.__CHESSGROUND_PROPS = [];
    const OrigChessground = window.Chessground;
    window.Chessground = function ChessgroundProxy(el, config) {
      const g = OrigChessground(el, config);
      try {
        const proto = Object.getPrototypeOf(g);
        const props = [];
        for (const key of Reflect.ownKeys(proto)) {
          props.push({ key: String(key), type: typeof g[key] });
        }
        window.__CHESSGROUND_PROPS.push({ board: el.className || el.tagName, props });
      } catch {}
      return g;
    };
  });

  await page.evaluate(() => undefined);

  await page.goto(`${BASE_URL}/#/admin`);
  await page.waitForTimeout(6000);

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
    return window.__CHESSGROUND_PROPS;
  });

  const fs = await import("fs");
  const path = await import("path");
  const out = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-props.json";
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  await fs.promises.writeFile(out, JSON.stringify(data, null, 2));
  console.log("Wrote", out);
  await browser.close();
})();
