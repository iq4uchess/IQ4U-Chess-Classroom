// Play chess helpers (extracted from src/pages/play.jsx in refactor phase C3).
// Pure module — no React, no Firebase, no Chessground, no UI, no side effects.
//
// The four function bodies are relocated byte-for-byte from the module scope of
// play.jsx; only `export ` was prepended to each signature.
//
// `getDestsBothTurns` is DEAD CODE — it has no caller anywhere in the repo. It is
// kept verbatim per the refactor blueprint §24 (preserved defect D4); do not delete it.
// `fenKey` is only read by `deriveMoveBetweenFens` (same as before the extraction);
// it is exported because the blueprint §9 assigns it to this module.

import { Chess } from "chess.js";
import { DEFAULT_FEN } from "../constants/playConstants.js";

export function getDests(chess) {
  const dests = new Map();
  if (!chess) return dests;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const squares =
    chess.SQUARES ||
    Chess.SQUARES ||
    files.flatMap((f) => ranks.map((r) => `${f}${r}`));
  squares.forEach((s) => dests.set(s, []));
  squares.forEach((s) => {
    const moves = chess.moves({ square: s, verbose: true });
    if (moves.length) dests.set(s, moves.map((m) => m.to));
  });
  return dests;
}

export function getDestsBothTurns(chess) {
  const dests = getDests(chess);
  try {
    const parts = chess.fen().split(" ");
    if (parts.length >= 2) {
      parts[1] = parts[1] === "w" ? "b" : "w";
      const clone = new Chess();
      clone.load(parts.join(" "));
      const other = getDests(clone);
      for (const [square, moves] of other.entries()) {
        const existing = dests.get(square) || [];
        const merged = Array.from(new Set([...existing, ...moves]));
        dests.set(square, merged);
      }
    }
  } catch {}
  return dests;
}

export function fenKey(fen) {
  if (!fen) return "";
  const raw = fen === "startpos" ? DEFAULT_FEN : fen;
  return raw.split(" ").slice(0, 4).join(" ");
}

export function deriveMoveBetweenFens(prevFen, nextFen) {
  const startFen = prevFen === "startpos" ? DEFAULT_FEN : prevFen;
  const targetFen = nextFen === "startpos" ? DEFAULT_FEN : nextFen;
  if (!startFen || !targetFen) return null;
  const chess = new Chess();
  try {
    chess.load(startFen);
  } catch {
    return null;
  }
  const targetKey = fenKey(targetFen);
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    const clone = new Chess();
    try {
      clone.load(startFen);
      const played = clone.move({ from: m.from, to: m.to, promotion: m.promotion || "q" });
      if (!played) continue;
      const outFen = clone.fen();
      if (outFen === targetFen || fenKey(outFen) === targetKey) {
        return {
          san: played.san,
          fen: outFen,
          before: startFen,
          from: played.from,
          to: played.to,
          promotion: played.promotion || null
        };
      }
    } catch {}
  }
  return null;
}
