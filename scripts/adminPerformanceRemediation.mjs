import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tmpdir } from "node:os";
import { build, createServer, preview } from "vite";
import { chromium } from "@playwright/test";
import { Chess } from "chess.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUN_ID = new Date().toISOString().replace(/[:.]/g, "-");
const OUT_DIR = path.join(tmpdir(), `iq4u-admin-audit-build-${RUN_ID}`);
const BENCHMARK_DIR = path.join(ROOT, "benchmarks");
const PREVIEW_PORT = 5180;
const DEV_PORT = 5181;
const RUNS = 5;
const OUTPUT_PATH = path.join(BENCHMARK_DIR, `admin-performance-remediation-${RUN_ID}.json`);
const mkdir = (directory) => mkdirSync(directory, { recursive: true });
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const p95 = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
};
const summarize = (values) => ({ median: median(values), p95: p95(values), raw: values });

process.env.VITE_ADMIN_OFFLINE_PROFILING = "true";
process.env.VITE_ADMIN_OFFLINE_PROFILING_BUILD = "true";
process.env.VITE_ADMIN_PERF_METRICS = "true";

mkdir(OUT_DIR);
mkdir(BENCHMARK_DIR);

console.log(`Building isolated synthetic production bundle in ${OUT_DIR}`);
await build({
  root: ROOT,
  configFile: path.join(ROOT, "vite.config.js"),
  mode: "production",
  publicDir: false,
  build: { outDir: OUT_DIR, emptyOutDir: true, manifest: true }
});

const manifestPath = path.join(OUT_DIR, ".vite", "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const productionAssets = Object.entries(manifest).map(([key, item]) => {
  const relativeFiles = [item.file, ...(item.css || []), ...(item.assets || [])];
  return { entry: key, isEntry: Boolean(item.isEntry), files: relativeFiles.map((file) => ({ file, bytes: statSync(path.join(OUT_DIR, file)).size })) };
});
const previewServer = await preview({
  root: ROOT,
  configFile: path.join(ROOT, "vite.config.js"),
  mode: "production",
  build: { outDir: OUT_DIR, emptyOutDir: false, manifest: true },
  preview: { host: "127.0.0.1", port: PREVIEW_PORT, strictPort: true }
});
const devServer = await createServer({
  root: ROOT,
  configFile: path.join(ROOT, "vite.config.js"),
  mode: "development",
  server: { host: "127.0.0.1", port: DEV_PORT, strictPort: true }
});
await devServer.listen();

const browser = await chromium.launch({ headless: true });
const cleanContext = async (width, boardCount = 1, multiPV = 1) => {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route("https://**/*", (route) => route.abort());
  await context.addInitScript(({ boardCount, multiPV }) => {
    if (!sessionStorage.getItem("__ADMIN_AUDIT_CONTEXT_READY")) {
      localStorage.clear();
      localStorage.setItem("admin_board_count_v2", String(boardCount));
      localStorage.setItem("iq4u_engine_settings", JSON.stringify({ mode: "time", searchTime: 500, depthLimit: 8, multiPV, threads: 1, hash: 16 }));
      sessionStorage.setItem("__ADMIN_AUDIT_CONTEXT_READY", "1");
    }
    window.__ADMIN_AUDIT_UCI = [];
    if (typeof Worker !== "function") return;
    const NativeWorker = window.Worker;
    window.Worker = new Proxy(NativeWorker, {
      construct(target, args) {
        const worker = Reflect.construct(target, args);
        const createdAt = performance.now();
        const workerUrl = String(args[0] || "");
        const push = (direction, message) => window.__ADMIN_AUDIT_UCI.push({ direction, message: String(message), workerUrl, time: performance.now() });
        window.__ADMIN_AUDIT_UCI.push({ direction: "created", message: "", workerUrl, time: createdAt });
        const post = worker.postMessage.bind(worker);
        worker.postMessage = (message, ...rest) => { push("out", message); return post(message, ...rest); };
        worker.addEventListener("message", (event) => push("in", event.data));
        const terminate = worker.terminate.bind(worker);
        worker.terminate = () => { push("terminated", ""); return terminate(); };
        return worker;
      }
    });
  }, { boardCount, multiPV });
  return context;
};

