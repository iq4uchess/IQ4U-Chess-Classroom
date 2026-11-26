const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  await page.goto('http://localhost:5173/#/play', { waitUntil: 'networkidle' }).catch(e => console.log('goto err', e.message));
  await page.waitForTimeout(3000);
  const hasWrap = await page.locator('.cg-wrap').count();
  const hasBoard = await page.locator('.cg-board').count();
  const bodyText = (await page.locator('body').innerText()).slice(0, 500);
  console.log('cg-wrap count:', hasWrap);
  console.log('cg-board count:', hasBoard);
  console.log('body snippet:', bodyText);
  console.log('errors:', JSON.stringify(errors.slice(0, 10), null, 2));
  await browser.close();
})();
