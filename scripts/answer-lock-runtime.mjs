import { chromium } from 'playwright';
import dotenv from 'dotenv';
dotenv.config();

const BASE = 'http://localhost:5173';
const adminEmail = process.env.VITE_ADMIN_EMAIL;
const adminPass = process.env.VITE_ADMIN_PASSWORD;
const stuEmail = process.env.VITE_STUDENT_EMAIL;
const stuPass = process.env.VITE_STUDENT_PASSWORD;

const studentConsole = [];

async function login(page, email, pass, view) {
  await page.goto(BASE + '/');
  await page.getByPlaceholder('Email').fill(email);
  await page.getByPlaceholder('Password').fill(pass);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL('**/#/?' + view + '=1', { timeout: 30000 });
}

const browser = await chromium.launch();

// ---------- STUDENT (tactics) ----------
const stuCtx = await browser.newContext();
const stuPage = await stuCtx.newPage();
stuPage.on('console', (msg) => {
  const t = msg.text();
  if (t.includes('ANSWER LOCK') || t.includes('BUTTON DISABLED') || t.includes('HANDLE ANSWER')) {
    studentConsole.push(t);
  }
});

await login(stuPage, stuEmail, stuPass, 'studentView');
await stuPage.goto(BASE + '/#/tactics');
await stuPage.waitForTimeout(2500);

// Select first non-empty puzzle set so a puzzle loads (Answer enabled depends on currentPuzzle).
const setInfo = await stuPage.$$eval('select option', (els) =>
  els
    .filter((e) => e.value && e.value.length > 1)
    .map((e) => ({ value: e.value, text: e.textContent }))
);
if (setInfo.length) {
  console.log('SELECTING SET:', setInfo[0].text, '=>', setInfo[0].value);
  await stuPage.selectOption('select', { value: setInfo[0].value });
}
await stuPage.waitForTimeout(4000);

const answerBtn = stuPage.locator('button', { hasText: 'Answer' });
const disabledBefore = await answerBtn.isDisabled();
console.log('STUDENT Answer button disabled BEFORE lock =', disabledBefore);

// Baseline: click Answer while unlocked -> handler should run (logs HANDLE ANSWER false)
try {
  await answerBtn.click({ timeout: 3000 });
  console.log('BASELINE click succeeded (button enabled)');
} catch (e) {
  console.log('BASELINE click failed (button disabled):', e.message.split('\n')[0]);
}
await stuPage.waitForTimeout(500);

// ---------- ADMIN ----------
const admCtx = await browser.newContext();
const admPage = await admCtx.newPage();
await login(admPage, adminEmail, adminPass, 'teacherView');
await admPage.goto(BASE + '/#/admin');
await admPage.waitForTimeout(3000);

// Board 0 watch select
const watchSelect = admPage.locator('select[data-testid="watch-select"]');
const opts = await watchSelect.$$eval('option', (els) =>
  els.map((e) => ({ value: e.value, text: e.textContent }))
);
const studentOpt = opts.find((o) => o.value.startsWith('student:'));
console.log('ADMIN watch options:', JSON.stringify(opts));
if (studentOpt) {
  console.log('ADMIN selecting student:', studentOpt.text);
  await watchSelect.selectOption({ value: studentOpt.value });
  await admPage.waitForTimeout(1500);
  const toggle = admPage.locator('button[data-testid="answer-lock-toggle"]');
  const toggleDisabled = await toggle.isDisabled();
  console.log('ADMIN answer-lock-toggle disabled =', toggleDisabled);
  if (!toggleDisabled) {
    await toggle.click();
    console.log('ADMIN clicked Answer Lock toggle ON');
  }
} else {
  console.log('ADMIN: no student option found in watch dropdown');
}

// ---------- Observe student ----------
await stuPage.waitForTimeout(4000);
const disabledAfter = await answerBtn.isDisabled();
console.log('STUDENT Answer button disabled AFTER lock =', disabledAfter);

// Attempt click while locked -> should NOT run handler (no HANDLE ANSWER log, or click fails)
try {
  await answerBtn.click({ timeout: 2000 });
  console.log('LOCKED click succeeded (button enabled) -> handler may run');
} catch (e) {
  console.log('LOCKED click failed (button disabled) -> handler did NOT run');
}
await stuPage.waitForTimeout(500);

console.log('\n===== STUDENT CONSOLE (filtered) =====');
for (const l of studentConsole) console.log(l);
console.log('===== END =====');

await browser.close();
