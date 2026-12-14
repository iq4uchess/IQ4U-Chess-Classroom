import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

process.env.VITE_ADMIN_OFFLINE_PROFILING = "true";
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(root, "benchmarks/stockfish-lite-migration");
const rawPath = resolve(outputDir, `admin-lite-ui-${new Date().toISOString().replaceAll(":", "-")}.json`);
mkdirSync(outputDir, { recursive: true });

const server = await createServer({
  configFile: resolve(root, "vite.config.js"),
  mode: "development",
  optimizeDeps: { entries: ["index.html"] },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
let browser = null;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => {
    localStorage.setItem("iq4u_engine_settings", JSON.stringify({
      mode: "depth",
      searchTime: 3000,
      depthLimit: 18,
      multiPV: 3,
      threads: 1,
      hash: 16,
    }));
    window.__stockfishAdminAudit = { workers: [] };
    const NativeWorker = window.Worker;
    window.Worker = class AdminStockfishAuditWorker extends NativeWorker {
      constructor(url, ...options) {
        super(url, ...options);
        const record = { url: String(url), commands: [], lines: [], errors: [], terminated: false };
        window.__stockfishAdminAudit.workers.push(record);
        this.addEventListener("message", (event) => record.lines.push(String(event.data)));
        this.addEventListener("error", (event) => record.errors.push(event.error?.message || event.message || "worker error"));
        const nativePostMessage = this.postMessage.bind(this);
        this.postMessage = (message, ...args) => {
          record.commands.push(String(message));
          return nativePostMessage(message, ...args);
        };
        const nativeTerminate = this.terminate.bind(this);
        this.terminate = () => {
          record.terminated = true;
          return nativeTerminate();
        };
      }
    };
  });

  const page = await context.newPage();
  const externalRequests = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()); });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    externalRequests.push(url.href);
    return route.abort();
  });
  await page.goto(`${origin}/#/admin`, { waitUntil: "domcontentloaded" });
  await page.getByText("Admin - Teacher Panel").waitFor({ state: "visible", timeout: 60000 });
  const engineToggle = page.getByRole("button", { name: "Engine OFF" }).first();
  await engineToggle.click();
  await page.waitForFunction(() => window.__stockfishAdminAudit.workers.some((worker) =>
    worker.commands.some((line) => line.startsWith("go ")) &&
    worker.lines.some((line) => line.startsWith("info ")) &&
    worker.lines.some((line) => line.startsWith("bestmove "))
  ), { timeout: 30000 });

  const engineStatus = await page.evaluate(() => {
    const workers = window.__stockfishAdminAudit.workers;
    const panel = document.querySelector(".engine-panel");
    return {
      workers,
      panelText: panel?.innerText || "",
      settings: JSON.parse(localStorage.getItem("iq4u_engine_settings") || "{}"),
    };
  });
  const allCommands = engineStatus.workers.flatMap((worker) => worker.commands);
  const allLines = engineStatus.workers.flatMap((worker) => worker.lines);
  assert.ok(engineStatus.workers.length >= 1);
  assert.ok(engineStatus.workers.every((worker) => worker.url.includes("stockfish-19-lite-single.js")));
  assert.ok(allCommands.includes("setoption name Hash value 16"));
  assert.ok(allCommands.some((line) => line.startsWith("go depth 18")));
  assert.ok(allLines.some((line) => line.startsWith("info ")));
  assert.ok(allLines.some((line) => line.startsWith("bestmove ")));
  assert.match(engineStatus.panelText, /Analysis Results/);

  await page.getByRole("button", { name: "Engine ON" }).first().click();
  await page.waitForFunction(() => window.__stockfishAdminAudit.workers.every((worker) => worker.terminated), { timeout: 10000 });
  const terminationStatus = await page.evaluate(() => window.__stockfishAdminAudit.workers.map((worker) => worker.terminated));
  const result = {
    finishedAt: new Date().toISOString(),
    engineStatus,
    allCommands,
    searchInfoCount: allLines.filter((line) => line.startsWith("info ")).length,
    bestmoves: allLines.filter((line) => line.startsWith("bestmove ")),
    allWorkersTerminatedAfterStop: terminationStatus.length > 0 && terminationStatus.every(Boolean),
    pageErrors,
    externalRequests,
  };
  writeFileSync(rawPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  assert.equal(result.allWorkersTerminatedAfterStop, true);
  assert.deepEqual(result.externalRequests, [], "Admin offline UI test must not access production Firebase or other external services");
  assert.deepEqual(result.pageErrors, []);
  console.log(`Admin panel completed a real Lite depth-18 MultiPV search and stopped its Worker. Raw: ${rawPath}`);
  await context.close();
} finally {
  if (browser) await browser.close();
  await server.close();
}
