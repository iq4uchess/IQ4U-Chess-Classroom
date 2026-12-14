import { createStockfishWorker, terminateStockfishWorker } from "../stockfish/workerFactory.js";
import { getDynamicUciOptionValues, getSearchCommand, getUciSetOptionCommand, parseUciOptionLine } from "./uciOptions.js";

const HANDSHAKE_TIMEOUT_MS = 30000;
const SEARCH_GRACE_MS = 10000;
let sequence = 0;

export function createStockfishMatchAdapter({ workerFactory = createStockfishWorker, onInfo = () => {} } = {}) {
  let worker;
  let disposed = false;
  let initialized = false;
  let initPromise = null;
  let handshakeResolve = null;
  let handshakeReject = null;
  let handshakeTimer = null;
  let uciDone = false;
  let activeSearch = null;
  let options = new Map();
  const workerId = `match-lab-stockfish#${++sequence}`;

  const clearHandshake = () => {
    if (handshakeTimer) clearTimeout(handshakeTimer);
    handshakeTimer = null;
    handshakeResolve = null;
    handshakeReject = null;
  };

  const post = (command) => {
    if (!worker || disposed) throw new Error("Stockfish worker is not available");
    worker.postMessage(command);
  };

  const endSearch = (move, error = null) => {
    if (!activeSearch) return;
    const search = activeSearch;
    activeSearch = null;
    clearTimeout(search.timer);
    error ? search.reject(error) : search.resolve(move);
  };

  const fail = (error) => {
    if (handshakeReject) {
      const reject = handshakeReject;
      clearHandshake();
      reject(error);
    }
    endSearch(null, error);
    if (!disposed && worker) {
      disposed = true;
      try { terminateStockfishWorker(worker); } catch {}
      worker = null;
    }
  };

  const handleLine = (line) => {
    if (!line) return;
    if (line.startsWith("option ")) {
      const option = parseUciOptionLine(line);
      if (option) options.set(option.name, option);
    }
    if (line.startsWith("uciok") && !uciDone) {
      uciDone = true;
      try { post("isready"); } catch (error) { fail(error); }
      return;
    }
    if (line.startsWith("readyok") && handshakeResolve) {
      const resolve = handshakeResolve;
      clearHandshake();
      initialized = true;
      resolve();
      return;
    }
    if (line.startsWith("info ")) onInfo(line, workerId);
    if (line.startsWith("bestmove") && activeSearch) {
      const move = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?|0000|none)/i)?.[1] || null;
      endSearch(move === "0000" || move === "none" ? null : move);
    }
    const allocation = line.match(/^Failed to allocate\s+(\d+)MB for transposition table\.?$/i);
    if (allocation) {
      const error = new Error(`Stockfish could not allocate the selected ${allocation[1]} MB Hash.`);
      error.name = "StockfishMemoryAllocationError";
      error.hashMb = Number(allocation[1]);
      fail(error);
    }
  };

  const initialize = () => {
    if (disposed) return Promise.reject(new Error("Stockfish match adapter is disposed"));
    if (initialized) return Promise.resolve({ options: new Map(options), workerId });
    if (initPromise) return initPromise;
    try {
      worker = workerFactory();
    } catch (error) {
      return Promise.reject(error);
    }
    worker.onmessage = (event) => handleLine(typeof event?.data === "string" ? event.data.trim() : "");
    worker.onerror = (event) => fail(event?.error || new Error(event?.message || "Stockfish worker failed"));
    worker.onmessageerror = () => fail(new Error("Stockfish worker returned an unreadable message"));
    initPromise = new Promise((resolve, reject) => {
      handshakeResolve = () => resolve({ options: new Map(options), workerId });
      handshakeReject = reject;
      handshakeTimer = setTimeout(() => fail(new Error("Stockfish UCI initialization timed out")), HANDSHAKE_TIMEOUT_MS);
      try { post("uci"); } catch (error) { fail(error); }
    });
    return initPromise;
  };

  const waitReady = () => new Promise((resolve, reject) => {
    if (disposed) return reject(new Error("Stockfish match adapter is disposed"));
    handshakeResolve = resolve;
    handshakeReject = reject;
    handshakeTimer = setTimeout(() => fail(new Error("Stockfish isready handshake timed out")), HANDSHAKE_TIMEOUT_MS);
    try { post("isready"); } catch (error) { fail(error); }
  });

  return {
    get workerId() { return workerId; },
    get options() { return new Map(options); },
    async initialize() {
      const result = await initialize();
      if (initialized) return result;
      return result;
    },
    async requestBestMove(fen, settings = {}) {
      if (!fen) throw new TypeError("Stockfish match search requires a FEN");
      if (activeSearch) throw new Error("A Stockfish match search is already running");
      await initialize();
      if (disposed) return null;
      const values = getDynamicUciOptionValues(options, settings.options || {});
      for (const option of options.values()) {
        if (option.type === "button") continue;
        if (option.name === "EvalFile") continue;
        if (option.name === "Threads") values.Threads = 1;
        if (option.name === "UCI_Chess960") values.UCI_Chess960 = false;
        const command = getUciSetOptionCommand(option, values[option.name]);
        if (command) post(command);
      }
      await waitReady();
      if (disposed) return null;
      post("ucinewgame");
      post(`position fen ${fen}`);
      const command = getSearchCommand({ mode: settings.searchMode, depth: settings.depth, moveTimeMs: settings.moveTimeMs });
      return new Promise((resolve, reject) => {
        const duration = settings.searchMode === "depth" ? 10 * 60 * 1000 : Math.max(1000, Number(settings.moveTimeMs) || 1000) + SEARCH_GRACE_MS;
        const timer = setTimeout(() => {
          try { post("stop"); } catch {}
          endSearch(null, new Error("Stockfish match search timed out"));
        }, duration);
        activeSearch = { resolve, reject, timer };
        try { post(command); } catch (error) { endSearch(null, error); }
      });
    },
    async triggerButton(name) {
      await initialize();
      const option = options.get(name);
      if (option?.type !== "button") throw new Error(`Stockfish UCI button ${name} is unavailable`);
      post(getUciSetOptionCommand(option));
      await waitReady();
    },
    cancelSearch() {
      if (!activeSearch) return false;
      try { post("stop"); } catch {}
      endSearch(null);
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const rejectHandshake = handshakeReject;
      clearHandshake();
      rejectHandshake?.(new Error("Stockfish match adapter was disposed"));
      endSearch(null);
      if (worker) {
        try { terminateStockfishWorker(worker); } catch {}
        worker = null;
      }
    },
  };
}
