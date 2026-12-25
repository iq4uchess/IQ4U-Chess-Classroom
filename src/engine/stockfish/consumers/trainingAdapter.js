import { createStockfishWorker, terminateStockfishWorker } from "../workerFactory.js";

export const PLAY_TRAINING_DM_EVAL_DEFAULTS = Object.freeze({
  depthLimit: 18,
  mateCp: 100000,
  noProgressTimeoutMs: 30000,
});

export function parseUciInfoLine(line) {
  if (typeof line !== 'string' || !line.startsWith('info ')) return null;
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);
  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const seldepthMatch = line.match(/\bseldepth\s+(\d+)/);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const nodesMatch = line.match(/\bnodes\s+(\d+)/);
  const npsMatch = line.match(/\bnps\s+(\d+)/);
  const timeMatch = line.match(/\btime\s+(\d+)/);
  const hashfullMatch = line.match(/\bhashfull\s+(\d+)/);
  if (!scoreMatch && !pvMatch) return null;
  const pv = pvMatch ? pvMatch[1].trim().split(/\s+/).filter(Boolean) : [];
  return {
    multipv: multipvMatch ? Number(multipvMatch[1]) : 1,
    depth: depthMatch ? Number(depthMatch[1]) : null,
    seldepth: seldepthMatch ? Number(seldepthMatch[1]) : null,
    score: scoreMatch ? { type: scoreMatch[1], value: Number(scoreMatch[2]) } : null,
    nodes: nodesMatch ? Number(nodesMatch[1]) : null,
    nps: npsMatch ? Number(npsMatch[1]) : null,
    timeMs: timeMatch ? Number(timeMatch[1]) : null,
    hashfull: hashfullMatch ? Number(hashfullMatch[1]) : null,
    pv,
    bestmove: pv[0] || null,
  };
}

export function parseUciBestmoveLine(line) {
  if (typeof line !== 'string') return null;
  const m = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?|\(none\))/i);
  return m ? m[1] : null;
}

export function buildEvaluationCommands({ fen, searchMoves = null, depthLimit = PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit, multipv = 1 } = {}) {
  const commands = ['ucinewgame', `position fen ${fen}`];
  if (Number.isFinite(multipv) && multipv > 1) commands.push(`setoption name MultiPV value ${Math.floor(multipv)}`);
  const depth = Math.max(1, Math.floor(Number(depthLimit) || PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit));
  if (Array.isArray(searchMoves) && searchMoves.length) {
    // Stockfish 19 consumes tokens following `searchmoves` as move values until
    // it sees a recognized boundary. Put the depth limit first so the move list
    // remains restricted and the requested fixed-depth search actually ends.
    commands.push(`go depth ${depth} searchmoves ${searchMoves.join(' ')}`);
  } else {
    commands.push(`go depth ${depth}`);
  }
  return commands;
}

// Each training worker must complete the UCI handshake before accepting searches.
const initializedWorkers = new WeakSet();

