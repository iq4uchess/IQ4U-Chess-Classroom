import { chromium } from "playwright";
const BASE = "http://localhost:5173";
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto(`${BASE}/#/tactics`, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
const info = await p.evaluate(() => {
  const wrap = document.querySelector(".cg-wrap");
  return {
    hasWrap: !!wrap,
    wrapClass: wrap ? wrap.className : null,
    html: wrap ? wrap.outerHTML.slice(0, 700) : null,
    boardCount: document.querySelectorAll(".cg-board").length,
  };
});
console.log(JSON.stringify(info, null, 2));
await b.close();
