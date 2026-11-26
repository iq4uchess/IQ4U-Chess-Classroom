import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";
import {
  ENGINE_DEPTH_LIMIT_OPTIONS,
  CENTRAL_SETTINGS_KEY
} from "../src/models/EngineSettings.js";

test.describe("Debug Admin", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    page.on('console', msg => console.log('BROWSER CONSOLE:', msg.type(), msg.text()));
    page.on('pageerror', err => console.log('BROWSER PAGE ERROR:', err.message));
  });

  test("debug engine on and analyze", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await page.waitForTimeout(2000);
    console.log("DEBUG page content:", await page.content());
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 15000 });

    const slider = page.locator("input[type='range']").first();
    await expect(slider).toBeVisible();

    await slider.fill(String(ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(24)));
    await slider.dispatchEvent("change");
    await page.waitForTimeout(300);

    const stored = await page.evaluate((key) => localStorage.getItem(key), CENTRAL_SETTINGS_KEY);
    console.log("DEBUG stored depth:", stored);

    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() > 0) {
      await engineOffBtn.click();
      await page.waitForTimeout(2000);
    }

    await page.evaluate(() => {
      window.__DEPTH_GO_MATCH = false;
      window.__MOVETIME_SEEN = null;
      const origPost = window.Worker.prototype.postMessage;
      window.Worker.prototype.postMessage = function (msg) {
        const s = String(msg);
        if (s.startsWith("go movetime ")) {
          window.__MOVETIME_SEEN = s;
          window.__DEPTH_GO_MATCH = true;
        }
        return origPost.apply(this, arguments);
      };
    });

    await page.locator("button:has-text('Engine ON')").first().click();
    await page.waitForTimeout(1000);

    const engineBtnText = await page.locator("button:has-text('Engine ON')").first().textContent();
    const engineOffBtnText = await page.locator("button:has-text('Engine OFF')").first().textContent();
    const analyzeBtnDisabled = await page.locator("button:has-text('Analyze')").first().isEnabled();
    const analyzeBtnOuterHTML = await page.locator("button:has-text('Analyze')").first().outerHTML();
    console.log("DEBUG engineBtnText after click:", engineBtnText?.trim());
    console.log("DEBUG engineOffBtnText after click:", engineOffBtnText?.trim());
    console.log("DEBUG analyzeBtnDisabled after click:", analyzeBtnDisabled);
    console.log("DEBUG analyzeBtnHTML:", analyzeBtnOuterHTML);

    if (analyzeBtnDisabled) {
      console.log("DEBUG Analyze button is still disabled, collecting more info...");
      const allEngineBtns = await page.locator("button:has-text('Engine ON'), button:has-text('Engine OFF')").all();
      for (let idx = 0; idx < allEngineBtns.length; idx++) {
        const text = await allEngineBtns[idx].textContent();
        const disabled = await allEngineBtns[idx].isEnabled();
        console.log(`DEBUG engineBtn[${idx}] text=${text?.trim()} enabled=${disabled}`);
      }
      const allAnalyzeBtns = await page.locator("button:has-text('Analyze')").all();
      for (let idx = 0; idx < allAnalyzeBtns.length; idx++) {
        const disabled = await allAnalyzeBtns[idx].isEnabled();
        const html = await allAnalyzeBtns[idx].outerHTML();
        console.log(`DEBUG analyzeBtn[${idx}] enabled=${disabled} html=${html}`);
      }
    }

    if (!analyzeBtnDisabled) {
      await page.locator("button:has-text('Analyze')").first().click();
      await page.waitForTimeout(500);

      const goMsg = await page.evaluate(() => window.__MOVETIME_SEEN);
      console.log("DEBUG goMsg:", goMsg);

      const workerMessages = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      console.log("DEBUG workerMessages count:", workerMessages.length);
      console.log("DEBUG workerMessages:", JSON.stringify(workerMessages.slice(-20)));
    }
  });
});
