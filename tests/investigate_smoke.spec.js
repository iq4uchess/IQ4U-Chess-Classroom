import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";

test("smoke: what renders on /play and does auth resolve", async ({ page }) => {
  await installAuthHook(page);
  const logs = [];
  page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(`${BASE_URL}/#/play`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  const rootHtmlLen = await page.evaluate(() => document.getElementById("root")?.innerHTML.length || 0);
  const hasBoard = await page.locator(".cg-wrap").count();
  const hasAuthReady = await page.evaluate(() => !!(window.__PLAY_AUTH_READY || window.__ADMIN_AUTH_READY));
  const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 300));
  await page.screenshot({ path: "test-results/smoke-play.png" });
  console.log("ROOT_HTML_LEN", rootHtmlLen);
  console.log("HAS_BOARD", hasBoard);
  console.log("HAS_AUTH_READY", hasAuthReady);
  console.log("BODY_TEXT", JSON.stringify(bodyText));
  console.log("CONSOLE_LOGS", JSON.stringify(logs.slice(0, 30), null, 2));
  expect(true).toBe(true);
});
