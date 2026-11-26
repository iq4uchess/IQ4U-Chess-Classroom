import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook, loginAsAdmin } from "./helpers.js";
import fs from "fs";
import path from "path";
import { ENGINE_DEPTH_LIMIT_OPTIONS } from "../src/models/EngineSettings.js";

const OUT_DIR = path.join(process.cwd(), "test-results");

function ensureOutDir() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
}

test.describe("Depth Divergence Diagnostic", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("samples depth values and reports first divergence", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 20000 });

    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() === 0) {
      test.skip("Engine OFF button not found");
      return;
    }

    await engineOffBtn.click();
    await page.waitForTimeout(500);

    const depthSlider = page.locator('div:has-text("Depth Limit") >> input[type="range"]').first();
    const mpvBtn = page.locator("button:has-text('OFF')").first();
    if (await mpvBtn.count() > 0) {
      await mpvBtn.click();
      await page.waitForTimeout(200);
    }

    await page.evaluate(() => {
      window.__DEPTH_DEBUG_SAMPLES = [];
      window.__DEBUG_STOP = false;
      window.__DEBUG_INTERVAL = setInterval(() => {
        const slider = document.querySelector('div:has-text("Depth Limit") >> input[type="range"]');
        const renderedEl = document.querySelector('[data-multipv-depth]');
        const renderedText = renderedEl ? renderedEl.textContent.trim() : "";
        let renderedDepth = null;
        if (renderedText.startsWith("depth ")) {
          const num = renderedText.replace("depth ", "").trim();
          renderedDepth = num === "-" ? null : Number(num);
        }
        window.__DEPTH_DEBUG_SAMPLES.push({
          ts: Date.now(),
          sliderValue: slider ? Number(slider.value) : null,
          engineDepth: window.__DEPTH_DEBUG__?.engineDepth,
          refDepth: window.__DEPTH_DEBUG__?.refDepth,
          stateDepth: window.__DEPTH_DEBUG__?.stateDepth,
          renderedDepth
        });
      }, 100);
    });

    await page.waitForTimeout(10000);

    if (await depthSlider.count() > 0) {
      const targetDepth = 20;
      const targetIndex = ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(targetDepth);
      if (targetIndex !== -1) {
        try {
          await depthSlider.fill(String(targetIndex));
        } catch {
          await depthSlider.evaluate((el, index) => {
            el.value = index;
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }, String(targetIndex));
        }
      }
    }

    await page.waitForTimeout(8000);

    await page.evaluate(() => {
      window.__DEBUG_STOP = true;
      clearInterval(window.__DEBUG_INTERVAL);
    });

    const samples = await page.evaluate(() => window.__DEPTH_DEBUG_SAMPLES || []);

    ensureOutDir();
    const outFile = path.join(OUT_DIR, `depth-samples-${Date.now()}.json`);
    fs.writeFileSync(outFile, JSON.stringify(samples, null, 2));
    test.info().annotations.push({ type: "Test Output", description: outFile });
    console.log(`Depth samples saved to ${outFile}`);

    const validSamples = samples.filter(
      (s) => s.refDepth != null && s.stateDepth != null && s.renderedDepth != null
    );

    expect(validSamples.length).toBeGreaterThan(0);
    console.log(`Total samples with valid depths: ${validSamples.length}`);

    let divergenceIndex = -1;
    let divergenceDetails = null;

    for (let i = 0; i < validSamples.length; i++) {
      const s = validSamples[i];
      const diverged = s.refDepth !== s.stateDepth || s.refDepth !== s.renderedDepth || s.stateDepth !== s.renderedDepth;
      if (diverged) {
        divergenceIndex = i;
        divergenceDetails = s;
        break;
      }
    }

    if (divergenceIndex !== -1) {
      console.log(`First divergence at sample index ${divergenceIndex}:`, JSON.stringify(divergenceDetails));
      console.log(`Sample context: engineDepth=${divergenceDetails.engineDepth}, refDepth=${divergenceDetails.refDepth}, stateDepth=${divergenceDetails.stateDepth}, renderedDepth=${divergenceDetails.renderedDepth}`);
    } else {
      console.log("No divergence detected in valid samples.");
    }

    test.info().annotations.push({ type: "Divergence Index", description: String(divergenceIndex) });
  });
});