export async function runUciEvaluation({
  fen,
  depthLimit = PLAY_TRAINING_DM_EVAL_DEFAULTS.depthLimit,
  multipv = 1,
  searchMoves = null,
  evaluationRequestId = null,
  noProgressTimeoutMs = PLAY_TRAINING_DM_EVAL_DEFAULTS.noProgressTimeoutMs,
  onProgress = null,
  worker = null,
  cancelPromise = null,
  createWorker = createStockfishWorker,
  terminateWorker = terminateStockfishWorker,
} = {}) {
  if (!fen || typeof fen !== 'string') throw new Error('runUciEvaluation requires original FEN');
  const ownsWorker = !worker;
  const w = worker || createWorker();
  let latestInfo = null;
  let latestScoredInfo = null;
  let bestmove = null;
  let reportedDepth = 0;
  let executionPhase = 'handshake';
  let timeoutHandle = null;
  let resolveNoProgress = null;
  let cleanupHandler = () => {};
  const watchdogMs = Number(noProgressTimeoutMs);
  const noProgressOutcome = Number.isFinite(watchdogMs) && watchdogMs > 0
    ? new Promise((resolve) => { resolveNoProgress = resolve; })
    : null;
  const resetNoProgressWatchdog = () => {
    if (!resolveNoProgress) return;
    if (timeoutHandle) clearTimeout(timeoutHandle);
    timeoutHandle = setTimeout(() => resolveNoProgress({ timedOut: true, timeoutPhase: executionPhase }), watchdogMs);
  };

  let startSearch = () => {};
  let handshakeStarted = false;
  let readinessRequested = false;
  const done = new Promise((resolve, reject) => {
    const cleanup = () => {
      try { w.onmessage = null; } catch {}
      try { w.onerror = null; } catch {}
    };
    cleanupHandler = cleanup;
    w.onmessage = (e) => {
      const line = typeof e?.data === 'string' ? e.data : typeof e === 'string' ? e : '';
      if (!line) return;
      resetNoProgressWatchdog();
      if (line === 'uciok' && handshakeStarted && !readinessRequested) {
        readinessRequested = true;
        try { w.postMessage('isready'); } catch (err) { cleanup(); reject(err); }
        return;
      }
      if (line === 'readyok' && readinessRequested) {
        readinessRequested = false;
        initializedWorkers.add(w);
        try { startSearch(); } catch (err) { cleanup(); reject(err); }
        return;
      }
      const info = parseUciInfoLine(line);
      if (info) {
        if (!latestInfo || (info.depth ?? 0) >= (latestInfo.depth ?? 0) || info.multipv === latestInfo.multipv) latestInfo = info;
        if (info.score && (!latestScoredInfo || (info.depth ?? 0) >= (latestScoredInfo.depth ?? 0) || info.multipv === latestScoredInfo.multipv)) latestScoredInfo = info;
        if (Number.isFinite(info.depth) && info.depth > reportedDepth) {
          reportedDepth = info.depth;
          try {
            onProgress?.({
              ...info,
              fen,
              searchMoves,
              evaluationRequestId,
            });
          } catch {}
        }
      }
      const bm = parseUciBestmoveLine(line);
      if (bm) {
        bestmove = bm;
        cleanup();
        resolve({ bestmove, info: latestScoredInfo || latestInfo, rawBestmove: bm });
      }
    };
    w.onerror = (err) => {
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err?.message || err || 'worker-error')));
    };
    try {
      startSearch = () => {
        const commands = buildEvaluationCommands({ fen, depthLimit, multipv, searchMoves });
        for (const cmd of commands) {
          if (cmd.startsWith('go ')) executionPhase = 'search';
          w.postMessage(cmd);
        }
      };
      if (initializedWorkers.has(w)) {
        readinessRequested = true;
        resetNoProgressWatchdog();
        w.postMessage('isready');
      } else {
        handshakeStarted = true;
        readinessRequested = false;
        resetNoProgressWatchdog();
        w.postMessage('uci');
      }
    } catch (err) {
      cleanup();
      reject(err);
    }
  });

  // There is no total search-time limit. The watchdog only fails a silent worker;
  // every UCI response resets it while Stockfish works toward the requested depth.
  try {
    const outcomes = [done];
    if (cancelPromise) {
      outcomes.push(Promise.resolve(cancelPromise).then(() => ({ cancelled: true })));
    }
    if (noProgressOutcome) outcomes.push(noProgressOutcome);
    const result = await Promise.race(outcomes);
    if (result?.timedOut) {
      try { w.postMessage('stop'); } catch {}
      const drained = await Promise.race([
        done.then((stoppedResult) => ({ stoppedResult })).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 250)),
      ]);
      return {
        ok: false,
        cancelled: true,
        timedOut: true,
        drained: !!drained?.stoppedResult,
        fen,
        evaluationRequestId,
        depthLimit,
        multipv,
        searchMoves,
        bestmove: drained?.stoppedResult?.bestmove || bestmove,
        info: latestScoredInfo || latestInfo,
        timeoutPhase: result.timeoutPhase,
        error: 'DM_EVAL_TIMEOUT',
      };
    }
    if (result?.cancelled) {
      // Let Stockfish emit bestmove after `stop` before another queued search
      // installs its message handler. This keeps the initialized worker usable.
      try { w.postMessage('stop'); } catch {}
      const drained = await Promise.race([
        done.then((stoppedResult) => ({ stoppedResult })).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 250)),
      ]);
      if (drained?.stoppedResult) {
        const stoppedResult = drained.stoppedResult;
        return {
          ok: true,
          partial: !!latestScoredInfo?.score,
          cancelled: true,
          drained: true,
          fen,
          evaluationRequestId,
          depthLimit,
          multipv,
          searchMoves,
          bestmove: stoppedResult.bestmove || latestScoredInfo?.bestmove || null,
          info: latestScoredInfo || stoppedResult.info || latestInfo,
        };
      }
      if (latestScoredInfo?.score) {
        return {
          ok: true,
          partial: true,
          cancelled: true,
          drained: false,
          fen,
          evaluationRequestId,
          depthLimit,
          multipv,
          searchMoves,
          bestmove: bestmove || latestScoredInfo.bestmove || latestInfo?.bestmove || null,
          info: latestScoredInfo,
        };
      }
      return { ok: false, cancelled: true, drained: false, fen, evaluationRequestId, depthLimit, multipv, searchMoves, error: 'DM_EVAL_CANCELLED' };
    }
    return { ok: true, fen, evaluationRequestId, depthLimit, multipv, searchMoves, ...result };
  } catch (err) {
    return { ok: false, fen, evaluationRequestId, depthLimit, multipv, searchMoves, bestmove, info: latestInfo, timeoutPhase: null, error: err?.code || err?.message || String(err) };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    cleanupHandler();
    try { w.postMessage('stop'); } catch {}
    if (ownsWorker) {
      try { terminateWorker(w); } catch {}
    }
  }
}

