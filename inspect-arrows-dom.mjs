import { chromium } from "playwright";

const BASE_URL = "http://localhost:5173";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL || "testadmin@iq.in";
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD || "chess123";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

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

  await page.waitForTimeout(2000);

  // Inspect DOM for cg-wrap arrows
  const data = await page.evaluate(() => {
    const wraps = Array.from(document.querySelectorAll('.cg-wrap'));
    const result = [];
    wraps.forEach((wrap, idx) => {
      const svg = wrap.querySelector('svg');
      const viewBox = svg ? svg.getAttribute('viewBox') : null;
      const width = svg ? parseFloat(svg.getAttribute('width')) : null;
      const height = svg ? parseFloat(svg.getAttribute('height')) : null;
      const arrows = [];
      if (svg) {
        const arrowEls = svg.querySelectorAll('g.arrows line, g.arrows path');
        arrowEls.forEach(el => {
          const attrs = {};
          for (const a of el.attributes) {
            attrs[a.name] = a.value;
          }
          arrows.push({
            tag: el.tagName,
            attrs,
            text: el.textContent?.trim() || ''
          });
        });
      }
      // Also capture the whole SVG HTML snippet
      result.push({
        idx,
        svgSnippet: svg ? svg.outerHTML.substring(0, 4000) : null,
        viewBox,
        width,
        height,
        arrows: arrows.slice(0, 20)
      });
    });
    return { wrapCount: wraps.length, boards: result };
  });

  const fs = await import("fs");
  const path = await import("path");
  const out = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\dom-arrows.json";
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  await fs.promises.writeFile(out, JSON.stringify(data, null, 2));
  console.log("Wrote", out, "with", data.boards[0]?.arrows?.length || 0, "arrows on board 0");
  await browser.close();
})();
