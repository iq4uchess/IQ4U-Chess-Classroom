import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

process.env.VITE_ADMIN_OFFLINE_PROFILING = "true";
process.env.VITE_ADMIN_PERF_METRICS = "true";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(root, "benchmarks/stockfish-lite-migration");
const rawPath = resolve(outputDir, `admin-memory-ui-${new Date().toISOString().replaceAll(":", "-")}.json`);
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
  browser = await chromium.launch({
    headless: true,
    args: ["--js-flags=--wasm-max-mem-pages=2048", "--device-memory=1"],
  });
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await context.addInitScript(() => {
    localStorage.setItem("iq4u_engine_settings", JSON.stringify({
      mode: "depth",
      searchTime: 3000,
      depthLimit: 8,
      multiPV: 1,
      threads: 1,
      hash: 128,
    }));
    window.__stockfishCommands = [];
    window.__stockfishWorkers = { active: 0, terminated: 0 };
    const NativeWorker = window.Worker;
    window.Worker = class AdminAuditWorker extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.__stockfishWorkers.active += 1;
        const nativePostMessage = this.postMessage.bind(this);
        this.postMessage = (message, ...rest) => {
          window.__stockfishCommands.push(String(message));
          return nativePostMessage(message, ...rest);
        };
        const nativeTerminate = this.terminate.bind(this);
        this.__auditTerminated = false;
        this.terminate = () => {
          if (!this.__auditTerminated) {
            this.__auditTerminated = true;
            window.__stockfishWorkers.active -= 1;
            window.__stockfishWorkers.terminated += 1;
          }
          return nativeTerminate();
        };
      }
    };
  });
  const page = await context.newPage();
  const externalRequests = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  await page.route("**/*", (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === origin) return route.continue();
    externalRequests.push(requestUrl.href);
    return route.abort();
  });
  await page.goto(`${origin}/#/admin`, { waitUntil: "domcontentloaded" });
  try {
    await page.getByText("Admin - Teacher Panel").waitFor({ state: "visible", timeout: 60000 });
  } catch (error) {
    const diagnosis = await page.evaluate(() => ({
      href: location.href,
      title: document.title,
      body: document.body.innerText.slice(0, 3000),
    }));
    writeFileSync(rawPath, `${JSON.stringify({ diagnosis, pageErrors, externalRequests }, null, 2)}\n`, "utf8");
    console.error(JSON.stringify({ diagnosis, pageErrors, externalRequests }, null, 2));
    throw error;
  }
  const engineToggle = page.getByRole("button", { name: "Engine OFF" }).first();
  await engineToggle.click();
  await page.getByRole("alert").filter({ hasText: "could not allocate the selected Hash" }).waitFor({ state: "visible", timeout: 30000 });

  const result = await page.evaluate(() => ({
    message: document.querySelector('[role="alert"]')?.textContent?.trim() || null,
    hashSettings: JSON.parse(localStorage.getItem("iq4u_engine_settings") || "{}").hash,
    workerCommands: window.__stockfishCommands,
    workers: window.__stockfishWorkers,
    engineButtonLabels: [...document.querySelectorAll("button")].map((button) => button.textContent?.trim()).filter(Boolean).filter((text) => text.startsWith("Engine ")),
  }));
  result.externalRequests = externalRequests;
  const report = {
    finishedAt: new Date().toISOString(),
    mode: "Offline Firebase alias; Chromium mobile emulation; 128 MiB WebAssembly maximum",
    result,
  };
  writeFileSync(rawPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  assert.match(result.message || "", /could not allocate the selected Hash/i);
  assert.match(result.message || "", /saved setting was kept/i);
  assert.equal(result.hashSettings, 128, "Admin must keep the selected Hash value");
  assert.ok(result.workerCommands.includes("setoption name Hash value 128"));
  assert.equal(result.workers.active, 0, "failed Admin worker must be terminated");
  assert.equal(result.workers.terminated, 1);
  assert.equal(result.engineButtonLabels.includes("Engine OFF"), true, "Admin must stop the failed engine");
  assert.equal(result.externalRequests.some((url) => /firebaseio\.com|firebasedatabase\.app|identitytoolkit\.googleapis\.com/i.test(url)), false, "no production Firebase request is allowed");
  console.log(`Admin memory error visible; Hash=128 retained; worker stopped; no Firebase request. Raw: ${rawPath}`);
  await context.close();
} finally {
  if (browser) await browser.close();
  await server.close();
}
