// Play Stockfish worker owner (extracted from src/pages/play.jsx in refactor phase SVC1).
// No React. Owns the ONLY engine worker lifecycle for the Play page and delegates every
// log write to `playEngineLog` (which owns `window.__engineLogs`).
//
// Regular UCI searches use stop -> Skill Level -> MultiPV -> ucinewgame -> position -> go.
// Level 2 uses a depth-1 candidate search followed by a timed MultiPV filter search.
// The `{ type, workerId, line, timestamp }` log entries are consumed by Play diagnostics.
//
// The Play render closure owns the refs; they are passed in per call (same pattern as
// src/utils/playRoomPerm.js) so the functions capture nothing from React.
//
// PRESERVED DEFECT B1: nothing here stops the worker on unmount — `stopEngine` is still
// called only from Reset/Stop, exactly as before (see blueprint §24).

import { createStockfishWorker, terminateStockfishWorker } from "../workerFactory.js";
import { appendEngineLog } from "../../../utils/playEngineLog.js";
import { getPlayStrengthConfig } from "./playStrengthConfig.js";
import { chooseLevelOneMove, chooseLevelZeroMove } from "./playLevelZeroWeakening.js";
import { parseLevelTwoInfo, selectLevelTwoMove } from "./levelTwoTacticalFilter.js";
import { isLevelThreeEndgame, selectLevelThreeMove } from "./levelThreeMateFilter.js";
import { Chess } from "chess.js";

const LEVEL_TWO_CANDIDATE_MS = 500;
const LEVEL_TWO_MULTIPV = 4;
const LEVEL_THREE_CANDIDATE_MS = 500;
const LEVEL_THREE_MULTIPV = 4;

function getFilterTiming(requestStartedAt, moveTimeMs, candidateCapMs) {
  const totalBudgetMs = Math.max(1, moveTimeMs);
  const marginMs = Math.min(50, Math.max(1, Math.floor(totalBudgetMs / 10)));
  const deadlineAt = requestStartedAt + totalBudgetMs;
  const filterDeadlineAt = deadlineAt - marginMs;
  return {
    filterDeadlineAt,
    candidateMs: Math.min(candidateCapMs, Math.max(1, Math.floor(totalBudgetMs / 2))),
    filterMarginMs: marginMs,
  };
}

let engineWorkerSeq = 0;

export const ensureEngine = (engineRef) => {
  if (engineRef.current) return;
  const worker = createStockfishWorker();

  const state = { worker, id: `worker#${++engineWorkerSeq}`, resolveBest: null, onSearchInfo: null, cancelRequest: null, ready: false, readyPromise: null, readyResolver: null };
  appendEngineLog({ type: "worker-created", workerId: state.id, timestamp: Date.now() });
  worker.onmessage = (e) => {
    const line = typeof e.data === "string" ? e.data : e;
    if (typeof line !== "string") return;
    appendEngineLog({ type: "response", workerId: state.id, line, timestamp: Date.now() });
    if (line.startsWith("readyok")) {
      state.ready = true;
      if (state.readyResolver) {
        state.readyResolver();
        state.readyResolver = null;
      }
      state.readyPromise = Promise.resolve();
      return;
    }
    if (line.startsWith("info ") && state.onSearchInfo) {
      state.onSearchInfo(line);
    }
    if (line.startsWith("bestmove")) {
      const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?|\(none\))/i);
      const move = match?.[1] || "(none)";
      if (state.resolveBest) {
        state.resolveBest(move);
        state.resolveBest = null;
      }
    }
  };

  worker.onerror = (event) => {
    const message = event?.error?.message || event?.message || "Stockfish Play worker failed";
    appendEngineLog({ type: "error", workerId: state.id, line: message, timestamp: Date.now() });
    state.error = message;
    if (state.cancelRequest) {
      const cancel = state.cancelRequest;
      state.cancelRequest = null;
      cancel(null);
    }
    if (state.resolveBest) {
      const resolve = state.resolveBest;
      state.resolveBest = null;
      resolve(null);
    }
    if (state.readyResolver) {
      state.readyResolver();
      state.readyResolver = null;
    }
    try { terminateStockfishWorker(worker); } catch {}
    if (engineRef.current === state) engineRef.current = null;
  };

  try {
    appendEngineLog({ type: "command", line: "uci", timestamp: Date.now() });
    worker.postMessage("uci");
    appendEngineLog({ type: "command", line: "isready", timestamp: Date.now() });
    worker.postMessage("isready");
  } catch (e) {
    // ignore
  }

  engineRef.current = state;
};

