import { Chess } from "chess.js";

const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function normalizeFen(fen) {
  return !fen || fen === "startpos" ? DEFAULT_FEN : fen;
}

export function deriveMoveMetadata(previousFen, lastMove) {
  if (!previousFen || !Array.isArray(lastMove) || lastMove.length < 2) return null;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(previousFen));
    const move = chess.move({ from: lastMove[0], to: lastMove[1], promotion: lastMove[2] || "q" });
    if (!move) return null;
    return {
      san: move.san || null,
      uci: `${move.from || ""}${move.to || ""}${move.promotion || ""}`,
      lastMove: [move.from, move.to]
    };
  } catch {
    return null;
  }
}

export function applyMoveOnFen(fen, move) {
  if (!move?.from || !move?.to) return null;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(fen));
    if (chess.isGameOver()) return null;
    const made = chess.move({ from: move.from, to: move.to, promotion: move.promotion || "q" });
    if (!made) return null;
    return {
      nextFen: chess.fen(),
      lastMove: [made.from, made.to],
      san: made.san || null,
      uci: `${made.from || ""}${made.to || ""}${made.promotion || ""}`
    };
  } catch {
    return null;
  }
}

export function inferLastMoveBetweenFens(previousFen, nextFen) {
  if (!previousFen || !nextFen || previousFen === nextFen) return null;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(previousFen));
    for (const move of chess.moves({ verbose: true })) {
      const candidate = new Chess();
      candidate.load(normalizeFen(previousFen));
      candidate.move({ from: move.from, to: move.to, promotion: move.promotion });
      if (candidate.fen() === nextFen) return [move.from, move.to];
    }
  } catch {}
  return null;
}