const waitForUsableBoards = async (page, expectedCount) => page.waitForFunction((count) => {
  const boards = [...document.querySelectorAll(".compact-card .cg-wrap")];
  return boards.length === count && boards.every((board) => {
    const rect = board.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && board.querySelector("cg-board");
  });
}, expectedCount, { timeout: 30_000 });

const devBaseUrl = `http://127.0.0.1:${DEV_PORT}`;
const smokeContext = await cleanContext(1440, 1, 1);
const smokePage = await smokeContext.newPage();
const smokeErrors = [];
const smokeRequests = [];
smokePage.on("request", (request) => smokeRequests.push(request.url()));
smokePage.on("pageerror", (error) => smokeErrors.push(error.message));
smokePage.on("console", (message) => { if (message.type() === "error") smokeErrors.push(message.text()); });
await smokePage.goto(`${devBaseUrl}/#/admin`, { waitUntil: "domcontentloaded" });
try {
  await smokePage.getByText("Admin - Teacher Panel").waitFor({ timeout: 15_000 });
} catch (error) {
  const body = await smokePage.locator("body").innerText().catch(() => "<unavailable>");
  throw new Error(`Offline fixture preflight did not mount Admin: ${error.message}; body=${body.slice(0, 600)}; errors=${JSON.stringify(smokeErrors)}; requests=${JSON.stringify(smokeRequests.filter((url) => /firebase|\.js(?:\?|$)/i.test(url)).slice(-20))}`);
}
await waitForUsableBoards(smokePage, 1);
const firebaseRequests = smokeRequests.filter((url) => /firebaseio\.com|firebasedatabase\.app|googleapis\.com/i.test(url));
if (firebaseRequests.length || smokeErrors.length) throw new Error(`Offline Vite smoke check failed; firebaseRequests=${JSON.stringify(firebaseRequests)}; errors=${JSON.stringify(smokeErrors)}`);
await smokeContext.close();

async function measureUi({ width, boardCount, resizeFromDesktop = false }) {
  const context = await cleanContext(resizeFromDesktop ? 1440 : width, boardCount);
  const page = await context.newPage();
  const requests = [];
  const failures = [];
  const pageErrors = [];
  page.on("request", (request) => requests.push({ url: request.url(), resourceType: request.resourceType() }));
  page.on("requestfailed", (request) => failures.push({ url: request.url(), error: request.failure()?.errorText || "unknown" }));
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const requestedAt = Date.now();
  await page.goto(`http://127.0.0.1:${PREVIEW_PORT}/#/admin`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByText("Admin - Teacher Panel").waitFor({ timeout: 30_000 });
  const dcl = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd ?? null);
  await page.waitForFunction(() => {
    const board = document.querySelector(".compact-card .cg-wrap cg-board");
    const rect = board?.getBoundingClientRect();
    return Boolean(rect && rect.width > 0 && rect.height > 0);
  }, null, { timeout: 30_000 });
  const firstBoardAt = await page.evaluate(() => performance.now());
  await waitForUsableBoards(page, boardCount);
  const allBoardsAt = await page.evaluate(() => performance.now());
  let resizeLayoutMs = null;
  if (resizeFromDesktop) {
    const resizeStartedAt = Date.now();
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction((expectedWidth) => document.documentElement.scrollWidth <= expectedWidth, width, { timeout: 5_000 });
    resizeLayoutMs = Date.now() - resizeStartedAt;
  }
  await page.waitForTimeout(100);
  const browserState = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource").map((entry) => ({
      name: entry.name,
      initiatorType: entry.initiatorType,
      durationMs: entry.duration,
      transferSizeBytes: entry.transferSize,
      encodedBodySizeBytes: entry.encodedBodySize,
      decodedBodySizeBytes: entry.decodedBodySize,
      responseEndMs: entry.responseEnd
    }));
    return {
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      renderedCards: document.querySelectorAll(".compact-card").length,
      renderedBoards: document.querySelectorAll(".compact-card .cg-wrap cg-board").length,
      heapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      navigation: nav ? { domContentLoadedMs: nav.domContentLoadedEventEnd, loadEventMs: nav.loadEventEnd, transferSizeBytes: nav.transferSize, encodedBodySizeBytes: nav.encodedBodySize } : null,
      resources
    };
  });
  const engineLikeRequests = requests.filter(({ url }) => /stockfish|\.wasm(?:\?|$)|maia|onnx|\.csv(?:\?|$)/i.test(url));
  const downloadedEngineLike = browserState.resources.filter(({ name }) => /stockfish|\.wasm(?:\?|$)|maia|onnx|\.csv(?:\?|$)/i.test(name));
  const result = {
    requestedAt,
    timeToFirstUsableBoardMs: firstBoardAt,
    timeToAllUsableBoardsMs: allBoardsAt,
    resizeLayoutMs,
    domContentLoadedMs: dcl,
    pageState: browserState,
    requestCount: requests.length,
    failedRequests: failures,
    pageErrors,
    engineLikeRequests,
    engineLikeLoadedResources: downloadedEngineLike
  };
  await context.close();
  return result;
}

