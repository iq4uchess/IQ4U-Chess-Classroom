import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { ACTIVE_STOCKFISH_PROFILE as profile } from "../src/engine/stockfish/assetConfig.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const packageBin = resolve(root, "node_modules/stockfish/bin");
const publicEngine = resolve(root, "public/engine");
const outputDir = resolve(root, "benchmarks/stockfish-lite-migration");
const runId = new Date().toISOString().replaceAll(":", "-");
const rawPath = resolve(outputDir, `browser-worker-${runId}.json`);
const hashChoices = [16, 32, 64, 128, 256, 512, 1024];
const searchMovesProbeOnly = process.argv.includes("--searchmoves-probe-only");
const memoryFailureProbeOnly = process.argv.includes("--memory-failure-probe-only");
const assets = new Map([
  ["/full.js", resolve(packageBin, "stockfish-19-single.js")],
  ["/full.wasm", resolve(packageBin, "stockfish-19-single.wasm")],
  ["/lite.js", resolve(publicEngine, profile.workerFile)],
  ["/lite.wasm", resolve(publicEngine, profile.wasmFile)],
]);
const createHashFromFile = (path) => createHash("sha256").update(readFileSync(path)).digest("hex").toUpperCase();

for (const [url, path] of assets) {
  if (!existsSync(path)) throw new Error(`Missing engine asset for ${url}: ${path}`);
}
mkdirSync(outputDir, { recursive: true });

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>Stockfish worker audit</body></html>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if (path === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  const filePath = assets.get(path);
  if (!filePath) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  const isWasm = path.endsWith(".wasm");
  response.writeHead(200, {
    "content-type": isWasm ? "application/wasm" : "text/javascript; charset=utf-8",
    "cache-control": "no-store",
    "content-length": String(readFileSync(filePath).byteLength),
  });
  response.end(readFileSync(filePath));
});

function browserProcessMemory(cdp) {
  try {
    const result = cdp.send("SystemInfo.getProcessInfo");
    return result.then(({ processInfo = [] }) => {
      const ids = processInfo.map((entry) => entry.id).filter(Number.isInteger);
      if (!ids.length) return { processInfo, sampledWorkingSetBytes: null };
      const command = `$ids = @(${ids.join(",")}); (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum`;
      const sample = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], {
        encoding: "utf8",
        timeout: 10000,
        windowsHide: true,
      });
      const bytes = Number(String(sample.stdout || "").trim());
      return {
        processInfo,
        sampledWorkingSetBytes: Number.isFinite(bytes) ? bytes : null,
        sampleError: sample.error?.message || sample.stderr?.trim() || null,
      };
    });
  } catch (error) {
    return Promise.resolve({ processInfo: [], sampledWorkingSetBytes: null, sampleError: error.message });
  }
}

async function openBrowser({ lowMemory = false } = {}) {
  const args = ["--disable-background-timer-throttling"];
  if (lowMemory) args.push("--js-flags=--wasm-max-mem-pages=2048", "--device-memory=1");
  const browser = await chromium.launch({ headless: true, args });
  const cdp = await browser.newBrowserCDPSession();
  return { browser, cdp };
}

async function withPage(browser, { mobile = false } = {}, callback) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1280, height: 900 },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  try {
    return await callback(page);
  } finally {
    await context.close();
  }
}

