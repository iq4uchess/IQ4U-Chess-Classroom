export function getGameOutcome(chess) {
  if (!chess) return null;
  if (chess.isCheckmate?.()) return { kind: "win", reason: "checkmate", winnerColor: chess.turn() === "w" ? "black" : "white" };
  if (chess.isStalemate?.()) return { kind: "draw", reason: "stalemate" };
  if (chess.isInsufficientMaterial?.()) return { kind: "draw", reason: "insufficient-material" };
  const halfMoves = Number(String(chess.fen?.() || "").split(/\s+/)[4] || 0);
  if (halfMoves >= 150) return { kind: "draw", reason: "seventy-five-move" };
  if (chess.isThreefoldRepetition?.()) return { kind: "claimable", reason: "threefold-repetition" };
  if (chess.isDrawByFiftyMoves?.()) return { kind: "claimable", reason: "fifty-move" };
  return null;
}

export function isAutomaticGameOver(chess) {
  const outcome = getGameOutcome(chess);
  return Boolean(outcome && outcome.kind !== "claimable");
}

export function getDrawReasonLabel(reason) {
  return ({
    stalemate: "Stalemate",
    "insufficient-material": "Draw by insufficient material",
    "threefold-repetition": "Draw by threefold repetition",
    "fifty-move": "Draw by 50-move rule",
    "seventy-five-move": "Draw by 75-move rule",
  })[reason] || "Draw";
}