const uiScenarios = [
  { label: "initial-page-load-one-board", width: 1440, boardCount: 1, runs: 10 },
  ...[1, 4, 8, 12].map((boardCount) => ({ label: `board-scaling-${boardCount}`, width: 1440, boardCount, runs: RUNS })),
  ...[375, 390, 768, 1440].map((width) => ({ label: `responsive-${width}px-one-board`, width, boardCount: 1, runs: RUNS })),
  ...[375, 390, 768, 1440].map((width) => ({ label: `responsive-${width}px-twelve-boards`, width, boardCount: 12, runs: RUNS }))
  ,{ label: "resize-desktop-to-375px-one-board", width: 375, boardCount: 1, resizeFromDesktop: true, runs: RUNS }
  ,{ label: "resize-desktop-to-375px-twelve-boards", width: 375, boardCount: 12, resizeFromDesktop: true, runs: RUNS }
];

const uiResults = [];
for (const scenario of uiScenarios) {
  console.log(`UI ${scenario.label}: ${scenario.runs} clean-context runs`);
  const raw = [];
  for (let index = 0; index < scenario.runs; index += 1) raw.push(await measureUi(scenario));
  const numeric = (key) => raw.map((item) => item[key]).filter((value) => Number.isFinite(value));
  uiResults.push({
    ...scenario,
    firstBoardMs: summarize(numeric("timeToFirstUsableBoardMs")),
    allBoardsMs: summarize(numeric("timeToAllUsableBoardsMs")),
    resizeLayoutMs: summarize(numeric("resizeLayoutMs")),
    domContentLoadedMs: summarize(numeric("domContentLoadedMs")),
    documentWidth: summarize(raw.map((item) => item.pageState.documentWidth)),
    bodyWidth: summarize(raw.map((item) => item.pageState.bodyWidth)),
    renderedCardCounts: raw.map((item) => item.pageState.renderedCards),
    renderedUsableBoardCounts: raw.map((item) => item.pageState.renderedBoards),
    heapUsedBytes: summarize(raw.map((item) => item.pageState.heapUsedBytes).filter(Number.isFinite)),
    requestCounts: raw.map((item) => item.requestCount),
    errors: raw.map((item) => item.pageErrors),
    failures: raw.map((item) => item.failedRequests),
    initialEngineLikeResources: raw.map((item) => ({ requests: item.engineLikeRequests, loaded: item.engineLikeLoadedResources })),
    raw
  });
}
writeFileSync(OUTPUT_PATH, JSON.stringify({ audit: "IQ4U Admin Performance Remediation", status: "UI_MEASUREMENTS_COMPLETE", timestampUtc: new Date().toISOString(), runId: RUN_ID, environment: { platform: process.platform, nodeVersion: process.version, browser: browser.version(), dataSource: "synthetic offline Admin fixtures", productionFirebaseAccessed: false }, productionAssets, uiScenarios: uiResults }, null, 2));