async function captureOptions(browser, engine) {
  return withPage(browser, {}, (page) => page.evaluate(async (workerUrl) => {
    const worker = new Worker(workerUrl);
    const lines = [];
    let error = null;
    worker.onmessage = (event) => lines.push(String(event.data));
    worker.onerror = (event) => { error = event.message || "worker error"; };
    worker.postMessage("uci");
    const started = Date.now();
    while (!lines.includes("uciok") && !error && Date.now() - started < 30000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    worker.terminate();
    return { engine: workerUrl, lines, error, ready: lines.includes("uciok") };
  }, `/${engine}.js`));
}

async function probeSearchmoves(browser, engine, command) {
  return withPage(browser, {}, (page) => page.evaluate(async ({ workerUrl, searchCommand }) => {
    const worker = new Worker(workerUrl);
    const commands = [];
    const lines = [];
    let error = null;
    worker.onmessage = (event) => lines.push(String(event.data));
    worker.onerror = (event) => { error = event.message || event.error?.message || "worker error"; };
    const post = (line) => { commands.push(line); worker.postMessage(line); };
    const waitFor = async (predicate, ms) => {
      const start = Date.now();
      while (!predicate() && !error && Date.now() - start < ms) await new Promise((resolve) => setTimeout(resolve, 10));
      return predicate();
    };
    post("uci");
    const initialized = await waitFor(() => lines.includes("uciok"), 20000);
    post("setoption name Hash value 16");
    post("isready");
    await waitFor(() => lines.includes("readyok"), 20000);
    post("position startpos");
    const startedAt = Date.now();
    post(searchCommand);
    const naturalCompletion = await waitFor(() => lines.some((line) => line.startsWith("bestmove")), 3000);
    if (!naturalCompletion && !error) {
      post("stop");
      await waitFor(() => lines.some((line) => line.startsWith("bestmove")), 20000);
    }
    const maxDepth = Math.max(0, ...lines.map((line) => Number(line.match(/^info depth (\d+)/)?.[1]) || 0));
    const bestmove = lines.find((line) => line.startsWith("bestmove")) || null;
    const result = {
      engine: workerUrl,
      command: searchCommand,
      initialized,
      naturalCompletion,
      maxDepth,
      bestmove,
      elapsedMs: Date.now() - startedAt,
      error,
      commands,
      lines,
    };
    worker.terminate();
    return result;
  }, { workerUrl: `/${engine}.js`, searchCommand: command }));
}

async function runWorker(browser, {
  engine = "lite",
  hash,
  multipv = 1,
  skill = 10,
  search = "go depth 2",
  mobile = false,
  lowMemory = false,
  cancellation = false,
  cdp = null,
} = {}) {
  const before = { freeBytes: os.freemem(), totalBytes: os.totalmem() };
  return withPage(browser, { mobile }, async (page) => {
    const processMemoryBeforeWorker = cdp ? await processMemorySample(cdp) : null;
    const memory = await page.evaluate((hashValue) => {
      const key = "iq4u_engine_settings";
      localStorage.setItem(key, JSON.stringify({ hash: hashValue }));
      return { storageKey: key };
    }, hash).catch(() => null);
    const result = await page.evaluate(async ({ workerUrl, hashValue, multipvValue, skillValue, searchCommand, cancelSearch }) => {
      const commands = [];
      const lines = [];
      let error = null;
      let messageError = null;
      const workerErrors = [];
      const worker = new Worker(workerUrl);
      worker.addEventListener("message", (event) => lines.push(String(event.data)));
      worker.addEventListener("error", (event) => {
        const detail = {
          message: event.message || null,
          errorName: event.error?.name || null,
          errorMessage: event.error?.message || null,
          errorString: event.error == null ? null : String(event.error),
          stack: event.error?.stack || null,
          filename: event.filename || null,
          line: event.lineno || null,
          column: event.colno || null,
        };
        workerErrors.push(detail);
        error = detail.errorMessage || detail.message || "worker error";
      });
      worker.addEventListener("messageerror", () => { messageError = "messageerror"; });
      const post = (line) => { commands.push(line); worker.postMessage(line); };
      const waitFor = async (predicate, label, timeoutMs = 45000) => {
        const start = Date.now();
        while (!predicate()) {
          if (error) throw new Error(`worker-error:${error}`);
          if (messageError) throw new Error(`worker-messageerror:${messageError}`);
          if (Date.now() - start > timeoutMs) throw new Error(`timeout:${label}`);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };
      const sendReadyBarrier = async () => {
        const target = lines.filter((line) => line === "readyok").length + 1;
        post("isready");
        await waitFor(() => lines.filter((line) => line === "readyok").length >= target, "readyok");
      };
      let failure = null;
      let searchStartedAt = null;
      let searchFinishedAt = null;
      try {
        post("uci");
        await waitFor(() => lines.includes("uciok"), "uciok");
        post(`setoption name Hash value ${hashValue}`);
        post(`setoption name MultiPV value ${multipvValue}`);
        post(`setoption name Skill Level value ${skillValue}`);
        post("setoption name Threads value 1");
        post("setoption name UCI_LimitStrength value false");
        await sendReadyBarrier();
        post("position startpos");
        if (cancelSearch) {
          post("go depth 40");
          searchStartedAt = Date.now();
          await waitFor(() => lines.some((line) => line.startsWith("info depth")), "search-info", 30000);
          post("stop");
          await waitFor(() => lines.some((line) => line.startsWith("bestmove")), "cancel-bestmove", 30000);
          await sendReadyBarrier();
          post("position startpos");
          const bestmoveCount = lines.filter((line) => line.startsWith("bestmove")).length;
          post("go depth 2");
          await waitFor(() => lines.filter((line) => line.startsWith("bestmove")).length > bestmoveCount, "restart-bestmove", 30000);
          searchFinishedAt = Date.now();
        } else {
          post(searchCommand);
          searchStartedAt = Date.now();
          await waitFor(() => lines.some((line) => line.startsWith("bestmove")), "bestmove", 90000);
          searchFinishedAt = Date.now();
        }
      } catch (caught) {
        failure = caught?.message || String(caught);
      }
      const settings = JSON.parse(localStorage.getItem("iq4u_engine_settings") || "{}");
      const result = {
        commands,
        lines,
        error,
        workerErrors,
        messageError,
        failure,
        bestmoves: lines.filter((line) => line.startsWith("bestmove")),
        infoLines: lines.filter((line) => line.startsWith("info ")),
        multipvRanks: [...new Set(lines.map((line) => Number(line.match(/\bmultipv\s+(\d+)/)?.[1])).filter(Number.isFinite))].sort((a, b) => a - b),
        settingsHashAfter: settings.hash,
        searchLatencyMs: searchStartedAt && searchFinishedAt ? searchFinishedAt - searchStartedAt : null,
      };
      window.__stockfishAuditWorker = worker;
      window.__stockfishAuditWorkerActive = true;
      return result;
    }, {
      workerUrl: `/${engine}.js`,
      hashValue: hash,
      multipvValue: multipv,
      skillValue: skill,
      searchCommand: search,
      cancelSearch: cancellation,
    });
    const processMemoryWithWorker = cdp ? await processMemorySample(cdp) : null;
    const workerStateBeforeTerminate = await page.evaluate(() => ({ active: !!window.__stockfishAuditWorkerActive }));
    await page.evaluate(() => {
      window.__stockfishAuditWorker?.terminate();
      window.__stockfishAuditWorker = null;
      window.__stockfishAuditWorkerActive = false;
    });
    await page.waitForTimeout(100);
    const processMemoryAfterTerminate = cdp ? await processMemorySample(cdp) : null;
    const after = { freeBytes: os.freemem(), totalBytes: os.totalmem() };
    return {
      engine,
      hash,
      multipv,
      skill,
      mobile,
      lowMemory,
      before,
      after,
      settingsStorage: memory,
      processMemoryBeforeWorker,
      processMemoryWithWorker,
      processMemoryAfterTerminate,
      workerStateBeforeTerminate,
      workerStateAfterTerminate: { active: false, terminateCalled: true },
      ...result,
    };
  });
}

async function processMemorySample(cdp) {
  return browserProcessMemory(cdp);
}

const listen = () => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});

