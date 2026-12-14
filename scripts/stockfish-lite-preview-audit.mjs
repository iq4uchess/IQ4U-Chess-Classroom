import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { ACTIVE_STOCKFISH_PROFILE as profile } from "../src/engine/stockfish/assetConfig.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
if (!outDir || !existsSync(resolve(outDir, "index.html"))) {
  throw new Error("Pass the isolated production build directory as the first argument.");
}
const rawPath = resolve(root, "benchmarks/stockfish-lite-migration", `preview-audit-${new Date().toISOString().replaceAll(":", "-")}.json`);
const requiredFiles = [
  profile.workerFile,
  profile.wasmFile,
  profile.networkFile,
  profile.sourceArchiveFile,
  profile.sourcePageFile,
  profile.sourceTextFile,
  profile.licenseFile,
  profile.authorsFile,
  profile.sha256File,
];
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex").toUpperCase();
const engineDir = resolve(outDir, "engine");
for (const file of requiredFiles) {
  if (!existsSync(resolve(engineDir, file))) throw new Error(`Production output is missing engine/source asset: ${file}`);
}
for (const obsoleteFile of profile.obsoleteFullFiles) {
  assert.equal(existsSync(resolve(engineDir, obsoleteFile)), false, `obsolete Full asset must be absent: ${obsoleteFile}`);
}

const expectedHashes = new Map([
  [profile.workerFile, profile.packageAssets.find(({ fileName }) => fileName === profile.workerFile).sha256],
  [profile.wasmFile, profile.packageAssets.find(({ fileName }) => fileName === profile.wasmFile).sha256],
  [profile.sourceArchiveFile, profile.projectAssets.find(({ fileName }) => fileName === profile.sourceArchiveFile).sha256],
  [profile.networkFile, profile.networkSha256],
]);
for (const [file, expected] of expectedHashes) {
  assert.equal(sha256(resolve(engineDir, file)), expected, `production output hash mismatch: ${file}`);
}
const licenseText = readFileSync(resolve(engineDir, profile.licenseFile), "utf8");
assert.match(licenseText, /GNU GENERAL PUBLIC LICENSE/i);
assert.match(licenseText, /Version 3/i);
const sourceHtml = readFileSync(resolve(engineDir, profile.sourcePageFile), "utf8");
assert.ok(sourceHtml.includes(`./${profile.sourceArchiveFile}`), "source page must link the complete archive beside the engine assets");
assert.ok(sourceHtml.includes(`./${profile.licenseFile}`));

