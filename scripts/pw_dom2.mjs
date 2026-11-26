import { chromium } from "playwright";
const BASE = "http://localhost:5173";
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto(`${BASE}/#/tactics`, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
const sel = p.locator("select").first();
const n = await sel.locator("option").count();
for (let i = 0; i < n; i += 1) {
  const t = await sel.locator("option").nth(i).textContent();
  if (t && t.toLowerCase().includes("matein1")) { await sel.selectOption({ index: i }); break; }
}
await p.waitForTimeout(4000);
const info = await p.evaluate(() => {
  const wrap = document.querySelector(".cg-wrap");
  const board = wrap && wrap.querySelector("cg-board");
  const pieces = board ? board.querySelectorAll("piece") : [];
  const bw = board ? board.getBoundingClientRect().width : null;
  return {
    wrapClass: wrap ? wrap.className : null,
    boardWidth: bw,
    pieceCount: pieces.length,
    firstPiece: pieces[0] ? pieces[0].outerHTML : null,
    boardHtmlHead: board ? board.outerHTML.slice(0, 400) : null,
  };
});
console.log(JSON.stringify(info, null, 2));
await b.close();
