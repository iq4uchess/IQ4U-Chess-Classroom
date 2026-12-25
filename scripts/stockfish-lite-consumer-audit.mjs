import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(root, "benchmarks/stockfish-lite-migration");
const rawPath = resolve(outputDir, `consumer-audit-${new Date().toISOString().replaceAll(":", "-")}.json`);
mkdirSync(outputDir, { recursive: true });

const server = await createServer({
  configFile: resolve(root, "vite.config.js"),
  optimizeDeps: { entries: ["index.html"] },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
let browser = null;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const externalRequests = [];
  page.on("pageerror", (error) => externalRequests.push(`pageerror:${error.message}`));
  await page.route("**/*", (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === origin) return route.continue();
    externalRequests.push(requestUrl.href);
    return route.abort();
  });
  await page.goto(`${origin}/tests/fixtures/stockfish-worker-memory.html`);

  const result = await page.evaluate(async () => {
    history.replaceState(null, "", "/");
    const NativeWorker = window.Worker;
    window.__stockfishAudit = { workers: [] };
    window.Worker = class StockfishAuditWorker extends NativeWorker {
      constructor(url, ...options) {
        super(url, ...options);
        const record = { url: String(url), commands: [], lines: [], errors: [], terminated: false };
        window.__stockfishAudit.workers.push(record);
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

    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const legalUci = async (uci) => {
      const { Chess } = await import("/node_modules/.vite/deps/chess__js.js");
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci || "")) return false;
      const chess = new Chess(fen);
      return !!chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    };
    const workerRecords = () => window.__stockfishAudit.workers;
    const before = () => workerRecords().length;
    const since = (index) => workerRecords().slice(index);

    const playModule = await import("/src/engine/stockfish/consumers/playAdapter.js");
    const playRef = { current: null };
    const playWorkerIndex = before();
    playModule.ensureEngine(playRef);
    const playReadyStarted = Date.now();
    while (!playRef.current?.ready && Date.now() - playReadyStarted < 20000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const playWorker = workerRecords()[playWorkerIndex] || null;
    const playMoves = [];
    for (const level of [2, 3, 4, 10]) {
      const commandStart = playWorker?.commands.length || 0;
      const lineStart = playWorker?.lines.length || 0;
      const move = await playModule.requestBestMove(playRef, fen, level);
      playMoves.push({
        level,
        move,
        legal: await legalUci(move),
        workerCommands: playWorker?.commands.slice(commandStart) || [],
        workerLines: playWorker?.lines.slice(lineStart) || [],
      });
    }
    playModule.stopEngine(playRef, { current: null }, { current: false }, { current: 0 });

    const openingModule = await import("/src/engine/stockfish/consumers/playOpeningAdapter.js");
    const opening = openingModule.createPlayOpeningAdapter();
    const openingStart = before();
    const openingMove = await opening.requestBestMove(fen, { skillLevel: 15, depth: 3, moveTimeMs: 500 });
    const openingWorkers = since(openingStart);
    opening.dispose();

    const tacticsModule = await import("/src/engine/stockfish/consumers/tacticsAdapter.js");
    const tacticsStart = before();
    const tactics = await tacticsModule.createTacticsEngine();
    const tacticsAnalysis = await tactics.analyze(fen, 4, 200);
    const tacticsWorkers = since(tacticsStart);
    tactics.destroy();

    const trainingModule = await import("/src/engine/stockfish/consumers/trainingAdapter.js");
    const training = trainingModule.createTrainingEvaluationCoordinator();
    const trainingStart = before();
    const trainingResult = await training.evaluate({ fen, depthLimit: 3, searchMoves: ["e2e4", "d2d4"], evaluationRequestId: "lite-consumer-audit" });
    const trainingWorkers = since(trainingStart);
    training.dispose();

    const allWorkers = workerRecords();
    return {
      profileUrl: allWorkers[0]?.url || null,
      play: {
        moves: playMoves,
        allCommands: allWorkers.flatMap((worker) => worker.commands),
      },
      opening: { move: openingMove, legal: await legalUci(openingMove), workers: openingWorkers },
      tactics: { analysis: tacticsAnalysis, workers: tacticsWorkers },
      training: { result: trainingResult, workers: trainingWorkers },
      workers: allWorkers,
      allWorkersTerminated: allWorkers.length === 4 && allWorkers.every((worker) => worker.terminated),
      workerErrors: allWorkers.flatMap((worker) => worker.errors),
    };
  });
  result.externalRequests = externalRequests;
  result.finishedAt = new Date().toISOString();
  writeFileSync(rawPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");

  assert.ok(result.profileUrl?.includes("stockfish-19-lite-single.js"), "all consumers must use the selected Lite worker profile");
  for (const move of result.play.moves) {
    assert.equal(move.legal, true, `Play AI level ${move.level} must return a legal move`);
    assert.ok(move.workerCommands.some((line) => line.startsWith("go ")), `Play AI level ${move.level} must execute a UCI search`);
    assert.ok(move.workerLines.some((line) => line.startsWith("info ")), `Play AI level ${move.level} must receive search info`);
    assert.ok(move.workerLines.some((line) => line.startsWith("bestmove ")), `Play AI level ${move.level} must receive bestmove`);
  }
  assert.equal(result.opening.legal, true, "Play opening must return a legal move");
  assert.ok(result.opening.workers.some((worker) => worker.commands.some((line) => line.startsWith("go depth 3 movetime 500"))));
  assert.ok(result.opening.workers.some((worker) => worker.lines.some((line) => line.startsWith("bestmove "))));
  assert.ok(result.tactics.analysis.lines.length > 0, "Tactics must receive MultiPV analysis lines");
  assert.ok(result.tactics.workers.some((worker) => worker.commands.some((line) => line === "setoption name MultiPV value 4")));
  assert.ok(result.training.result.ok, "Play Training must complete its actual browser Worker evaluation");
  assert.ok(["e2e4", "d2d4"].includes(result.training.result.bestmove));
  assert.ok(result.training.workers.some((worker) => worker.commands.includes("go depth 3 searchmoves e2e4 d2d4")));
  assert.ok(result.allWorkersTerminated, "all consumer-owned Workers must be terminated after cleanup");
  assert.deepEqual(result.workerErrors, []);
  assert.deepEqual(externalRequests, [], "the local consumer audit must not contact Firebase or other external services");
  console.log(`Play AI, Play opening, Tactics, and Play Training completed actual Lite Worker searches and teardown. Raw: ${rawPath}`);
  await context.close();
} finally {
  if (browser) await browser.close();
  await server.close();
}
