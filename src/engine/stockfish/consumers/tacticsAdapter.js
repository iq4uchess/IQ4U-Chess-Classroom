import { ALT_MOVE_MULTIPV } from "../../../components/tactics/EngineConstants.js";
import { sanitizeEngineSettings, getUCIOptionCommands } from "../../../models/EngineSettings.js";
import {
  createStockfishWorker,
  terminateStockfishWorker
} from "../workerFactory.js";

let worker = null;

function parseInfoLines(lines, expectedMultipv) {
  const result = [];
  for (const line of lines) {
    const multipvMatch = line.match(/multipv\s+(\d+)/);
    const pvMatch = line.match(/pv\s+([a-h][1-8][a-h][1-8][qrbn]?.*)/i);
    const scoreMatch = line.match(/(cp|mate)\s+(-?\d+)/);

    if (multipvMatch && pvMatch) {
      result.push({
        multipv: Number(multipvMatch[1]),
        score: scoreMatch
          ? { type: scoreMatch[1], value: Number(scoreMatch[2]) }
          : null,
        pv: pvMatch[1].trim()
      });
    }
  }

  result.sort((a, b) => a.multipv - b.multipv);
  return result.slice(0, expectedMultipv);
}

function analyzePosition(engineWorker, fen, multipv, timeMs) {
  return new Promise((resolve) => {
    const lines = [];
    let done = false;
    let timeoutId = null;

    const handler = (e) => {
      const msg = String(e.data);
      if (msg.startsWith("info") && msg.includes("multipv")) {
        lines.push(msg);
      } else if (msg.startsWith("bestmove")) {
        done = true;
        if (timeoutId) clearTimeout(timeoutId);
        engineWorker.removeEventListener("message", handler);
        engineWorker.removeEventListener("error", onError);
        try {
          engineWorker.postMessage("stop");
        } catch {}
        resolve({ lines: parseInfoLines(lines, multipv) });
      }
    };

    const onError = (event) => {
      if (done) return;
      done = true;
      if (timeoutId) clearTimeout(timeoutId);
      engineWorker.removeEventListener("message", handler);
      engineWorker.removeEventListener("error", onError);
      const error = event?.error || new Error(event?.message || "Stockfish tactics worker failed");
      console.error("Stockfish tactics analysis stopped:", error.message || error);
      if (worker === engineWorker) worker = null;
      try { terminateStockfishWorker(engineWorker); } catch {}
      resolve({ lines: parseInfoLines(lines, multipv), error });
    };

    engineWorker.addEventListener("message", handler);
    engineWorker.addEventListener("error", onError);

    timeoutId = setTimeout(() => {
      if (!done) {
        done = true;
        engineWorker.removeEventListener("message", handler);
        engineWorker.removeEventListener("error", onError);
        try {
          engineWorker.postMessage("stop");
        } catch {}
        resolve({ lines: parseInfoLines(lines, multipv) });
      }
    }, timeMs + 500);

    try {
      engineWorker.postMessage("position fen " + fen);
      engineWorker.postMessage("setoption name MultiPV value " + multipv);
      engineWorker.postMessage("go movetime " + timeMs);
    } catch {
      if (timeoutId) clearTimeout(timeoutId);
      engineWorker.removeEventListener("message", handler);
      engineWorker.removeEventListener("error", onError);
      resolve({ lines: [] });
    }
  });
}

export function createTacticsEngine() {
  return new Promise((resolve, reject) => {
    const newWorker = createStockfishWorker();

    const onMessage = (e) => {
      const msg = String(e.data);
      if (msg === "uciok") {
        try {
          const tacticsSettings = sanitizeEngineSettings({
            multiPV: ALT_MOVE_MULTIPV,
            threads: 1,
            hash: 16
          });
          getUCIOptionCommands(tacticsSettings).forEach((cmd) => newWorker.postMessage(cmd));
          newWorker.postMessage("setoption name Skill Level value 20");
          newWorker.postMessage("setoption name UCI_LimitStrength value false");
          newWorker.postMessage("isready");
        } catch {
          reject(new Error("Failed to initialize Stockfish engine"));
          cleanup();
        }
      } else if (msg === "readyok") {
        newWorker.removeEventListener("message", onMessage);
        newWorker.removeEventListener("error", onError);
        worker = newWorker;
        resolve({
          worker,
          analyze(fen, multipv, timeMs) {
            return analyzePosition(worker, fen, multipv, timeMs);
          },
          destroy() {
            if (worker === newWorker) {
              worker = null;
            }
            try {
              terminateStockfishWorker(newWorker);
            } catch {}
          }
        });
      }
    };

    const onError = (err) => {
      cleanup();
      if (worker === newWorker) worker = null;
      try { terminateStockfishWorker(newWorker); } catch {}
      reject(err);
    };

    const cleanup = () => {
      newWorker.removeEventListener("message", onMessage);
      newWorker.removeEventListener("error", onError);
    };

    newWorker.addEventListener("message", onMessage);
    newWorker.addEventListener("error", onError);

    try {
      newWorker.postMessage("uci");
    } catch {
      cleanup();
      reject(new Error("Failed to create Stockfish worker"));
    }
  });
}

export function getTacticsEngine() {
  return worker;
}
