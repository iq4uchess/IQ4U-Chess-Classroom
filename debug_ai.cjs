const { chromium } = require('playwright');
const BASE = 'http://localhost:5173';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setViewportSize({ width: 1400, height: 1000 });
  await p.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForSelector("button:has-text('Login')", { timeout: 15000 });
  await p.locator("button:has-text('Login')").first().click();
  await p.waitForSelector("input[type='email']", { timeout: 8000 });
  await p.fill("input[type='email']", process.env.PLAYWRIGHT_ADMIN_EMAIL);
  await p.fill("input[type='password']", process.env.PLAYWRIGHT_ADMIN_PASSWORD);
  await p.click("button:has-text('Login')");
  await p.waitForSelector("button:has-text('Logout')", { timeout: 15000 });

  await p.goto(`${BASE}/#/play`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForSelector('cg-board', { state: 'attached', timeout: 30000 });
  await p.waitForTimeout(1500);
  const board = p.locator('cg-board').first();
  const box = await board.boundingBox();
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  function center(name) { const fi = files.indexOf(name[0]); const ri = Number(name[1]) - 1; const col = fi; const row = 7 - ri; const sq = box.width / 8; return { x: box.x + (col + 0.5) * sq, y: box.y + (row + 0.5) * sq }; }
  async function click(name) { const c = center(name); await p.mouse.click(c.x, c.y); }
  async function lm() { return await board.evaluate((el) => Array.from(el.querySelectorAll('square.last-move')).map(s => s.cgKey)); }
  function hitAt(name) { const c = center(name); return p.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return el ? el.tagName + '.' + el.className : 'null'; }, c); }

  await p.locator('button:has-text("Start")').last().click();
  await p.waitForTimeout(1200);
  console.log('hit at e2:', await hitAt('e2'));

  const humanMoves = [['e2', 'e4'], ['g1', 'f3'], ['b1', 'c3']];
  for (let r = 0; r < humanMoves.length; r++) {
    const [f, t] = humanMoves[r];
    await click(f); await p.waitForTimeout(150); await click(t); await p.waitForTimeout(500);
    console.log(`round ${r}: HUMAN ${f}${t} -> last-move:`, JSON.stringify(await lm()));
    await p.waitForTimeout(6000);
    console.log(`round ${r}: AI moved -> last-move:`, JSON.stringify(await lm()));
  }
  await b.close();
})();
