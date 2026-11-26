import { test, expect } from "@playwright/test";
import { installAuthHook, loginAsAdmin, BASE_URL } from "./helpers.js";
import { ENGINE_DEPTH_LIMIT_OPTIONS } from "../src/models/EngineSettings.js";

test.describe("Slider Bug Diagnostic", async () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("reports depth behavior when slider changes during active analysis", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/admin`);
    await page.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });

    const engineOffBtn = page.locator("button:has-text('Engine OFF')").first();
    if (await engineOffBtn.count() > 0) {
      await engineOffBtn.click();
      await page.waitForTimeout(500);
    }

    const depthSlider = page.locator("input[type='range']").first();

    // Start analysis at depth 18 and wait until it has reached at least depth 10
    await depthSlider.fill(String(ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(18)));
    await page.waitForFunction((minDepth) => window.__DEPTH_DEBUG__?.refDepth >= minDepth, 10, { timeout: 15000 });

    // Record timing just before changing slider
    await page.evaluate(() => {
      window.__SLIDER_BUG_EVENT = { beforeTs: Date.now() };
    });

    // Change slider to 20 while analysis is still active
    await depthSlider.fill(String(ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(20)));

    // Wait for the old analysis to resolve and the queued analysis to start
    await page.waitForTimeout(8000);

    // Read diagnostic object and captured console messages
    const diag = await page.evaluate(() => window.__DEPTH_DIAG__);
    const consoleMessages = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);

    const parsed = consoleMessages
      .filter(m => m.type === "log" && m.args.length > 1)
      .map(m => {
        const tag = String(m.args[0]);
        const jsonArg = m.args.find(a => {
          try { JSON.parse(String(a)); return true; } catch { return false; }
        });
        if (!jsonArg) return null;
        return { tag, ts: m.ts, data: JSON.parse(String(jsonArg)) };
      })
      .filter(Boolean);

    const sliderChangeLogs = parsed.filter(l => l.tag === "[DIAG] sliderChange");
    const depthLogs = parsed.filter(l => l.tag === "[DIAG] INFO_DEPTH");
    const resolveLogs = parsed.filter(l => l.tag === "[DIAG] RESOLVE");
    const queuedLogs = parsed.filter(l => l.tag === "[DIAG] QUEUE_SET");
    const startLogs = parsed.filter(l => l.tag === "[DIAG] QUEUE_START");

    const grouped = {};
    for (const log of parsed.filter(l => l.tag.startsWith("[DIAG]"))) {
      const id = log.data.analysisId != null ? log.data.analysisId : "global";
      if (!grouped[id]) grouped[id] = [];
      grouped[id].push(log.data);
    }

    const analysisOutput = Object.entries(grouped)
      .map(([id, logs]) => {
        const sorted = logs.sort((a, b) => a.ts - b.ts);
         const lines = sorted.map(l => {
          if (l.event === "INFO_DEPTH") return `  depth${l.depth != null ? l.depth : "?"}`;
          return `  ${l.event}`;
        }).join("\n");
        return `Analysis #${id}\n${lines}`;
      })
      .join("\n\n") + "\n";

    console.log("GROUPED_ANALYSIS\n" + analysisOutput);

    console.log("DIAG_OBJECT", JSON.stringify(diag));
    console.log("SLIDER_CHANGE_LOGS", JSON.stringify(sliderChangeLogs));
    console.log("INFO_DEPTH_LOGS", JSON.stringify(depthLogs));
    console.log("RESOLVE_LOGS", JSON.stringify(resolveLogs));
    console.log("QUEUED_LOGS", JSON.stringify(queuedLogs));
    console.log("START_LOGS", JSON.stringify(startLogs));

    const sliderChangeTs = diag.sliderChangeTs;
    const postChangeResolves = resolveLogs.filter(l => l.ts >= sliderChangeTs);
    const firstResolveTs = postChangeResolves.length > 0 ? postChangeResolves[0].ts : null;

    const oldAnalysisDepths = depthLogs
      .filter(l => l.ts >= sliderChangeTs && (firstResolveTs === null || l.ts <= firstResolveTs))
      .map(l => l.data.depth)
      .filter(d => typeof d === "number");

    const maxDepth = oldAnalysisDepths.length > 0 ? Math.max(...oldAnalysisDepths) : -1;

    console.log("OLD_ANALYSIS_DEPTHS", JSON.stringify(oldAnalysisDepths));
    console.log("MAX_DEPTH", maxDepth);

    if (maxDepth > 17) {
      console.log("CONCLUSION: A. Old analysis continues producing higher depths (max=" + maxDepth + ")");
    } else if (maxDepth === 17) {
      console.log("CONCLUSION: B. Old analysis stops permanently at depth 17");
    } else {
      console.log("CONCLUSION: Max depth was " + maxDepth + " (unexpected)");
    }
  });
});