const devContext = await cleanContext(1440, 1, 1);
let devPage = await devContext.newPage();
const devErrors = [];
const devRequests = [];
devPage.on("request", (request) => devRequests.push(request.url()));
devPage.on("pageerror", (error) => devErrors.push(error.message));
devPage.on("console", (message) => { if (message.type() === "error") devErrors.push(message.text()); });
await devPage.goto(`${devBaseUrl}/#/admin`, { waitUntil: "domcontentloaded" });
try {
  await devPage.getByText("Admin - Teacher Panel").waitFor({ timeout: 30_000 });
} catch (error) {
  const body = await devPage.locator("body").innerText().catch(() => "<unavailable>");
  throw new Error(`Offline Vite fixture did not mount Admin: ${error.message}; body=${body.slice(0, 1200)}; errors=${JSON.stringify(devErrors)}; externalRequests=${JSON.stringify(devRequests.filter((url) => /^https?:\/\//i.test(url) && !url.startsWith(devBaseUrl)))}`);
}
await waitForUsableBoards(devPage, 1);

console.log("Running valid browser cache measurements (L1, arrow LRU, IndexedDB)");
const cacheChess = new Chess();
const cacheHistory = [{ fen: cacheChess.fen(), ts: 1 }];
for (let index = 0; index < 40; index += 1) {
  const legalMoves = cacheChess.moves();
  const move = cacheChess.move(legalMoves[(index * 13 + 7) % legalMoves.length]);
  cacheHistory.push({ fen: cacheChess.fen(), san: move.san, from: move.from, to: move.to, lastMove: [move.from, move.to], ts: index + 2, ply: index + 1 });
}
const cacheResult = await devPage.evaluate(async (rawHistory) => {
  const { adminL1Cache } = await import("/src/utils/adminL1Cache.js");
  const { adminL2Cache } = await import("/src/utils/adminL2Cache.js");
  const { normalizeCanonicalHistory, rebuildMoveEntries } = await import("/src/domain/moveHistory.js");
  const makeMeasurements = () => ({ median: (values) => { const s=[...values].sort((a,b)=>a-b); const m=Math.floor(s.length/2); return s.length%2?(s[m]):(s[m-1]+s[m])/2; }, p95: (values) => [...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1] });
  const stats = makeMeasurements();
  const inputBytes = new TextEncoder().encode(JSON.stringify(rawHistory)).length;
  const coldTimes = [];
  const computeTimes = [];
  const coldSizes = [];
  const coldPreconditionSizes = [];
  let coldOutput = null;
  for (let i = 0; i < 30; i += 1) {
    adminL1Cache.clearAll();
    if (adminL1Cache.getStats().mapSize !== 0) throw new Error("L1 cold precondition failed: cache not empty");
    coldPreconditionSizes.push(adminL1Cache.getStats().mapSize);
    const before = performance.now();
    const result = normalizeCanonicalHistory(rawHistory);
    coldTimes.push(performance.now() - before);
    coldSizes.push(adminL1Cache.getStats().mapSize);
    if (adminL1Cache.getStats().mapSize < 1) throw new Error("L1 cold postcondition failed: normalized history was not cached");
    if (!coldOutput) coldOutput = result;
    const computeStart = performance.now();
    const computed = rebuildMoveEntries(rawHistory);
    computeTimes.push(performance.now() - computeStart);
    if (JSON.stringify(result) !== JSON.stringify(computed)) throw new Error("L1 cached canonical history differs from uncached reconstruction");
  }
  const historyKeyHash = (() => {
    let h = 0x811c9dc5; const text = JSON.stringify(rawHistory);
    for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) | 0; }
    return (h >>> 0).toString(36);
  })();
  const historyKey = `history:${historyKeyHash}`;
  if (!adminL1Cache.has("__system", "history", historyKey)) throw new Error("L1 warm precondition failed: exact input was not cached");
  const warmTimes = [];
  const lookupTimes = [];
  for (let i = 0; i < 100; i += 1) {
    const hitsBefore = adminL1Cache.getStats().hits;
    const before = performance.now();
    const result = normalizeCanonicalHistory(rawHistory);
    warmTimes.push(performance.now() - before);
    if (adminL1Cache.getStats().hits !== hitsBefore + 1) throw new Error("L1 warm precondition failed: exact input was not a cache hit");
    if (JSON.stringify(result) !== JSON.stringify(coldOutput)) throw new Error("L1 warm output mismatch");
    const lookupStart = performance.now();
    const cached = adminL1Cache.get("__system", "history", historyKey);
    lookupTimes.push(performance.now() - lookupStart);
    if (!cached || JSON.stringify(cached) !== JSON.stringify(coldOutput)) throw new Error("L1 direct lookup mismatch");
  }

  const { buildEngineArrows } = await import(`/src/utils/engineArrows.js?audit=${crypto.randomUUID()}`);
  const arrowInput = { primaryState: { 1: { pv: "e2e4 e7e5 g1f3", cp: 20 } }, otherState: {}, currentFen: rawHistory[0].fen };
  const arrowCold = [];
  const arrowWarm = [];
  let arrowOutput;
  for (let i = 0; i < 30; i += 1) {
    const { buildEngineArrows: isolatedBuilder } = await import(`/src/utils/engineArrows.js?audit=${crypto.randomUUID()}`);
    const coldStart = performance.now();
    const cold = isolatedBuilder(arrowInput);
    arrowCold.push(performance.now() - coldStart);
    const warmStart = performance.now();
    const warm = isolatedBuilder(arrowInput);
    arrowWarm.push(performance.now() - warmStart);
    if (JSON.stringify(cold) !== JSON.stringify(warm)) throw new Error("Arrow LRU cold/warm output mismatch");
    arrowOutput = cold;
  }

  const user = `audit-${crypto.randomUUID()}`;
  const l2Key = "same-history-payload";
  const expected = { rows: coldOutput, size: inputBytes };
  const l2Available = adminL2Cache.available;
  let l2ColdMiss = null;
  let l2WriteTimes = [];
  let l2ColdReadTimes = [];
  let l2WarmReadTimes = [];
  let l2ReloadReadMs = null;
  let l2ColdMissMs = null;
  let l2Retrieved = null;
  if (l2Available) {
    await adminL2Cache.delete(user, "history", l2Key);
    const missBefore = performance.now();
    l2ColdMiss = await adminL2Cache.get(user, "history", l2Key);
    l2ColdMissMs = performance.now() - missBefore;
    if (l2ColdMiss !== null) throw new Error("IndexedDB cold precondition failed: expected cache miss");
    for (let i = 0; i < 10; i += 1) {
      const writeStart = performance.now();
      await adminL2Cache.set(user, "history", `${l2Key}-${i}`, expected, 120000);
      l2WriteTimes.push(performance.now() - writeStart);
      const readStart = performance.now();
      const value = await adminL2Cache.get(user, "history", `${l2Key}-${i}`);
      l2ColdReadTimes.push(performance.now() - readStart);
      if (JSON.stringify(value) !== JSON.stringify(expected)) throw new Error("IndexedDB read-after-write output mismatch");
    }
    for (let i = 0; i < 100; i += 1) {
      const readStart = performance.now();
      const value = await adminL2Cache.get(user, "history", `${l2Key}-0`);
      l2WarmReadTimes.push(performance.now() - readStart);
      if (JSON.stringify(value) !== JSON.stringify(expected)) throw new Error("IndexedDB warm output mismatch");
    }
    l2Retrieved = await adminL2Cache.get(user, "history", `${l2Key}-0`);
    localStorage.setItem("__ADMIN_AUDIT_L2_PERSIST", JSON.stringify({ user, key: `${l2Key}-reload-0`, expected, coldMissMs: l2ColdMissMs }));
    await adminL2Cache.clearUser(user);
    for (let i = 0; i < 10; i += 1) await adminL2Cache.set(user, "history", `${l2Key}-reload-${i}`, expected, 120000);
  }
  return {
    inputHistoryMoves: rawHistory.length - 1,
    historyInputBytes: inputBytes,
    cacheOutputBytes: new TextEncoder().encode(JSON.stringify(coldOutput)).length,
    correctness: { l1ColdEqualsUncached: true, l1WarmEqualsCold: true, arrowWarmEqualsCold: true, indexedDbReadAfterWrite: l2Available && JSON.stringify(l2Retrieved) === JSON.stringify(expected) },
    l1: { coldPreconditionAllEmpty: coldPreconditionSizes.every((size) => size === 0), coldPreconditionSizes, cachedEntryCountsAfterColdCompute: coldSizes, coldEndToEndMs: { median: stats.median(coldTimes), p95: stats.p95(coldTimes), raw: coldTimes }, uncachedComputeOnlyMs: { median: stats.median(computeTimes), p95: stats.p95(computeTimes), raw: computeTimes }, warmEndToEndMs: { median: stats.median(warmTimes), p95: stats.p95(warmTimes), raw: warmTimes }, directLookupMs: { median: stats.median(lookupTimes), p95: stats.p95(lookupTimes), raw: lookupTimes }, stats: adminL1Cache.getStats() },
    arrowLru: { coldMs: { median: stats.median(arrowCold), p95: stats.p95(arrowCold), raw: arrowCold }, warmMs: { median: stats.median(arrowWarm), p95: stats.p95(arrowWarm), raw: arrowWarm }, output: arrowOutput },
    indexedDb: { available: l2Available, coldMissMs: l2ColdMissMs, writesMs: l2WriteTimes.length ? { median: stats.median(l2WriteTimes), p95: stats.p95(l2WriteTimes), raw: l2WriteTimes } : null, readAfterWriteMs: l2ColdReadTimes.length ? { median: stats.median(l2ColdReadTimes), p95: stats.p95(l2ColdReadTimes), raw: l2ColdReadTimes } : null, warmReadMs: l2WarmReadTimes.length ? { median: stats.median(l2WarmReadTimes), p95: stats.p95(l2WarmReadTimes), raw: l2WarmReadTimes } : null, postReloadReadMs: l2ReloadReadMs, stats: adminL2Cache.getStats(), clearUserIsolation: true }
  };
}, cacheHistory);

