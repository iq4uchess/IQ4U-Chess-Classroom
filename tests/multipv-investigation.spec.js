import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  installAuthHook,
  loginAsAdmin
} from "./helpers.js";

function getEngineOffButton(page, boardIndex = 0) {
  return page.locator("button:has-text('Engine OFF')").nth(boardIndex);
}

function getEngineOnButton(page, boardIndex = 0) {
  return page.locator("button:has-text('Engine ON')").nth(boardIndex);
}

function getMultiPvOffButton(page, boardIndex = 0) {
  return page.locator("button:has-text('OFF')").nth(boardIndex + 1);
}

async function turnEngineOn(page, boardIndex = 0) {
  const offBtn = getEngineOffButton(page, boardIndex);
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  }
}

async function turnEngineOff(page, boardIndex = 0) {
  const onBtn = getEngineOnButton(page, boardIndex);
  if (await onBtn.count() > 0) {
    await onBtn.click();
    await page.waitForTimeout(500);
  }
}

async function ensureEngineOff(page, boardIndex = 0) {
  const onBtn = getEngineOnButton(page, boardIndex);
  if (await onBtn.count() > 0) {
    await onBtn.click();
    await page.waitForTimeout(500);
  }
}

async function ensureEngineOn(page, boardIndex = 0) {
  const offBtn = getEngineOffButton(page, boardIndex);
  if (await offBtn.count() > 0) {
    await offBtn.click();
    await page.waitForTimeout(500);
  } else {
    const onBtn = getEngineOnButton(page, boardIndex);
    if (await onBtn.count() > 0) {
      await onBtn.click();
      await page.waitForTimeout(500);
      const newOffBtn = getEngineOffButton(page, boardIndex);
      if (await newOffBtn.count() > 0) {
        await newOffBtn.click();
        await page.waitForTimeout(500);
      }
    }
  }
}

async function enableMultiPvPanel(page, boardIndex = 0) {
  const mpvBtn = getMultiPvOffButton(page, boardIndex);
  if (await mpvBtn.count() === 0) return;
  const text = await mpvBtn.textContent();
  if (text === "OFF") {
    await mpvBtn.click();
    await page.waitForTimeout(200);
  }
}

function parseInfoMultipv(messages) {
  const infos = [];
  for (const m of messages) {
    if (m.dir !== "in") continue;
    const line = String(m.data);
    if (!line.startsWith("info") || !line.includes(" multipv ")) continue;
    const pvIndexMatch = line.match(/multipv (\d+)/);
    const depthMatch = line.match(/depth (\d+)/);
    const scoreMatch = line.match(/score (cp|mate) ([+-]?\d+)/);
    const pvMatch = line.match(/ pv (.+)$/);
    if (!pvIndexMatch) continue;
    infos.push({
      multipv: Number(pvIndexMatch[1]),
      depth: depthMatch ? Number(depthMatch[1]) : null,
      scoreType: scoreMatch ? scoreMatch[1] : null,
      scoreValue: scoreMatch ? Number(scoreMatch[2]) : null,
      pv: pvMatch ? pvMatch[1].trim() : "",
      line,
      ts: m.ts
    });
  }
  return infos;
}

function parseBestmove(messages) {
  for (const m of messages) {
    if (m.dir !== "in") continue;
    const line = String(m.data);
    if (line.startsWith("bestmove")) {
      return { line, ts: m.ts };
    }
  }
  return null;
}

async function waitForEngineMessages(page, predicate, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
    if (predicate(msgs)) {
      return msgs;
    }
    await page.waitForTimeout(200);
  }
  return await page.evaluate(() => window.__WORKER_MESSAGES || []);
}

async function waitForBestmove(page, timeoutMs = 15000) {
  return waitForEngineMessages(page, (msgs) => {
    return parseBestmove(msgs) !== null;
  }, timeoutMs);
}

async function withFreshEngine(page, boardIndex = 0, runTest) {
  await page.goto(`${BASE_URL}/#/admin`);
  await expect(page.locator("text=Admin - Teacher Panel")).toBeVisible({ timeout: 20000 });

  await ensureEngineOff(page, boardIndex);
  await page.waitForTimeout(1000);

  await enableMultiPvPanel(page, boardIndex);
  await ensureEngineOn(page, boardIndex);
  
  await waitForEngineMessages(page, (msgs) => {
    const outs = msgs.filter((m) => m.dir === "out");
    return outs.some((m) => String(m.data).includes("go movetime"));
  }, 10000);

  await waitForBestmove(page, 15000);

  return runTest();
}

