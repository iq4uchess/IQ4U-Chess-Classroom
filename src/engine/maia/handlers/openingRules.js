import { Chess } from "chess.js";

function getPlyFromFen(fen) {
  const fields = String(fen).trim().split(/\s+/);
  const fullmove = Number(fields[5]);
  if (fields.length < 6 || !Number.isInteger(fullmove) || fullmove < 1) return null;
  return (fullmove - 1) * 2 + (fields[1] === "b" ? 1 : 0);
}

/** Keep the existing restriction against an a- or h-pawn push on either side's first move. */
export function isRookPawnOpeningPush(fen, uci) {
  if (typeof uci !== "string" || uci.length < 4) return false;
  const ply = getPlyFromFen(fen);
  if (ply === null || ply > 1) return false;

  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return false;
  }
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const piece = chess.get(from);
  if (piece?.type !== "p" || !["a", "h"].includes(from[0])) return false;
  const homeRank = piece.color === "w" ? "2" : "7";
  return from[1] === homeRank && to[0] === from[0];
}