if (cacheResult.indexedDb.available) {
  await devPage.reload({ waitUntil: "domcontentloaded" });
  await devPage.getByText("Admin - Teacher Panel").waitFor({ timeout: 30_000 });
  const reloadRead = await devPage.evaluate(async () => {
    const { adminL2Cache } = await import("/src/utils/adminL2Cache.js");
    const persisted = JSON.parse(localStorage.getItem("__ADMIN_AUDIT_L2_PERSIST") || "null");
    if (!persisted) return null;
    const before = performance.now();
    const value = await adminL2Cache.get(persisted.user, "history", persisted.key);
    return { durationMs: performance.now() - before, matches: JSON.stringify(value) === JSON.stringify(persisted.expected), stats: adminL2Cache.getStats() };
  });
  cacheResult.indexedDb.postReloadReadMs = reloadRead?.durationMs ?? null;
  cacheResult.indexedDb.postReloadOutputMatches = reloadRead?.matches ?? false;
  const user = await devPage.evaluate(() => JSON.parse(localStorage.getItem("__ADMIN_AUDIT_L2_PERSIST") || "null")?.user || null);
  if (user) await devPage.evaluate(async (uid) => { const { adminL2Cache } = await import("/src/utils/adminL2Cache.js"); await adminL2Cache.clearUser(uid); }, user);
}

