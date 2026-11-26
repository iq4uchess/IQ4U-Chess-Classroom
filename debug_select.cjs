const { chromium } = require('playwright');
const BASE = 'http://localhost:5173';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setViewportSize({ width: 1400, height: 1000 });
  await p.goto(`${BASE}/#/play`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForSelector('cg-board', { state: 'attached', timeout: 30000 });
  await p.waitForTimeout(1200);
  const board = p.locator('cg-board').first();
  const box = await board.boundingBox();
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  function center(name) { const fi = files.indexOf(name[0]); const ri = Number(name[1]) - 1; const col = fi; const row = 7 - ri; const sq = box.width / 8; return { x: box.x + (col + 0.5) * sq, y: box.y + (row + 0.5) * sq }; }
  async function click(name) { const c = center(name); await p.mouse.click(c.x, c.y); }
  async function dump(tag) {
    const info = await p.evaluate(() => {
      const sel = Array.from(document.querySelectorAll('cg-board square.selected')).map(s => s.cgKey);
      const lm = Array.from(document.querySelectorAll('cg-board square.last-move')).map(s => s.cgKey);
      const pieces = Array.from(document.querySelectorAll('cg-board piece')).map(s => ({ k: s.cgKey, p: s.cgPiece }));
      const get = (k) => { const x = pieces.find(z => z.k === k); return x ? x.p : null; };
      return { sel, lm, g1: get('g1'), f3: get('f3'), b1: get('b1') };
    });
    console.log(tag, JSON.stringify(info));
  }

  await click('e2'); await p.waitForTimeout(120); await click('e4'); await p.waitForTimeout(350);
  await dump('after e2e4');

  await click('b1'); await p.waitForTimeout(200); await dump('after click b1 (1)');
  await click('b1'); await p.waitForTimeout(200); await dump('after click b1 (2)');

  await click('g1'); await p.waitForTimeout(200); await dump('after click g1');
  await click('f3'); await p.waitForTimeout(350); await dump('after click f3 (g1f3)');
  await b.close();
})();
