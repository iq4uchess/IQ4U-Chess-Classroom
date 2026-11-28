import { Chess } from "chess.js";
import { ENGINE_ARROW_BRUSHES } from "../constants/engineArrows.js";

const PRIMARY_BRUSHES = [
  ENGINE_ARROW_BRUSHES.enginePv1Green.key,
  ENGINE_ARROW_BRUSHES.enginePvPly2Blue.key,
  ENGINE_ARROW_BRUSHES.enginePvPly3Blue.key,
  ENGINE_ARROW_BRUSHES.enginePvPly4Blue.key
];

const OPPONENT_BRUSHES = [
  ENGINE_ARROW_BRUSHES.enginePv1Red.key,
  ENGINE_ARROW_BRUSHES.enginePv2Orange.key,
  ENGINE_ARROW_BRUSHES.enginePv3Orange.key,
  ENGINE_ARROW_BRUSHES.enginePv4Orange.key
];

/**
 * Replay a UCI PV from a FEN and return the legal moves that were replayed.
 * The caller owns the returned array; the supplied FEN/PV are never mutated.
 */
export function loadUciLine(fen, uciMoves) {
  return loadUciLineWithSide(fen, uciMoves).map(({ from, to }) => ({ from, to }));
}

function loadUciLineWithSide(fen, uciMoves) {
  if (typeof fen !== "string" || !fen.trim() || typeof uciMoves !== "string") return [];

  const moves = uciMoves.trim().split(/\s+/).filter(Boolean);
  if (!moves.length) return [];

  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return [];
  }

  const replayed = [];
  for (const uci of moves) {
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const side = chess.turn();
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      replayed.push({ from: move.from, to: move.to, side });
    } catch {
      break;
    }
  }
  return replayed;
}

function buildPrimaryArrows(primaryState, currentFen) {
  const pv1 = primaryState?.[1]?.pv;
  const primarySide = currentFen?.trim().split(/\s+/)[1];
  const replayed = loadUciLineWithSide(currentFen, pv1)
    .filter(({ side }) => side === primarySide)
    .slice(0, 4);

  return replayed.map(({ from, to }, index) => ({
    orig: from,
    dest: to,
    brush: PRIMARY_BRUSHES[index],
    ownership: "primary"
  }));
}

function flipSideToMove(fen) {
  if (typeof fen !== "string" || !fen.trim()) return null;
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2 || (parts[1] !== "w" && parts[1] !== "b")) return null;
  parts[1] = parts[1] === "w" ? "b" : "w";
  return parts.join(" ");
}

function buildOpponentArrows(otherState, currentFen) {
  const otherFen = flipSideToMove(currentFen);
  if (!otherFen) return [];

  return OPPONENT_BRUSHES.flatMap((brush, index) => {
    const entry = otherState?.[index + 1];
    const firstMove = loadUciLine(otherFen, entry?.pv).slice(0, 1)[0];
    if (!firstMove) return [];
    return [{
      orig: firstMove.from,
      dest: firstMove.to,
      brush,
      ownership: "other"
    }];
  });
}

const MAX_CACHE_ENTRIES = 128;
const arrowCache = new Map();
let cacheOrder = [];

function cacheKey(primaryState, otherState, currentFen) {
  return `${currentFen}|${JSON.stringify(primaryState)}|${JSON.stringify(otherState)}`;
}

function cacheGet(key) {
  return arrowCache.get(key);
}

function cacheSet(key, value) {
  if (arrowCache.has(key)) return;
  if (arrowCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cacheOrder.shift();
    if (oldest) arrowCache.delete(oldest);
  }
  arrowCache.set(key, value);
  cacheOrder.push(key);
}

/**
 * Build board arrows from the PV data already consumed by the Analysis Panel.
 * Results are memoized by input key so repeated calls with identical FEN/PV
 * state avoid rebuilding Chess instances and replaying lines.
 */
export function buildEngineArrows({ primaryState, otherState, currentFen } = {}) {
  const key = cacheKey(primaryState, otherState, currentFen);
  const cached = cacheGet(key);
  if (cached) return cached;

  const result = {
    primaryArrows: buildPrimaryArrows(primaryState, currentFen),
    opponentArrows: buildOpponentArrows(otherState, currentFen)
  };
  cacheSet(key, result);
  return result;
}

export function combineEngineArrows(primaryArrows, opponentArrows) {
  return primaryArrows.concat(opponentArrows);
}
