import { Chess } from "chess.js";
import { normalizeFen } from "../services/firebase.js";

export const parsePvToSan = (fen, pv) => {
  if (!pv) return null;
  const parts = pv.trim().split(/\s+/);
  if (!parts.length) return null;
  const moveUci = parts[0];
  const from = moveUci.slice(0, 2);
  const to = moveUci.slice(2, 4);
  const promotion = moveUci.length > 4 ? moveUci[4] : undefined;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(fen));
    const move = chess.move({ from, to, promotion });
    if (!move) return null;
    return { san: move.san, from, to };
  } catch {
    return null;
  }
};

export const convertPvToSanLine = (fen, pv) => {
  if (!pv) return "";
  const parts = pv.trim().split(/\s+/);
  if (!parts.length) return "";
  try {
    const chess = new Chess();
    chess.load(normalizeFen(fen));
    const sanMoves = [];
    for (const moveUci of parts) {
      const from = moveUci.slice(0, 2);
      const to = moveUci.slice(2, 4);
      const promotion = moveUci.length > 4 ? moveUci[4] : undefined;
      const mv = chess.move({ from, to, promotion });
      if (!mv) break;
      sanMoves.push(mv.san);
    }
    return sanMoves.join(" ");
  } catch {
    return "";
  }
};