export function createTrainingEvaluationCoordinator({ createWorker = createStockfishWorker, terminateWorker = terminateStockfishWorker } = {}) {
  let queue = Promise.resolve();
  let activeWorker = null;
  let activeCancel = null;
  let generation = 0;
  let disposed = false;

  const enqueue = (task) => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };

  return {
    async evaluate(request = {}) {
      if (disposed) return { ok: false, error: 'coordinator-disposed' };
      const requestGeneration = generation;
      return enqueue(async () => {
        if (disposed) return { ok: false, error: 'coordinator-disposed' };
        if (requestGeneration !== generation) {
          return { ok: false, cancelled: true, error: 'DM_EVAL_CANCELLED' };
        }
        if (!activeWorker) activeWorker = createWorker();
        const worker = activeWorker;
        let resolveCancellation;
        const cancelPromise = new Promise((resolve) => { resolveCancellation = resolve; });
        const cancel = () => {
          resolveCancellation?.();
          try { worker.postMessage('stop'); } catch {}
        };
        activeCancel = cancel;
        try {
          const result = await runUciEvaluation({ ...request, worker, cancelPromise, createWorker, terminateWorker });
          if (!result?.ok && String(result?.error || "").startsWith("Stockfish could not allocate the selected ")) {
            try { terminateWorker(worker); } catch {}
            if (activeWorker === worker) activeWorker = null;
          }
          if (result?.cancelled && !result?.drained) {
            try { terminateWorker(worker); } catch {}
            if (activeWorker === worker) activeWorker = null;
          }
          return result;
        } finally {
          if (activeCancel === cancel) activeCancel = null;
        }
      });
    },
    cancelActive() {
      generation += 1;
      activeCancel?.();
    },
    dispose() {
      disposed = true;
      generation += 1;
      activeCancel?.();
      if (activeWorker) {
        try { terminateWorker(activeWorker); } catch {}
        activeWorker = null;
      }
    },
    get disposed() { return disposed; },
    get hasWorker() { return !!activeWorker; },
  };
}
