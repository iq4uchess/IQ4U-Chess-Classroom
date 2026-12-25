import { Chess } from "chess.js";
import { getMoveScoreAnnotation, getMoveScoreForPly } from "./moveScoreAnnotation.js";

const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const VALID_RESULTS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

function inferResult(chess) {
  if (chess.isCheckmate()) return chess.turn() === "w" ? "0-1" : "1-0";
  if (chess.isDraw()) return "1/2-1/2";
  return "*";
}

function wrapMovetext(groups, maxWidth = 80) {
  const lines = [];
  let line = "";
  for (const group of groups) {
    if (line && line.length + group.length + 1 > maxWidth) {
      lines.push(line);
      line = group;
    } else {
      line = line ? `${line} ${group}` : group;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function escapeHeaderValue(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

export function buildGamePgn({ moves = [], scoresByPly = {}, startingFen = null, result = null } = {}) {
  if (!Array.isArray(moves)) throw new TypeError("Game moves must be an array.");

  const requestedFen = startingFen || moves.find((move) => move?.before)?.before || DEFAULT_FEN;
  const initialFen = requestedFen === "startpos" ? DEFAULT_FEN : requestedFen;
  const chess = new Chess(initialFen);

  if (initialFen !== DEFAULT_FEN) {
    chess.setHeader("SetUp", "1");
    chess.setHeader("FEN", initialFen);
  }

  moves.forEach((entry, index) => {
    const played = entry?.from && entry?.to
      ? chess.move({ from: entry.from, to: entry.to, ...(entry.promotion ? { promotion: entry.promotion } : {}) })
      : entry?.san ? chess.move(entry.san) : null;
    if (!played) throw new Error(`Could not export move ${index + 1} as valid PGN.`);
  });

  const finalResult = VALID_RESULTS.has(result) ? result : inferResult(chess);
  chess.setHeader("Result", finalResult);
  const startFields = initialFen.split(/\s+/);
  const initialTurn = startFields[1] === "b" ? "b" : "w";
  let turn = initialTurn;
  let moveNumber = Math.max(1, Number.parseInt(startFields[5], 10) || 1);
  const sanMoves = chess.history();
  const movetextGroups = sanMoves.map((san, index) => {
    const movePrefix = turn === "w" ? `${moveNumber}. ` : index === 0 ? `${moveNumber}... ` : "";
    const annotation = getMoveScoreAnnotation(getMoveScoreForPly(scoresByPly, index));
    const scoreComment = annotation ? ` {${annotation.text}}` : "";
    if (turn === "b") moveNumber += 1;
    turn = turn === "w" ? "b" : "w";
    return `${movePrefix}${san}${scoreComment}`;
  });
  movetextGroups.push(finalResult);

  const headers = chess.getHeaders();
  const headerLines = Object.entries(headers)
    .filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => `[${key} "${escapeHeaderValue(value)}"]`);
  return `${headerLines.join("\n")}\n\n${wrapMovetext(movetextGroups)}`;
}