const server = await preview({
  configFile: resolve(root, "vite.config.js"),
  build: { outDir, emptyOutDir: false },
  preview: { host: "127.0.0.1", port: 0, strictPort: false },
});
let browser = null;
try {
  const port = server.httpServer.address()?.port;
  if (!port) throw new Error("Vite preview did not bind a local port.");
  const origin = `http://127.0.0.1:${port}`;
  const servedAssets = {};
  for (const file of requiredFiles) {
    const response = await fetch(`${origin}/engine/${file}`);
    assert.equal(response.status, 200, `preview must serve ${file}`);
    const body = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get("content-type") || "";
    if (file === profile.workerFile) assert.match(contentType, /javascript/);
    if (file === profile.wasmFile) assert.match(contentType, /application\/wasm/);
    servedAssets[file] = { status: response.status, contentType, bytes: body.byteLength, sha256: createHash("sha256").update(body).digest("hex").toUpperCase() };
  }
  const sourceResponse = await fetch(`${origin}/engine/${profile.sourcePageFile}`);
  const sourceMarkup = await sourceResponse.text();
  const archiveHref = sourceMarkup.match(/href="(\.\/[^\"]+\.tar\.gz)"/)?.[1];
  assert.ok(archiveHref, "served source page must expose its relative archive link");
  const linkedArchive = await fetch(new URL(archiveHref, `${origin}/engine/${profile.sourcePageFile}`));
  assert.equal(linkedArchive.status, 200, "source page archive link must work in production preview");

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const blockedExternalRequests = [];
  const pageErrors = [];
  const requestedUrls = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  context.on("request", (request) => requestedUrls.push(request.url()));
  await page.route("**/*", (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === origin) return route.continue();
    blockedExternalRequests.push(requestUrl.href);
    return route.abort();
  });
  const routeLoads = [];
  let rootEngineRequests = [];
  let tacticsEngineRequests = [];
  for (const { route, expectedText } of [
    { route: "/", expectedText: "Beginner Level 1" },
    { route: "/#/admin", expectedText: "Loading" },
    { route: "/#/play", expectedText: "Play with AI" },
    { route: "/#/tactics", expectedText: "Back" },
  ]) {
    await page.goto(new URL(route, origin).toString(), { waitUntil: "domcontentloaded" });
    await page.waitForFunction((text) => document.querySelector("#root")?.innerText.includes(text), expectedText, { timeout: 20000 });
    if (route === "/") rootEngineRequests = requestedUrls.filter((url) => url.includes("/engine/stockfish-19-"));
    if (route === "/#/tactics") tacticsEngineRequests = requestedUrls.filter((url) => url.includes("/engine/stockfish-19-") || url.includes(`/engine/${profile.networkFile}`));
    routeLoads.push({ route, expectedText, rootText: (await page.locator("#root").innerText()).slice(0, 300) });
  }

  const workerResult = await page.evaluate(async (fileName) => {
    const workerUrl = new URL(`./engine/${fileName}`, window.location.href).toString();
    const worker = new Worker(workerUrl);
    const commands = [];
    const lines = [];
    let workerError = null;
    worker.addEventListener("message", (event) => lines.push(String(event.data)));
    worker.addEventListener("error", (event) => { workerError = event.message || event.error?.message || "Worker failed"; });
    const post = (command) => { commands.push(command); worker.postMessage(command); };
    const waitFor = async (predicate, label) => {
      const started = Date.now();
      while (!predicate() && !workerError && Date.now() - started < 30000) await new Promise((resolve) => setTimeout(resolve, 10));
      if (workerError) throw new Error(workerError);
      if (!predicate()) throw new Error(`Production preview Worker timed out at ${label}`);
    };
    try {
      post("uci");
      await waitFor(() => lines.includes("uciok"), "uciok");
      post("setoption name Hash value 16");
      post("isready");
      await waitFor(() => lines.includes("readyok"), "readyok");
      post("position startpos");
      post("go depth 2");
      await waitFor(() => lines.some((line) => line.startsWith("bestmove ")), "bestmove");
      return {
        workerUrl,
        commands,
        sawUciok: lines.includes("uciok"),
        sawReadyok: lines.includes("readyok"),
        infoCount: lines.filter((line) => line.startsWith("info ")).length,
        bestmove: lines.find((line) => line.startsWith("bestmove ")),
        workerError,
      };
    } finally {
      worker.terminate();
    }
  }, profile.workerFile);
  const workerAssetRequests = requestedUrls.filter((url) => url.includes("/engine/stockfish-19-") || url.includes(`/engine/${profile.networkFile}`));
  assert.equal(workerResult.sawUciok, true);
  assert.equal(workerResult.sawReadyok, true);
  assert.ok(workerResult.infoCount > 0);
  assert.match(workerResult.bestmove || "", /^bestmove [a-h][1-8][a-h][1-8]/);
  assert.deepEqual(rootEngineRequests, [], "the initial Dashboard load must not download Stockfish assets");
  assert.ok(tacticsEngineRequests.some((url) => url.includes(profile.workerFile)), "Tactics should create the Lite Worker when its page initializes");
  assert.ok(workerAssetRequests.some((url) => url.includes(profile.wasmFile)), "an actual production-preview search should load the matching Lite WASM");
  assert.deepEqual(pageErrors, []);

  const report = {
    finishedAt: new Date().toISOString(),
    buildOutput: outDir,
    requiredFiles: requiredFiles.map((file) => ({ file, bytes: statSync(resolve(engineDir, file)).size })),
    servedAssets,
    obsoleteFullFilesPresent: profile.obsoleteFullFiles.filter((file) => existsSync(resolve(engineDir, file))),
    sourceArchiveLink: { href: archiveHref, status: linkedArchive.status },
    routeLoads,
    workerResult,
    rootEngineRequests,
    tacticsEngineRequests,
    workerAssetRequests,
    requestedUrls,
    pageErrors,
    blockedExternalRequests,
    limitation: "Preview is local. External Firebase and other requests were intercepted and aborted; production services were not contacted.",
  };
  writeFileSync(rawPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Production preview assets, SPA routes, source link, and Lite Worker passed. Raw: ${rawPath}`);
  await context.close();
} finally {
  if (browser) await browser.close();
  await server.close();
}