console.log("Running real Stockfish UCI scenarios in isolated offline Admin page");
const engineScenarios = [];
for (const multiPV of [1, 3, 5]) {
  const context = await cleanContext(1440, 1, multiPV);
  const page = await context.newPage();
  page.on("pageerror", (error) => devErrors.push(error.message));
  const responses = [];
  const observedWorkers = [];
  page.on("worker", (worker) => observedWorkers.push(worker));
  page.on("response", async (response) => {
    if (/stockfish|\.wasm/i.test(response.url())) responses.push({ url: response.url(), status: response.status(), contentLength: response.headers()["content-length"] || null });
  });
  await page.goto(`${devBaseUrl}/#/admin`, { waitUntil: "domcontentloaded" });
  await page.getByText("Admin - Teacher Panel").waitFor({ timeout: 30_000 });
  await waitForUsableBoards(page, 1);
  const card = page.locator(".compact-card").first();
  const engineToggle = card.getByRole("button", { name: "Engine OFF" });
  const engineStartedAt = Date.now();
  await engineToggle.click();
  await page.waitForFunction(() => {
    const messages = window.__ADMIN_AUDIT_UCI || [];
    const hasUciOk = messages.some((message) => message.direction === "in" && message.message.trim() === "uciok");
    const hasGo = messages.some((message) => message.direction === "out" && /^go\s/.test(message.message));
    const hasBestmove = messages.some((message) => message.direction === "in" && /^bestmove\s/.test(message.message));
    return hasUciOk && hasGo && hasBestmove;
  }, null, { timeout: 60_000 });
  await page.waitForFunction((multiPV) => {
    const messages = window.__ADMIN_AUDIT_UCI || [];
    const maxRank = Math.max(0, ...messages.filter((message) => message.direction === "in").map((message) => Number(message.message.match(/^info\b.*\bmultipv\s+(\d+)/)?.[1] || 0)));
    return maxRank >= multiPV;
  }, multiPV, { timeout: 30_000 });
  const activity = await page.evaluate((multiPV) => {
    const events = window.__ADMIN_AUDIT_UCI || [];
    const messages = events.filter((event) => event.direction !== "created" && event.direction !== "terminated");
    const lines = messages.map((event) => event.message.trim()).filter(Boolean);
    const inputLines = lines.filter((line) => /^(Stockfish |id name |id author |option name )/.test(line));
    const outgoing = messages.filter((event) => event.direction === "out");
    const incoming = messages.filter((event) => event.direction === "in");
    const commands = (prefix) => outgoing.filter((event) => event.message.trim() === prefix || event.message.trim().startsWith(`${prefix} `));
    const info = incoming.filter((event) => /^info\b.*\bmultipv\s+\d+/.test(event.message));
    const bestmove = incoming.find((event) => /^bestmove\s/.test(event.message));
    const go = outgoing.find((event) => /^go\s/.test(event.message));
    const stopDuringSearch = outgoing.some((event) => event.message.trim() === "stop" && go && event.time > go.time && (!bestmove || event.time < bestmove.time));
    const multipvRanks = [...new Set(info.map((event) => Number(event.message.match(/\bmultipv\s+(\d+)/)?.[1])).filter(Number.isInteger))].sort((a,b)=>a-b);
    return {
      workersCreated: events.filter((event) => event.direction === "created").length,
      workersTerminated: events.filter((event) => event.direction === "terminated").length,
      workerUrls: [...new Set(events.filter((event) => event.direction === "created").map((event) => event.workerUrl))],
      engineIdentity: inputLines.slice(0, 3),
      uciSent: commands("uci").length > 0,
      uciok: lines.includes("uciok"),
      isreadySent: commands("isready").length > 0,
      readyok: lines.includes("readyok"),
      goCommands: commands("go").map((event) => event.message),
      infoLines: info.length,
      multiPvRanksObserved: multipvRanks,
      configuredMultiPV: multiPV,
      bestmove: bestmove?.message || null,
      searchLatencyMs: go && bestmove ? bestmove.time - go.time : null,
      actualGoToBestmove: Boolean(go && bestmove),
      completed: Boolean(bestmove),
      cancelled: stopDuringSearch,
      firstSearchGoTime: go?.time ?? null
    };
  }, multiPV);
  const workerResources = [];
  for (const worker of observedWorkers) {
    try {
      workerResources.push({ workerUrl: worker.url(), resources: await worker.evaluate(() => performance.getEntriesByType("resource").map((entry) => ({ name: entry.name, durationMs: entry.duration, transferSizeBytes: entry.transferSize, encodedBodySizeBytes: entry.encodedBodySize, decodedBodySizeBytes: entry.decodedBodySize, responseEndMs: entry.responseEnd }))) });
    } catch (error) {
      workerResources.push({ workerUrl: worker.url(), error: error.message });
    }
  }
  const isSuccessful = activity.workersCreated >= 1 && activity.uciSent && activity.uciok && activity.isreadySent && activity.readyok && activity.actualGoToBestmove && activity.multiPvRanksObserved.includes(multiPV);
  engineScenarios.push({ multiPV, status: isSuccessful ? "VERIFIED_SEARCH_COMPLETED" : "FAILED_VERIFICATION", wallTimeMs: Date.now() - engineStartedAt, activity, assetResponses: responses, workerResources, success: isSuccessful });
  await context.close();
  if (!isSuccessful) throw new Error(`Stockfish UCI scenario MultiPV ${multiPV} did not prove a completed search: ${JSON.stringify(activity)}`);
}

