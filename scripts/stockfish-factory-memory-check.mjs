import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import { ACTIVE_STOCKFISH_PROFILE as profile } from "../src/engine/stockfish/assetConfig.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(root, "benchmarks/stockfish-lite-migration");
const rawPath = resolve(outputDir, `factory-memory-${new Date().toISOString().replaceAll(":", "-")}.json`);
mkdirSync(outputDir, { recursive: true });

const server = await createServer({
  configFile: resolve(root, "vite.config.js"),
  optimizeDeps: { noDiscovery: true, include: [], entries: [] },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
let browser = null;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  browser = await chromium.launch({
    headless: true,
    args: ["--js-flags=--wasm-max-mem-pages=2048", "--device-memory=1"],
  });
  const results = [];
  for (const hash of [128, 256, 512, 1024]) {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    try {
      const page = await context.newPage();
      await page.route("**/*", (route) => {
        const requestUrl = new URL(route.request().url());
        if (requestUrl.origin === origin) return route.continue();
        return route.abort();
      });
      await page.goto(`${origin}/tests/fixtures/stockfish-worker-memory.html`);
      const result = await page.evaluate(async (hashValue) => {
        const originalWorker = window.Worker;
        window.__workerActiveCount = 0;
        window.__workerTerminateCount = 0;
        window.Worker = class AuditWorker extends originalWorker {
          constructor(...args) {
            super(...args);
            window.__lastWorkerUrl = args[0];
            this.__auditTerminated = false;
            window.__workerActiveCount += 1;
          }
          terminate() {
            if (!this.__auditTerminated) {
              this.__auditTerminated = true;
              window.__workerActiveCount -= 1;
              window.__workerTerminateCount += 1;
            }
            return super.terminate();
          }
        };

        const { getStockfishWorkerUrl } = await import("/src/engine/stockfish/assetConfig.js");
        history.replaceState(null, "", "/");
        const rootBaseWorkerUrl = getStockfishWorkerUrl("./");
        history.replaceState(null, "", "/IQ4U-Chess-Lessons/admin");
        const subpathBaseWorkerUrl = getStockfishWorkerUrl("./");
        history.replaceState(null, "", "/");
        const { createStockfishWorker, terminateStockfishWorker } = await import("/src/engine/stockfish/workerFactory.js");
        const storageKey = "iq4u_engine_settings";
        const configuredSettings = {
          mode: "depth",
          searchTime: 3000,
          depthLimit: 18,
          multiPV: 5,
          threads: 1,
          hash: hashValue,
        };
        localStorage.setItem(storageKey, JSON.stringify(configuredSettings));
        const settingsBefore = localStorage.getItem(storageKey);
        const worker = createStockfishWorker();
        const messages = [];
        const commands = [];
        worker.addEventListener("message", (event) => messages.push(String(event.data)));
        const workerError = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve({ timeout: true }), 30000);
          worker.addEventListener("error", (event) => {
            clearTimeout(timer);
            resolve({
              name: event.error?.name || null,
              message: event.error?.message || event.message || null,
              hashMb: event.error?.hashMb || null,
            });
          }, { once: true });
          const post = (line) => { commands.push(line); worker.postMessage(line); };
          post("uci");
          const uciStarted = Date.now();
          const waitForUci = async () => {
            while (!messages.includes("uciok") && Date.now() - uciStarted < 20000) {
              await new Promise((next) => setTimeout(next, 10));
            }
            post(`setoption name Hash value ${hashValue}`);
            post("isready");
          };
          waitForUci();
        });
        const settingsAfter = localStorage.getItem(storageKey);
        terminateStockfishWorker(worker);
        return {
          hash: hashValue,
          workerUrl: window.__lastWorkerUrl || null,
          basePathChecks: { rootBaseWorkerUrl, subpathBaseWorkerUrl },
          uciReady: messages.includes("uciok"),
          commands,
          messages,
          workerError,
          settingsBefore,
          settingsAfter,
          settingsHashAfter: JSON.parse(settingsAfter || "{}").hash,
          workerActiveAfterTerminate: window.__workerActiveCount,
          workerTerminateCount: window.__workerTerminateCount,
        };
      }, hashValueForPage(hash));
      results.push(result);
    } finally {
      await context.close();
    }
  }
  const report = {
    finishedAt: new Date().toISOString(),
    mode: "Chromium mobile emulation, 128 MiB maximum WebAssembly memory",
    hashes: results,
  };
  writeFileSync(rawPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  for (const result of results) {
    assert.equal(result.uciReady, true, `worker must complete UCI initialization for Hash=${result.hash}`);
    assert.ok(result.basePathChecks.rootBaseWorkerUrl.endsWith(`/engine/${profile.workerFile}`));
    assert.ok(result.basePathChecks.subpathBaseWorkerUrl.endsWith(`/IQ4U-Chess-Lessons/engine/${profile.workerFile}`));
    assert.ok(new URL(result.workerUrl).pathname.endsWith(`/engine/${profile.workerFile}`));
    assert.equal(result.commands.includes(`setoption name Hash value ${result.hash}`), true);
    assert.equal(result.workerError.name, "StockfishMemoryAllocationError", `Hash=${result.hash} failure must be typed`);
    assert.equal(result.workerError.hashMb, result.hash);
    assert.equal(result.settingsAfter, result.settingsBefore, `Hash=${result.hash} failure must not rewrite settings`);
    assert.equal(result.settingsHashAfter, result.hash);
    assert.equal(result.workerActiveAfterTerminate, 0, `Hash=${result.hash} worker must be terminated`);
    assert.equal(result.workerTerminateCount, 1);
  }
  console.log(`Stockfish allocation errors surfaced for Hash=128/256/512/1024; settings preserved and workers terminated. Raw: ${rawPath}`);
} finally {
  if (browser) await browser.close();
  await server.close();
}

function hashValueForPage(value) {
  return value;
}