const report = {
  startedAt: new Date().toISOString(),
  host: { platform: process.platform, node: process.version, totalMemoryBytes: os.totalmem(), initialFreeMemoryBytes: os.freemem() },
  activeProfile: profile.id,
  artifacts: Object.fromEntries([...assets].map(([url, path]) => [url, { file: basename(path), sha256: createHashFromFile(path), bytes: readFileSync(path).byteLength }])),
  runs: [],
  limitations: ["Low-memory mobile is emulated with Chromium device metrics and a 128 MiB WebAssembly maximum; it is not physical handset testing."],
};
const persist = () => writeFileSync(rawPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
const record = (run) => {
  report.runs.push(run);
  persist();
};

await listen();
let browserHandle = null;
try {
  browserHandle = await openBrowser({ lowMemory: memoryFailureProbeOnly });
  const { browser, cdp } = browserHandle;

  if (searchMovesProbeOnly) {
    for (const engine of ["full", "lite"]) {
      for (const command of [
        "go searchmoves e2e4 d2d4 depth 3",
        "go depth 3 searchmoves e2e4 d2d4",
      ]) {
        try { record({ type: "searchmoves-order-probe", ...await probeSearchmoves(browser, engine, command) }); }
        catch (error) { record({ type: "searchmoves-order-probe", engine, command, fatalError: error.message }); }
      }
    }
  } else if (memoryFailureProbeOnly) {
    record({ type: "mobile-low-memory-failure-probe", ...await runWorker(browser, {
      hash: 128,
      mobile: true,
      lowMemory: true,
      search: "go depth 1",
      cdp,
    }) });
  } else {

  const optionReports = {};
  for (const engine of ["full", "lite"]) {
    try {
      const run = await captureOptions(browser, engine);
      optionReports[engine] = run;
      record({ type: "uci-options", ...run });
    } catch (error) {
      optionReports[engine] = { lines: [], ready: false };
      record({ type: "uci-options", engine, failure: error.message });
    }
  }
  const normalizedOptions = (run) => (run?.lines || [])
    .filter((line) => line.startsWith("option name "))
    .map((line) => line.replace(/^(option name EvalFile type string default ).+$/, "$1<engine-network>"));
  const fullOptions = normalizedOptions(optionReports.full);
  const liteOptions = normalizedOptions(optionReports.lite);
  record({
    type: "uci-option-compatibility",
    compatible: JSON.stringify(fullOptions) === JSON.stringify(liteOptions),
    fullCount: fullOptions.length,
    liteCount: liteOptions.length,
    fullOnly: fullOptions.filter((option) => !liteOptions.includes(option)),
    liteOnly: liteOptions.filter((option) => !fullOptions.includes(option)),
    expectedNetworkDifference: {
      full: optionReports.full?.lines?.find((line) => line.startsWith("option name EvalFile ")) || null,
      lite: optionReports.lite?.lines?.find((line) => line.startsWith("option name EvalFile ")) || null,
    },
  });

  for (const hash of hashChoices) {
    try {
      const memoryBefore = await processMemorySample(cdp);
      const run = await runWorker(browser, { hash, multipv: 1, search: "go depth 2", cdp });
      const memoryAfter = await processMemorySample(cdp);
      record({ type: "desktop-hash-search", processMemoryBefore: memoryBefore, processMemoryAfter: memoryAfter, ...run });
    } catch (error) { record({ type: "desktop-hash-search", hash, fatalError: error.message }); }
  }

  for (const multipv of [1, 2, 3, 4, 5, 10]) {
    try { record({ type: "desktop-multipv", ...await runWorker(browser, { hash: 16, multipv, search: "go depth 3", cdp }) }); }
    catch (error) { record({ type: "desktop-multipv", multipv, fatalError: error.message }); }
  }
  for (const skill of [0, 20]) {
    try { record({ type: "desktop-skill-level", ...await runWorker(browser, { hash: 16, skill, search: "go depth 1", cdp }) }); }
    catch (error) { record({ type: "desktop-skill-level", skill, fatalError: error.message }); }
  }
  for (const [type, options] of [
    ["desktop-movetime", { hash: 16, search: "go movetime 150", cdp }],
    ["desktop-searchmoves", { hash: 16, search: "go depth 3 searchmoves e2e4 d2d4", cdp }],
    ["desktop-cancellation-restart", { hash: 16, cancellation: true, cdp }],
  ]) {
    try { record({ type, ...await runWorker(browser, options) }); }
    catch (error) { record({ type, fatalError: error.message }); }
  }

  await browser.close();
  browserHandle = null;

  const mobileHandle = await openBrowser({ lowMemory: true });
  try {
    for (const hash of hashChoices) {
      try {
        const memoryBefore = await processMemorySample(mobileHandle.cdp);
        const run = await runWorker(mobileHandle.browser, { hash, mobile: true, lowMemory: true, search: "go depth 1", cdp: mobileHandle.cdp });
        const memoryAfter = await processMemorySample(mobileHandle.cdp);
        record({ type: "mobile-low-memory-hash", processMemoryBefore: memoryBefore, processMemoryAfter: memoryAfter, ...run });
      } catch (error) { record({ type: "mobile-low-memory-hash", hash, fatalError: error.message }); }
    }
  } finally {
    await mobileHandle.browser.close();
    try { await mobileHandle.cdp.detach(); } catch {}
  }

  const lifecycleHandle = await openBrowser();
  try {
    const lifecycle = [];
    const baseline = await processMemorySample(lifecycleHandle.cdp);
    for (let cycle = 0; cycle < 5; cycle += 1) {
      const memoryBefore = await processMemorySample(lifecycleHandle.cdp);
      let run;
      try { run = await runWorker(lifecycleHandle.browser, { hash: 16, search: "go depth 2", cdp: lifecycleHandle.cdp }); }
      catch (error) { run = { fatalError: error.message }; }
      const memoryAfter = await processMemorySample(lifecycleHandle.cdp);
      lifecycle.push({ cycle, memoryBefore, memoryAfter, workerTerminated: true, bestmove: run.bestmoves?.at(-1) || null, failure: run.failure, error: run.error });
      persist();
    }
    record({ type: "repeated-worker-lifecycle", baseline, cycles: lifecycle, final: await processMemorySample(lifecycleHandle.cdp) });
  } finally {
    await lifecycleHandle.browser.close();
    try { await lifecycleHandle.cdp.detach(); } catch {}
  }
  }
} finally {
  if (browserHandle) {
    try { await browserHandle.browser.close(); } catch {}
    try { await browserHandle.cdp.detach(); } catch {}
  }
  server.close();
}

report.finishedAt = new Date().toISOString();
persist();
console.log(`Wrote raw browser Worker audit: ${rawPath}`);
for (const run of report.runs) {
  if (run.type === "desktop-hash-search" || run.type === "mobile-low-memory-hash") {
    console.log(`${run.type} hash=${run.hash} bestmove=${run.bestmoves?.at(-1) || "none"} error=${run.error || run.failure || "none"} stored=${run.settingsHashAfter}`);
  } else if (run.type === "uci-options") {
    console.log(`${run.type} engine=${run.engine} ready=${run.ready} options=${run.lines?.filter((line) => line.startsWith("option name")).length || 0}`);
  } else {
    console.log(`${run.type}: ${run.failure || run.error || "captured"}`);
  }
}