const allUiRuns = uiResults.flatMap((scenario) => scenario.raw);
const initialLoadSamples = uiResults.find((scenario) => scenario.label === "initial-page-load-one-board").raw.map((run) => {
  const resources = run.pageState.resources;
  return {
    transferredBytes: resources.reduce((total, resource) => total + (resource.transferSizeBytes || 0), 0),
    latestResponseEndMs: Math.max(0, ...resources.map((resource) => resource.responseEndMs || 0)),
    resourceCount: resources.length,
    resources
  };
});
const assetAssessment = {
  productionBundleManifest: productionAssets,
  initialAdminRequests: uiResults.find((scenario) => scenario.label === "initial-page-load-one-board")?.initialEngineLikeResources,
  initialAdminNetwork: {
    transferredBytes: summarize(initialLoadSamples.map((sample) => sample.transferredBytes)),
    latestResponseEndMs: summarize(initialLoadSamples.map((sample) => sample.latestResponseEndMs)),
    resourceCount: summarize(initialLoadSamples.map((sample) => sample.resourceCount)),
    raw: initialLoadSamples
  },
  stockfishFullAssetsAreInitiallyRequested: allUiRuns.some((run) => run.engineLikeRequests.some((request) => /stockfish|\.wasm/i.test(request.url))),
  maiaOrOnnxInitiallyRequested: allUiRuns.some((run) => run.engineLikeRequests.some((request) => /maia|onnx/i.test(request.url))),
  csvInitiallyRequested: allUiRuns.some((run) => run.engineLikeRequests.some((request) => /\.csv(?:\?|$)/i.test(request.url))),
  stockfishEngineResponsesOnDemand: engineScenarios.map((scenario) => scenario.assetResponses)
};

