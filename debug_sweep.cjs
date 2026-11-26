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
  async function lm() { return await board.evaluate((el) => Array.from(el.querySelectorAll('square.last-move')).map(s => s.cgKey).sort()); }

  const sequence = [
    ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'b5'], ['a7', 'a6'],
    ['b5', 'a4'], ['b7', 'b5'], ['a4', 'b3'], ['g8', 'f6'], ['e1', 'g1'], // castle
    ['f8', 'e7'], ['d2', 'd4'], ['e5', 'd4'], ['f3', 'd4'], // capture
  ];
  let failures = 0;
  for (let i = 0; i < sequence.length; i++) {
    const [f, t] = sequence[i];
    await click(f); await p.waitForTimeout(120); await click(t); await p.waitForTimeout(350);
    const got = await lm();
    const expected = [f, t].sort();
    const ok = got.length === 2 && got[0] === expected[0] && got[1] === expected[1];
    if (!ok) { failures++; console.log(`MOVE ${i} ${f}${t} FAIL got=${JSON.stringify(got)} expected=${JSON.stringify(expected)}`); }
    else console.log(`MOVE ${i} ${f}${t} OK`);
  }
  console.log('TOTAL FAILURES:', failures);
  await b.close();
})();