export const stopEngine = (engineRef, aiMoveTimerRef, aiThinkingRef, aiMoveRequestSeqRef) => {
  if (aiMoveTimerRef.current) {
    clearTimeout(aiMoveTimerRef.current);
    aiMoveTimerRef.current = null;
  }
  aiThinkingRef.current = false;
  if (aiMoveRequestSeqRef) aiMoveRequestSeqRef.current += 1;
  const state = engineRef.current;
  if (state?.cancelRequest) {
    const cancelRequest = state.cancelRequest;
    state.cancelRequest = null;
    cancelRequest(null);
  }
  if (state?.resolveBest) {
    const resolveBest = state.resolveBest;
    state.resolveBest = null;
    resolveBest(null);
  }
  if (state?.worker) {
    try {
      state.worker.postMessage("stop");
    } catch {}
    try {
      terminateStockfishWorker(state.worker);
    } catch {}
  }
  engineRef.current = null;
};

export const requestBestMove = (engineRef, fen, level, startedAt = Date.now()) => {
  ensureEngine(engineRef);
  const state = engineRef.current;
  if (!state?.worker) return Promise.resolve(null);

  const { skillLevel, depth, moveTimeMs } = getPlayStrengthConfig(level);
  const requestStartedAt = Number.isFinite(startedAt) ? startedAt : Date.now();

  const waitForReady = () => {
    if (state.ready) return Promise.resolve();
    if (state.readyPromise) return state.readyPromise;
    state.readyPromise = new Promise((resolve) => {
      state.readyResolver = resolve;
    });
    return state.readyPromise;
  };

  if (skillLevel === 2) {
    return requestLevelTwoMove(state, fen, requestStartedAt, moveTimeMs, waitForReady);
  }
  if (skillLevel === 3 && !isLevelThreeEndgame(fen)) {
    return requestLevelThreeMove(state, fen, requestStartedAt, moveTimeMs, waitForReady);
  }

  return waitForReady().then(() => new Promise((resolve) => {
    const wrappedResolve = (move) => {
      const selectedMove = skillLevel === 0
        ? chooseLevelZeroMove(fen, move)
        : skillLevel === 1
          ? chooseLevelOneMove(fen, move)
          : move;
      resolve(selectedMove);
    };
    state.resolveBest = wrappedResolve;
    try {
      appendEngineLog({ type: "command", workerId: state.id, line: "stop", timestamp: Date.now() });
      state.worker.postMessage("stop");

      // Set Skill Level before ucinewgame, as requested.
      appendEngineLog({ type: "command", workerId: state.id, line: `setoption name Skill Level value ${skillLevel}`, timestamp: Date.now() });
      state.worker.postMessage(`setoption name Skill Level value ${skillLevel}`);

      appendEngineLog({ type: "command", workerId: state.id, line: `setoption name MultiPV value 1`, timestamp: Date.now() });
      state.worker.postMessage("setoption name MultiPV value 1");

      appendEngineLog({ type: "command", workerId: state.id, line: "ucinewgame", timestamp: Date.now() });
      state.worker.postMessage("ucinewgame");

      appendEngineLog({ type: "command", workerId: state.id, line: `position fen ${fen}`, timestamp: Date.now() });
      state.worker.postMessage(`position fen ${fen}`);
      const goCommand = `go depth ${depth} movetime ${moveTimeMs}`;
      appendEngineLog({ type: "command", workerId: state.id, line: goCommand, timestamp: Date.now() });
      state.worker.postMessage(goCommand);
    } catch {
      state.resolveBest = null;
      resolve(null);
    }
  }));
};

function postEngineCommand(state, line) {
  appendEngineLog({ type: "command", workerId: state.id, line, timestamp: Date.now() });
  state.worker.postMessage(line);
}