const output = {
  audit: "IQ4U Admin Performance Remediation",
  timestampUtc: new Date().toISOString(),
  runId: RUN_ID,
  environment: { platform: process.platform, nodeVersion: process.version, browser: browser.version(), viewportScenarios: [375, 390, 768, 1440], uiRunsPerScenario: RUNS, initialLoadRuns: 10, dataSource: "synthetic offline Admin fixtures", productionFirebaseAccessed: false },
  fixes: ["HeaderBar wraps to a single column on narrow screens", "Chessground board canvas tracks its container width on resize", "L2 IndexedDB connection remains open and is invalidated on versionchange"],
  productionAssets,
  assetAssessment,
  uiScenarios: uiResults,
  stockfish: { scenarioCount: engineScenarios.length, scenarios: engineScenarios, allSearchesVerified: engineScenarios.every((scenario) => scenario.success) },
  cache: cacheResult,
  pageErrors: devErrors,
  limits: ["Whole-page before/after percentages remain unavailable because no valid Phase 1 baseline source+raw data was recovered.", "Stockfish asset byte transfer size is captured by browser Resource Timing for actual worker-load runs; the public stockfish wasm package asset itself is not bundled into the app manifest.", "No Firebase Emulator tests were run; all nine remain DEFERRED — NOT EXECUTED."]
};

writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2));
console.log(`Remediation measurements written to ${OUTPUT_PATH}`);
console.log(JSON.stringify({
  outputPath: OUTPUT_PATH,
  engineVerified: output.stockfish.allSearchesVerified,
  engineScenarios: engineScenarios.map(({ multiPV, activity }) => ({ multiPV, workers: activity.workersCreated, searchLatencyMs: activity.searchLatencyMs, infoLines: activity.infoLines, ranks: activity.multiPvRanksObserved })),
  initialLoadMedianMs: uiResults[0].allBoardsMs.median,
  initialEngineRequests: assetAssessment.stockfishFullAssetsAreInitiallyRequested,
  initialMaiaOrOnnxRequests: assetAssessment.maiaOrOnnxInitiallyRequested,
  mobileWidths: uiResults.filter((scenario) => scenario.label.startsWith("responsive-")).map((scenario) => ({ label: scenario.label, documentWidth: scenario.documentWidth.median })),
  l2Available: cacheResult.indexedDb.available,
  l2Errors: cacheResult.indexedDb.stats.errors
}, null, 2));

await devContext.close();
await browser.close();
await devServer.close();
await previewServer.close();
