import { Chess } from "chess.js";
import { parseLevelTwoInfo } from "./levelTwoTacticalFilter.js";

const ENDGAME_PHASE_LIMIT = 8;
const PIECE_PHASE = Object.freeze({ q: 4, r: 2, b: 1, n: 1 });

export function isLevelThreeEndgame(fen) {
  try {
    const chess = new Chess(fen);
    const phase = chess.board().flat().reduce((total, piece) => (
      total + (piece ? (PIECE_PHASE[piece.type] || 0) : 0)
    ), 0);
    return phase <= ENDGAME_PHASE_LIMIT;
  } catch {
    return false;
  }
}

function isMateInFour(score) {
  return score?.scoreType === "mate"
    && Number.isFinite(score.score)
    && score.score > 0
    && score.score <= 4;
}

export function selectLevelThreeMove(infoLines, firstCandidate) {
  const latestByMove = new Map();
  for (const line of infoLines || []) {
    const parsed = parseLevelTwoInfo(line);
    if (!parsed) continue;
    const existing = latestByMove.get(parsed.move);
    if (!existing || parsed.depth >= existing.depth) latestByMove.set(parsed.move, parsed);
  }

  const primary = latestByMove.get(firstCandidate);
  if (!isMateInFour(primary)) return firstCandidate || null;

  const alternatives = [...latestByMove.values()]
    .filter((candidate) => candidate.move !== firstCandidate && !isMateInFour(candidate))
    .sort((a, b) => a.multipv - b.multipv || b.depth - a.depth);
  return alternatives[0]?.move || null;
}
