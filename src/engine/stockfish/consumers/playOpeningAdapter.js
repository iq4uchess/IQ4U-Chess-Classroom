import { appendEngineLog } from "../../../utils/playEngineLog.js";
import { createStockfishWorker, terminateStockfishWorker } from "../workerFactory.js";

const INIT_TIMEOUT_MS = 30000;
const SEARCH_GRACE_MS = 3000;
let workerSequence = 0;

export function createPlayOpeningAdapter({ workerFactory = createStockfishWorker } = {}) {
  let worker = null;
  let workerId = null;
  let disposed = false;
  let readyPromise = null;
  let resolveUci = null;
  let resolveReady = null;
  let rejectReady = null;
  let activeSearch = null;

  const log = (type, line) => appendEngineLog({
    type,
    workerId,
    line,
    timestamp: Date.now(),
  });

  const post = (line) => {
    if (!worker || disposed) throw new Error("Opening Stockfish worker is unavailable");
    log("command", line);
    worker.postMessage(line);
  };

  const finishSearch = (uci) => {
    if (!activeSearch) return;
    const search = activeSearch;
    activeSearch = null;
    clearTimeout(search.timer);
    search.resolve(uci);
  };

  const teardownWorker = (error = null) => {
    if (disposed) return;
    disposed = true;
    if (activeSearch) finishSearch(null);
    if (worker) {
      try { terminateStockfishWorker(worker); } catch {}
    }
    worker = null;
    if (rejectReady) rejectReady(error || new Error("Opening Stockfish worker was disposed"));
    resolveUci = null;
    resolveReady = null;
    rejectReady = null;
  };

  const initialize = () => {
    if (readyPromise) return readyPromise;
    if (disposed) return Promise.reject(new Error("Opening Stockfish adapter is disposed"));

    try {
      worker = workerFactory();
    } catch (error) {
      return Promise.reject(error);
    }
    workerId = `play-opening#${++workerSequence}`;
    log("worker-created", "Stockfish opening worker created");

    readyPromise = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
      const initTimer = setTimeout(() => {
        teardownWorker(new Error("Opening Stockfish initialization timed out"));
      }, INIT_TIMEOUT_MS);

      worker.onmessage = (event) => {
        const line = typeof event?.data === "string" ? event.data : "";
        if (!line) return;
        log("response", line);

        if (line.startsWith("uciok") && resolveUci) {
          const done = resolveUci;
          resolveUci = null;
          done();
          try { post("isready"); } catch (error) { teardownWorker(error); }
          return;
        }
        if (line.startsWith("readyok") && resolveReady) {
          clearTimeout(initTimer);
          const done = resolveReady;
          resolveReady = null;
          rejectReady = null;
          done();
          return;
        }
        if (line.startsWith("bestmove") && activeSearch) {
          const move = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i)?.[1] || null;
          finishSearch(move);
        }
      };
      worker.onerror = (event) => {
        const error = new Error(event?.message || "Opening Stockfish worker failed");
        log("worker-error", error.message);
        clearTimeout(initTimer);
        teardownWorker(error);
      };

      resolveUci = () => {};
      try { post("uci"); } catch (error) {
        clearTimeout(initTimer);
        teardownWorker(error);
      }
    });
    return readyPromise;
  };

  return {
    async requestBestMove(fen, { skillLevel, depth, moveTimeMs } = {}) {
      if (disposed) return null;
      if (activeSearch) return null;
      if (!fen || !Number.isInteger(skillLevel) || !Number.isInteger(depth) || !Number.isFinite(moveTimeMs)) {
        return null;
      }

      await initialize();
      if (disposed) return null;

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { post("stop"); } catch {}
          finishSearch(null);
          teardownWorker(new Error("Opening Stockfish search timed out"));
        }, Math.max(1, moveTimeMs) + SEARCH_GRACE_MS);
        activeSearch = { resolve, timer };

        try {
          post("stop");
          post(`setoption name Skill Level value ${skillLevel}`);
          post("setoption name MultiPV value 1");
          post("ucinewgame");
          post(`position fen ${fen}`);
          post(`go depth ${depth} movetime ${Math.max(1, Math.floor(moveTimeMs))}`);
        } catch {
          finishSearch(null);
          teardownWorker(new Error("Opening Stockfish search could not start"));
        }
      });
    },

    dispose() {
      teardownWorker();
    },
  };
}
