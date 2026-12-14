import { Chess } from "chess.js";
import { createStockfishWorker, terminateStockfishWorker } from "../engine/stockfish/workerFactory.js";
import { centipawnsToWinPercent, lichessMoveAccuracy } from "./playTrainingEvaluationService.js";

export const ADMIN_GAME_ANALYSIS = Object.freeze({
  depthLimit: 22,
  maxPositionMs: 4000,
  maxTotalMs: 5 * 60 * 1000,
  mateCp: 100000,
});

export function parseGameNotation(input) {
  const text = String(input || "").trim();
  if (!text) throw new Error("Paste a PGN or game notation first.");
  const chess = new Chess();
  try {
    chess.loadPgn(text, { strict: false });
  } catch {
    throw new Error("Could not read this game. Paste a valid PGN or SAN move list.");
  }
  const history = chess.history({ verbose: true });
  if (!history.length) throw new Error("No moves were found in the game data.");
  const headers = chess.header();
  const replay = new Chess();
  if (headers.FEN) replay.load(headers.FEN);
  const positions = [replay.fen()];
  const terminal = [null];
  const moves = history.map((move, ply) => {
    const played = replay.move({ from: move.from, to: move.to, promotion: move.promotion || "q" });
    positions.push(replay.fen());
    terminal.push(replay.isCheckmate() ? "checkmate" : replay.isDraw() || replay.isStalemate() ? "draw" : null);
    return {
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion || ""}`,
      color: played.color === "w" ? "white" : "black",
      moveNumber: Number(played.before.split(" ")[5]) || Math.floor(ply / 2) + 1,
      beforeFen: played.before,
      afterFen: played.after,
    };
  });
  return { moves, positions, terminal, headers };
}

function scoreToCp(score) {
  if (!score || !Number.isFinite(Number(score.value))) return null;
  const sign = Number(score.value) >= 0 ? 1 : -1;
  if (score.type === "mate") {
    const distance = Math.min(99, Math.abs(Number(score.value)));
    return sign * (ADMIN_GAME_ANALYSIS.mateCp - distance * 100);
  }
  return Number(score.value);
}

function windowWeight(values, index, windowSize) {
  const start = Math.max(0, Math.min(index - Math.floor(windowSize / 2), values.length - windowSize));
  const slice = values.slice(start, start + windowSize).filter(Number.isFinite);
  if (slice.length < 2) return 0.5;
  const mean = slice.reduce((sum, value) => sum + value, 0) / slice.length;
  const variance = slice.reduce((sum, value) => sum + (value - mean) ** 2, 0) / slice.length;
  return Math.max(0.5, Math.min(12, Math.sqrt(variance)));
}

function aggregateGameAccuracy(rows, allWinPercents) {
  const accuracies = rows.map((row) => row.accuracy).filter(Number.isFinite);
  if (!accuracies.length) return null;
  const windowSize = Math.max(2, Math.min(8, Math.floor((allWinPercents.length - 1) / 10)));
  const weighted = rows.reduce((acc, row) => {
    if (!Number.isFinite(row.accuracy)) return acc;
    const weight = windowWeight(allWinPercents, row.ply, windowSize);
    acc.weighted += row.accuracy * weight;
    acc.weights += weight;
    return acc;
  }, { weighted: 0, weights: 0 });
  const harmonic = accuracies.length / accuracies.reduce((sum, value) => sum + (value > 0 ? 1 / value : Infinity), 0);
  const volatilityMean = weighted.weights ? weighted.weighted / weighted.weights : 0;
  return Math.round(Math.max(0, Math.min(100, (volatilityMean + harmonic) / 2)));
}

export function calculateGameResults(moves, evaluations) {
  const winPercents = evaluations.map((entry) => Number.isFinite(entry?.cp) ? centipawnsToWinPercent(entry.cp) : null);
  const scoredMoves = moves.map((move, ply) => {
    const before = evaluations[ply]?.cp;
    const afterRaw = evaluations[ply + 1]?.cp;
    const after = Number.isFinite(afterRaw) ? -afterRaw : null;
    const beforeWin = Number.isFinite(before) ? centipawnsToWinPercent(before) : null;
    const afterWin = Number.isFinite(after) ? centipawnsToWinPercent(after) : null;
    const winLoss = Number.isFinite(beforeWin) && Number.isFinite(afterWin) ? Math.max(0, beforeWin - afterWin) : null;
    const accuracy = winLoss == null ? null : lichessMoveAccuracy(beforeWin, afterWin)?.accuracy ?? null;
    const cpl = Number.isFinite(before) && Number.isFinite(after) ? Math.max(0, before - after) : null;
    const category = winLoss == null ? null : winLoss >= 20 ? "Blunder" : winLoss >= 10 ? "Mistake" : winLoss >= 5 ? "Inaccuracy" : null;
    return { ...move, ply, accuracy, cpl, winLoss, category, depth: evaluations[ply]?.depth ?? null, elapsedMs: evaluations[ply]?.elapsedMs ?? null };
  });
  const sides = {};
  for (const color of ["white", "black"]) {
    const rows = scoredMoves.filter((move) => move.color === color);
    const cpls = rows.map((move) => move.cpl).filter(Number.isFinite);
    sides[color] = {
      accuracy: aggregateGameAccuracy(rows, winPercents),
      averageCpl: cpls.length ? Math.round(cpls.reduce((sum, value) => sum + value, 0) / cpls.length) : null,
      inaccuracies: rows.filter((move) => move.category === "Inaccuracy").length,
      mistakes: rows.filter((move) => move.category === "Mistake").length,
      blunders: rows.filter((move) => move.category === "Blunder").length,
      analyzedMoves: rows.filter((move) => Number.isFinite(move.accuracy)).length,
      totalMoves: rows.length,
    };
  }
  return { moves: scoredMoves, sides };
}

function parseInfo(line) {
  if (!line.startsWith("info ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1]);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  if (!scoreMatch) return null;
  return { depth: Number.isFinite(depth) ? depth : null, score: { type: scoreMatch[1], value: Number(scoreMatch[2]) } };
}

export async function analyzeGameWithStockfish({ game, onProgress = () => {}, signal, createWorker = createStockfishWorker, terminateWorker = terminateStockfishWorker }) {
  const worker = createWorker();
  let bufferHandler = null;
  let globalTimer = null;
  let cancelled = false;
  const startedAt = Date.now();
  const evaluations = Array(game.moves.length + 1).fill(null);
  let evaluationIndex = 0;
  let latestInfo = null;
  let currentResolve = null;
  let currentTimer = null;
  let workerUsable = true;
  let handshakeResolve;
  let handshakeReject;
  const handshake = new Promise((resolve, reject) => { handshakeResolve = resolve; handshakeReject = reject; });
  const stopCurrent = () => {
    if (currentTimer) clearTimeout(currentTimer);
    currentTimer = null;
    try { worker.postMessage("stop"); } catch {}
  };
  const cancel = () => { cancelled = true; stopCurrent(); currentResolve?.(null); handshakeReject?.(new Error("Analysis cancelled.")); };
  signal?.addEventListener("abort", cancel, { once: true });
  worker.onerror = (event) => {
    workerUsable = false;
    if (currentResolve) currentResolve(latestInfo);
    else handshakeReject?.(new Error(event?.message || "Stockfish worker failed."));
  };
  worker.onmessage = (event) => {
    const line = typeof event?.data === "string" ? event.data.trim() : "";
    if (line === "uciok") {
      worker.postMessage("setoption name Threads value 1");
      worker.postMessage("isready");
      return;
    }
    if (line === "readyok") { handshakeResolve(); return; }
    const info = parseInfo(line);
    if (info && (!latestInfo || (info.depth ?? 0) >= (latestInfo.depth ?? 0))) latestInfo = info;
    if (line.startsWith("bestmove ") && currentResolve) {
      const resolve = currentResolve;
      currentResolve = null;
      if (currentTimer) clearTimeout(currentTimer);
      currentTimer = null;
      resolve(latestInfo);
    }
  };
  try {
    globalTimer = setTimeout(() => { stopCurrent(); currentResolve?.(latestInfo); }, ADMIN_GAME_ANALYSIS.maxTotalMs);
    worker.postMessage("uci");
    await Promise.race([handshake, new Promise((_, reject) => setTimeout(() => reject(new Error("Stockfish initialization timed out.")), 15000))]);
    while (evaluationIndex < game.positions.length && !cancelled) {
      if (Date.now() - startedAt >= ADMIN_GAME_ANALYSIS.maxTotalMs) break;
      const terminal = game.terminal[evaluationIndex];
      if (terminal) {
        evaluations[evaluationIndex] = { cp: terminal === "checkmate" ? -ADMIN_GAME_ANALYSIS.mateCp : 0, depth: 22, elapsedMs: 0, terminal: true };
        evaluationIndex += 1;
        continue;
      }
      const remainingPositions = game.positions.length - evaluationIndex;
      const remainingMs = Math.max(0, ADMIN_GAME_ANALYSIS.maxTotalMs - (Date.now() - startedAt));
      const budgetMs = Math.max(1, Math.min(ADMIN_GAME_ANALYSIS.maxPositionMs, Math.floor(remainingMs / remainingPositions)));
      latestInfo = null;
      const searchStarted = Date.now();
      const result = await new Promise((resolve) => {
        currentResolve = resolve;
        currentTimer = setTimeout(() => {
          try { worker.postMessage("stop"); } catch {}
          currentTimer = setTimeout(() => {
            if (currentResolve === resolve) {
              currentResolve = null;
              workerUsable = false;
              resolve(latestInfo);
              try { terminateWorker(worker); } catch {}
            }
          }, 1500);
        }, budgetMs);
        worker.postMessage("ucinewgame");
        worker.postMessage(`position fen ${game.positions[evaluationIndex]}`);
        worker.postMessage(`go depth ${ADMIN_GAME_ANALYSIS.depthLimit}`);
      });
      if (cancelled) break;
      if (result?.score) evaluations[evaluationIndex] = { cp: scoreToCp(result.score), depth: result.depth, elapsedMs: Date.now() - searchStarted };
      evaluationIndex += 1;
      onProgress({ completed: evaluationIndex, total: game.positions.length, depth: result?.depth ?? null, elapsedMs: Date.now() - searchStarted });
      if (!workerUsable) break;
    }
    if (cancelled) throw new Error("Analysis cancelled.");
    return { ...calculateGameResults(game.moves, evaluations), evaluations, completedPositions: evaluationIndex, totalPositions: game.positions.length, elapsedMs: Date.now() - startedAt, timedOut: evaluationIndex < game.positions.length };
  } finally {
    if (globalTimer) clearTimeout(globalTimer);
    if (currentTimer) clearTimeout(currentTimer);
    signal?.removeEventListener("abort", cancel);
    try { worker.onmessage = null; worker.onerror = null; } catch {}
    try { terminateWorker(worker); } catch {}
  }
}