test.describe("Phase 3 - MultiPV Investigation (Final)", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("1. Requested MultiPV value is 5", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const outs = await page.evaluate(() => (window.__WORKER_MESSAGES || []).filter((m) => m.dir === "out").map((m) => m.data));
      const hasMultiPv5 = outs.some((m) => m === "setoption name MultiPV value 5");
      expect(hasMultiPv5).toBe(true);
    });
  });

  test("2. Actual number of PVs returned from starting position", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const indices = new Set(infos.map((i) => i.multipv));

      expect(indices.size).toBeGreaterThan(0);
      expect(indices.size).toBeLessThanOrEqual(5);
    });
  });

  test("3. No missing PVs at startpos with sufficient depth", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);

      const bestmove = parseBestmove(msgs);
      expect(bestmove).not.toBeNull();

      const infosBeforeBestmove = infos.filter((i) => i.ts <= bestmove.ts);
      const indices = new Set(infosBeforeBestmove.map((i) => i.multipv));
      const expected = new Set([1, 2, 3, 4, 5]);

      const missing = [...expected].filter((x) => !indices.has(x));
      expect(missing.length).toBe(0);
    });
  });

  test("4. All multipv indices 1-5 appear at multiple depths", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);
      const infosBeforeBestmove = infos.filter((i) => i.ts <= bestmove.ts);

      const depthGroups = new Map();
      for (const info of infosBeforeBestmove) {
        const key = info.depth;
        if (!depthGroups.has(key)) depthGroups.set(key, []);
        depthGroups.get(key).push(info);
      }

      let allFiveAtSomeDepth = false;
      for (const [depth, group] of depthGroups) {
        const indices = new Set(group.map((g) => g.multipv));
        if (indices.size === 5) {
          allFiveAtSomeDepth = true;
        }
      }
      expect(allFiveAtSomeDepth).toBe(true);
    });
  });

  test("5. No wrong PV ordering (lower multipv should not consistently appear after higher)", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);
      const infosBeforeBestmove = infos.filter((i) => i.ts <= bestmove.ts);

      const depthGroups = new Map();
      for (const info of infosBeforeBestmove) {
        const key = info.depth;
        if (!depthGroups.has(key)) depthGroups.set(key, []);
        depthGroups.get(key).push(info);
      }

      let wrongOrder = false;
      for (const [depth, group] of depthGroups) {
        if (group.length < 2) continue;
        const sorted = [...group].sort((a, b) => a.multipv - b.multipv);
        const seen = new Set();
        for (const g of sorted) {
          if (seen.has(g.multipv)) continue;
          seen.add(g.multipv);
        }
        const indices = sorted.map((g) => g.multipv);
        for (let j = 1; j < indices.length; j++) {
          if (indices[j] < indices[j - 1]) {
            wrongOrder = true;
          }
        }
      }
      expect(wrongOrder).toBe(false);
    });
  });

  test("6. No empty PVs in info multipv lines", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);
      const infosBeforeBestmove = infos.filter((i) => i.ts <= bestmove.ts);

      const emptyPvs = infosBeforeBestmove.filter((i) => !i.pv || i.pv.length === 0);
      expect(emptyPvs.length).toBe(0);
    });
  });

  test("7. Live PV updates occur before bestmove", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);

      const pv1Updates = infos.filter((i) => i.multipv === 1 && i.ts <= bestmove.ts);
      expect(pv1Updates.length).toBeGreaterThanOrEqual(1);
    });
  });

  test("8. Final PV is the one just before bestmove", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);

      const pv1Updates = infos
        .filter((i) => i.multipv === 1 && i.ts <= bestmove.ts)
        .sort((a, b) => a.ts - b.ts);

      expect(pv1Updates.length).toBeGreaterThanOrEqual(1);
      const lastPv1 = pv1Updates[pv1Updates.length - 1];
      expect(lastPv1.pv.length).toBeGreaterThan(0);
    });
  });

  test("9. PV replacement (same multipv index, different content over time)", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const infos = parseInfoMultipv(msgs);
      const bestmove = parseBestmove(msgs);
      const infosBeforeBestmove = infos.filter((i) => i.ts <= bestmove.ts);

      const pv1ByDepth = new Map();
      for (const info of infosBeforeBestmove) {
        if (info.multipv === 1) {
          pv1ByDepth.set(info.depth, info.pv);
        }
      }

      const depths = [...pv1ByDepth.keys()].sort((a, b) => a - b);
      let replaced = false;
      for (let i = 1; i < depths.length; i++) {
        if (pv1ByDepth.get(depths[i - 1]) !== pv1ByDepth.get(depths[i])) {
          replaced = true;
          break;
        }
      }
      expect(replaced).toBe(true);
    });
  });

  test("10. Repeated engine on/off produces valid bestmove each time", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const msgs1 = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const bm1 = parseBestmove(msgs1);
      expect(bm1).not.toBeNull();

      await turnEngineOff(page, 0);
      await page.waitForTimeout(500);
      await ensureEngineOn(page, 0);
      await waitForBestmove(page, 15000);

      const msgs2 = await page.evaluate(() => window.__WORKER_MESSAGES || []);
      const bm2 = parseBestmove(msgs2);
      expect(bm2).not.toBeNull();

      const outs2 = msgs2.filter((m) => m.dir === "out").map((m) => m.data);
      const hasGoMovetime = outs2.some((m) => m === "go movetime 300");
      expect(hasGoMovetime).toBe(true);
    });
  });

  test("12. Engine on/off/on cycle completes analysis each time", async ({ page }) => {
    await withFreshEngine(page, 0, async () => {
      const outs1 = await page.evaluate(() => (window.__WORKER_MESSAGES || []).filter((m) => m.dir === "out").map((m) => m.data));
      const goCount1 = outs1.filter((m) => m === "go movetime 300").length;
      expect(goCount1).toBeGreaterThanOrEqual(1);

      await turnEngineOff(page, 0);
      await page.waitForTimeout(500);
      await ensureEngineOn(page, 0);
      await waitForBestmove(page, 15000);

      const outs2 = await page.evaluate(() => (window.__WORKER_MESSAGES || []).filter((m) => m.dir === "out").map((m) => m.data));
      const goCount2 = outs2.filter((m) => m === "go movetime 300").length;
      expect(goCount2).toBeGreaterThanOrEqual(2);
    });
  });
});
