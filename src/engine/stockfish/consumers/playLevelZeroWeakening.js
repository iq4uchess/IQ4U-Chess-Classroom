import { Chess } from "chess.js";
import { canonicalMoveKey } from "../../../utils/opportunityRules/chessHelpers.js";
import { threatRule } from "../../../utils/opportunityRules/threatRule.js";

/**
 * Level 0 ignores Stockfish's tactical choice and picks randomly among legal
 * non-capturing moves. Captures are used only when every legal move captures
 * (for example, when a capture is the only way to escape check).
 */
export function chooseLevelZeroMove(fen, engineMove, random = Math.random) {
  if (!engineMove || engineMove === "(none)") return engineMove;
  try {
    const chess = new Chess(fen);
    const legalMoves = chess.moves({ verbose: true });
    const nonCaptures = legalMoves.filter((move) => !move.isCapture());
    const choices = nonCaptures.length > 0 ? nonCaptures : legalMoves;

    if (choices.length === 0) return engineMove;
    const { from, to, promotion } = choices[Math.floor(random() * choices.length)];
    return `${from}${to}${promotion || ""}`;
  } catch {
    return engineMove;
  }
}

/**
 * Level 1 avoids captures when a non-capturing legal move is available, while
 * always preserving a Stockfish-selected promotion. It also avoids non-
 * promoting quiet moves that match the project's Threat opportunity rule.
 */
export function chooseLevelOneMove(fen, engineMove, random = Math.random) {
  if (!engineMove || engineMove === "(none)") return engineMove;

  try {
    const chess = new Chess(fen);
    const legalMoves = chess.moves({ verbose: true });
    const selectedMove = legalMoves.find((move) => (
      canonicalMoveKey(move) === engineMove.toLowerCase()
    ));

    if (!selectedMove || selectedMove.promotion) return engineMove;

    const nonCaptures = legalMoves.filter((move) => !move.isCapture());
    if (selectedMove.isCapture()) {
      if (nonCaptures.length === 0) return engineMove;
      let threatKeys = new Set();
      try {
        threatKeys = new Set(threatRule.analyzePosition({
          fen,
          topic: { id: "threat" },
        }).opportunities.map((opportunity) => opportunity.canonicalMoveKey));
      } catch {}
      const nonThreats = nonCaptures.filter((move) => !threatKeys.has(canonicalMoveKey(move)));
      const alternatives = nonThreats.length ? nonThreats : nonCaptures;
      const { from, to, promotion } = alternatives[Math.floor(random() * alternatives.length)];
      return `${from}${to}${promotion || ""}`;
    }

    const threatKeys = new Set(threatRule.analyzePosition({
      fen,
      topic: { id: "threat" },
    }).opportunities.map((opportunity) => opportunity.canonicalMoveKey));

    if (!threatKeys.has(canonicalMoveKey(selectedMove))) return engineMove;

    const alternatives = nonCaptures.filter((move) => (
      !threatKeys.has(canonicalMoveKey(move))
    ));

    if (alternatives.length === 0) return engineMove;
    const { from, to, promotion } = alternatives[Math.floor(random() * alternatives.length)];
    return `${from}${to}${promotion || ""}`;
  } catch {
    return engineMove;
  }
}