function startSearch(state, { fen, skillLevel, goCommand, multiPV, onInfoLine }) {
  return new Promise((resolve) => {
    const infoLines = [];
    let settled = false;
    const finish = (move) => {
      if (settled) return;
      settled = true;
      if (state.resolveBest === finish) state.resolveBest = null;
      if (state.onSearchInfo === handleInfo) state.onSearchInfo = null;
      resolve({ move, infoLines });
    };
    const handleInfo = (line) => {
      infoLines.push(line);
      if (typeof onInfoLine === "function") onInfoLine(line);
    };

    try {
      postEngineCommand(state, "stop");
      postEngineCommand(state, `setoption name Skill Level value ${skillLevel}`);
      postEngineCommand(state, `setoption name MultiPV value ${multiPV}`);
      postEngineCommand(state, "ucinewgame");
      postEngineCommand(state, `position fen ${fen}`);
      state.onSearchInfo = handleInfo;
      state.resolveBest = finish;
      postEngineCommand(state, goCommand);
    } catch {
      finish("(none)");
    }
  });
}

function getLevelTwoFallback(fen) {
  try {
    const chess = new Chess(fen);
    const quietMoves = chess.moves({ verbose: true }).filter((move) => {
      if (move.isCapture()) return false;
      const next = new Chess(fen);
      const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      return !!played && !next.inCheck();
    });
    const choices = quietMoves.length ? quietMoves : chess.moves({ verbose: true });
    if (!choices.length) return "(none)";
    const move = choices[Math.floor(Math.random() * choices.length)];
    return `${move.from}${move.to}${move.promotion || ""}`;
  } catch {
    return "(none)";
  }
}

function getLevelThreeFallback(fen, excludedMove = null) {
  try {
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    const alternatives = legal.filter((move) => `${move.from}${move.to}${move.promotion || ""}` !== excludedMove);
    const choices = alternatives.length ? alternatives : legal;
    if (!choices.length) return "(none)";
    const move = choices[Math.floor(Math.random() * choices.length)];
    return `${move.from}${move.to}${move.promotion || ""}`;
  } catch {
    return "(none)";
  }
}

function requestLevelTwoMove(state, fen, requestStartedAt, moveTimeMs, waitForReady) {
  const { deadlineAt, filterDeadlineAt, candidateMs, filterMarginMs } = getFilterTiming(
    requestStartedAt,
    moveTimeMs,
    LEVEL_TWO_CANDIDATE_MS,
  );
  const fallback = getLevelTwoFallback(fen);

  return new Promise((resolve) => {
    let finished = false;
    let firstCandidate = fallback;
    let infoLines = [];
    let deadlineTimer = null;

    const finish = (move) => {
      if (finished) return;
      finished = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      state.cancelRequest = null;
      state.onSearchInfo = null;
      if (state.resolveBest) {
        const resolveSearch = state.resolveBest;
        state.resolveBest = null;
        resolveSearch("(none)");
      }
      resolve(move && move !== "(none)" ? move : fallback);
    };

    state.cancelRequest = finish;
    deadlineTimer = setTimeout(() => {
      try {
        postEngineCommand(state, "stop");
      } catch {}
      // The hard deadline never waits for a late tactical scan.
      finish(fallback);
    }, Math.max(0, filterDeadlineAt - Date.now()));

    const runPhases = async () => {
      try {
        await waitForReady();
        if (finished) return;
        if (Date.now() >= filterDeadlineAt) {
          finish(fallback);
          return;
        }

        const first = await startSearch(state, {
          fen,
          skillLevel: 2,
          multiPV: LEVEL_TWO_MULTIPV,
          onInfoLine: (line) => infoLines.push(line),
          goCommand: `go depth 1 movetime ${Math.min(candidateMs, Math.max(1, filterDeadlineAt - Date.now()))}`,
        });
        if (finished) return;
        if (first.move && first.move !== "(none)") firstCandidate = first.move;

        const filterStartAt = requestStartedAt + candidateMs;
        const waitForFilterStart = filterStartAt - Date.now();
        if (waitForFilterStart > 0) {
          await new Promise((r) => setTimeout(r, waitForFilterStart));
        }
        if (finished) return;

        const remaining = filterDeadlineAt - Date.now();
        const filterSearchMs = remaining - filterMarginMs;
        if (filterSearchMs <= 0) {
          finish(fallback);
          return;
        }

        await startSearch(state, {
          fen,
          skillLevel: 2,
          multiPV: LEVEL_TWO_MULTIPV,
          onInfoLine: (line) => infoLines.push(line),
          // Spend the remaining budget on deeper candidate/PV analysis, leaving
          // a short margin to classify candidates before the hard deadline.
          goCommand: `go depth 1 movetime ${filterSearchMs}`,
        });
        if (finished) return;
        const selected = await selectLevelTwoMove(fen, infoLines, firstCandidate, {
          shouldCancel: () => finished || Date.now() >= filterDeadlineAt,
        });
        if (finished) return;
        finish(selected && Date.now() < filterDeadlineAt ? selected : fallback);
      } catch {
        finish(fallback);
      }
    };

    runPhases();
  });
}

