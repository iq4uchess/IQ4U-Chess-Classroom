import { Chess } from "chess.js";
import { DEFAULT_FEN } from "../constants/adminConstants.js";
import { normalizeFen } from "../services/firebase.js";

export const fenPositionKey = (fen) => {
  if (!fen) return "";
  const raw = fen === "startpos" ? DEFAULT_FEN : fen;
  return raw.split(" ").slice(0, 4).join(" ");
};

export const inferLastMove = (prevFen, nextFen) => {
  if (!prevFen || !nextFen || prevFen === nextFen) return null;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(prevFen));
    const moves = chess.moves({ verbose: true });
    for (const m of moves) {
      const c = new Chess();
      c.load(normalizeFen(prevFen));
      c.move({ from: m.from, to: m.to, promotion: m.promotion });
      if (c.fen() === nextFen) {
        return [m.from, m.to];
      }
    }
  } catch {}
  return null;
};