function requestLevelThreeMove(state, fen, requestStartedAt, moveTimeMs, waitForReady) {
  const { deadlineAt, filterDeadlineAt, candidateMs, filterMarginMs } = getFilterTiming(
    requestStartedAt,
    moveTimeMs,
    LEVEL_THREE_CANDIDATE_MS,
  );
  const fallback = getLevelTwoFallback(fen);

  return new Promise((resolve) => {
    let finished = false;
    let firstCandidate = null;
    let infoLines = [];
    let deadlineTimer = null;

    const finish = (move) => {
      if (finished) return;
      finished = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      state.cancelRequest = null;
      state.onSearchInfo = null;
      if (state.resolveBest) {
        const resolveSearch = state.resolveBest;
        state.resolveBest = null;
        resolveSearch("(none)");
      }
      resolve(move && move !== "(none)" ? move : firstCandidate || fallback);
    };

    state.cancelRequest = finish;
    deadlineTimer = setTimeout(() => {
      try { postEngineCommand(state, "stop"); } catch {}
      finish(selectLevelThreeMove(infoLines, firstCandidate) || getLevelThreeFallback(fen, firstCandidate));
    }, Math.max(0, filterDeadlineAt - Date.now()));

    const runPhases = async () => {
      try {
        await waitForReady();
        if (finished || Date.now() >= filterDeadlineAt) {
          finish(fallback);
          return;
        }

        const first = await startSearch(state, {
          fen,
          skillLevel: 3,
          multiPV: LEVEL_THREE_MULTIPV,
          goCommand: `go depth 1 movetime ${Math.min(candidateMs, Math.max(1, filterDeadlineAt - Date.now()))}`,
        });
        if (finished) return;
        firstCandidate = first.move && first.move !== "(none)" ? first.move : fallback;
        infoLines = [...first.infoLines];

        // Probe only the depth-1 candidates for a forced mate in four. This
        // auxiliary search does not replace the configured depth-1 move search.
        const candidateMoves = [...new Set([
          firstCandidate,
          ...first.infoLines
            .map((line) => parseLevelTwoInfo(line)?.move)
            .filter(Boolean),
        ])].filter((move) => move && move !== "(none)");
        const remaining = filterDeadlineAt - Date.now();
        const filterSearchMs = remaining - filterMarginMs;
        if (!candidateMoves.length || filterSearchMs <= 0) {
          finish(firstCandidate || fallback);
          return;
        }

        const filter = await startSearch(state, {
          fen,
          skillLevel: 3,
          multiPV: Math.min(LEVEL_THREE_MULTIPV, candidateMoves.length),
          goCommand: `go depth 1 movetime ${filterSearchMs} searchmoves ${candidateMoves.join(" ")}`,
        });
        if (finished) return;
        infoLines = [...infoLines, ...filter.infoLines];
        finish(selectLevelThreeMove(infoLines, firstCandidate) || getLevelThreeFallback(fen, firstCandidate));
      } catch {
        finish(firstCandidate || fallback);
      }
    };

    runPhases();
  });
}
