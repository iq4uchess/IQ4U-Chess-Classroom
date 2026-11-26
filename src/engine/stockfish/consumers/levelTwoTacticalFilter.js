import { Chess } from "chess.js";
import { canonicalMoveKey } from "../../../utils/opportunityRules/chessHelpers.js";
import { threatRule } from "../../../utils/opportunityRules/threatRule.js";

const PIECE_VALUE = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });

function uciMove(move) {
  return `${move.from}${move.to}${move.promotion || ""}`;
}

function lineSquares(from, to) {
  const fileDelta = Math.sign(to.charCodeAt(0) - from.charCodeAt(0));
  const rankDelta = Math.sign(Number(to[1]) - Number(from[1]));
  const fileDistance = Math.abs(to.charCodeAt(0) - from.charCodeAt(0));
  const rankDistance = Math.abs(Number(to[1]) - Number(from[1]));
  if (fileDelta === 0 && rankDelta === 0) return [];
  if (fileDelta !== 0 && rankDelta !== 0 && fileDistance !== rankDistance) return [];

  const squares = [];
  let file = from.charCodeAt(0) + fileDelta;
  let rank = Number(from[1]) + rankDelta;
  while (file !== to.charCodeAt(0) || rank !== Number(to[1])) {
    squares.push(`${String.fromCharCode(file)}${rank}`);
    file += fileDelta;
    rank += rankDelta;
  }
  return squares;
}

function sliderCanReach(piece, from, to) {
  const fileDistance = Math.abs(from.charCodeAt(0) - to.charCodeAt(0));
  const rankDistance = Math.abs(Number(from[1]) - Number(to[1]));
  if (piece === "q") return fileDistance === 0 || rankDistance === 0 || fileDistance === rankDistance;
  if (piece === "r") return fileDistance === 0 || rankDistance === 0;
  if (piece === "b") return fileDistance === rankDistance;
  return false;
}

function xrayPairs(chess, color) {
  const enemy = color === "w" ? "b" : "w";
  const pairs = new Set();
  for (let rank = 1; rank <= 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const from = `${String.fromCharCode(97 + file)}${rank}`;
      const piece = chess.get(from);
      if (!piece || piece.color !== color || !["b", "r", "q"].includes(piece.type)) continue;
      for (let targetRank = 1; targetRank <= 8; targetRank += 1) {
        for (let targetFile = 0; targetFile < 8; targetFile += 1) {
          const to = `${String.fromCharCode(97 + targetFile)}${targetRank}`;
          const target = chess.get(to);
          if (!target || target.color !== enemy || target.type === "k" || !sliderCanReach(piece.type, from, to)) continue;
          const between = lineSquares(from, to);
          if (between.length && between.filter((square) => !!chess.get(square)).length === 1) {
            pairs.add(`${from}:${to}`);
          }
        }
      }
    }
  }
  return pairs;
}

function isForkAfterMove(chess, move, movingColor) {
  const enemy = movingColor === "w" ? "b" : "w";
  let valuableTargets = 0;
  for (let rank = 1; rank <= 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const square = `${String.fromCharCode(97 + file)}${rank}`;
      const target = chess.get(square);
      if (!target || target.color !== enemy || target.type === "k" || PIECE_VALUE[target.type] < 3) continue;
      if (chess.attackers(square, movingColor).includes(move.to)) valuableTargets += 1;
    }
  }
  return valuableTargets >= 2;
}

function isDeflectionAfterMove(before, after, move, movingColor) {
  const enemy = movingColor === "w" ? "b" : "w";
  const movedPiece = after.get(move.to);
  if (!movedPiece) return false;

  for (let rank = 1; rank <= 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const targetSquare = `${String.fromCharCode(97 + file)}${rank}`;
      const target = after.get(targetSquare);
      if (!target || target.color !== enemy || target.type === "k" || PIECE_VALUE[target.type] < 5) continue;
      const oldDefenders = before.attackers(targetSquare, enemy);
      if (!oldDefenders.length) continue;
      const stillDefended = after.attackers(targetSquare, enemy);
      const removedDefender = oldDefenders.some((square) => !stillDefended.includes(square));
      if (!removedDefender) continue;

      const attackedDefender = oldDefenders.some((square) => (
        after.attackers(square, movingColor).includes(move.to)
      ));
      if (attackedDefender) return true;
    }
  }
  return false;
}

function isDecoyAfterMove(chess, move, movingColor) {
  const enemy = movingColor === "w" ? "b" : "w";
  const movedPiece = chess.get(move.to);
  if (!movedPiece) return false;
  const enemyAttackers = chess.attackers(move.to, enemy);
  if (!enemyAttackers.length) return false;
  return enemyAttackers.some((square) => {
    const attacker = chess.get(square);
    return attacker && PIECE_VALUE[movedPiece.type] <= PIECE_VALUE[attacker.type];
  });
}

function isThreatOpportunity(fen, move) {
  const result = threatRule.validateSubmission({
    fen,
    topic: { id: "threat" },
    submission: { from: move.from, to: move.to, promotion: move.promotion || undefined },
  });
  return result.status === "correct";
}

function moveIsTactical(fen, moveText, mateScore = null) {
  if (mateScore != null && mateScore > 0) return true;
  const before = new Chess(fen);
  const legalMove = before.moves({ verbose: true }).find((move) => (
    canonicalMoveKey(move) === String(moveText || "").toLowerCase()
  ));
  if (!legalMove) return true;

  const movingColor = before.turn();
  const beforeXrays = xrayPairs(before, movingColor);
  const after = new Chess(fen);
  const played = after.move({ from: legalMove.from, to: legalMove.to, promotion: legalMove.promotion || undefined });
  if (!played) return true;

  // Every checking move is treated as forcing, including checking captures.
  if (after.inCheck()) return true;

  if (isThreatOpportunity(fen, legalMove)) return true;

  if (isForkAfterMove(after, legalMove, movingColor)) return true;

  // A newly revealed slider attack is a discovered attack.
  const enemy = movingColor === "w" ? "b" : "w";
  for (let rank = 1; rank <= 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const targetSquare = `${String.fromCharCode(97 + file)}${rank}`;
      const target = after.get(targetSquare);
      if (!target || target.color !== enemy || target.type === "k" || PIECE_VALUE[target.type] < 3) continue;
      for (const attackerSquare of after.attackers(targetSquare, movingColor)) {
        if (attackerSquare === legalMove.to || before.attackers(targetSquare, movingColor).includes(attackerSquare)) continue;
        const attacker = after.get(attackerSquare);
        if (attacker && ["b", "r", "q"].includes(attacker.type)) return true;
      }
    }
  }

  const afterXrays = xrayPairs(after, movingColor);
  if ([...afterXrays].some((pair) => !beforeXrays.has(pair))) return true;
  if (isDeflectionAfterMove(before, after, legalMove, movingColor)) return true;
  if (isDecoyAfterMove(after, legalMove, movingColor)) return true;
  return false;
}

export function parseLevelTwoInfo(line) {
  if (!line.startsWith("info ") || !line.includes(" pv ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1]);
  const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pv = line.slice(line.indexOf(" pv ") + 4).trim().split(/\s+/);
  if (!Number.isFinite(depth) || !pv[0]) return null;
  return {
    depth,
    multipv,
    move: pv[0],
    pv,
    scoreType: scoreMatch?.[1] || null,
    score: scoreMatch ? Number(scoreMatch[2]) : null,
  };
}

export async function selectLevelTwoMove(
  fen,
  infoLines,
  firstCandidate,
  { random = Math.random, shouldCancel = () => false } = {},
) {
  const latestByPv = new Map();
  for (const line of infoLines) {
    const parsed = parseLevelTwoInfo(line);
    if (!parsed) continue;
    const existing = latestByPv.get(parsed.multipv);
    if (!existing || parsed.depth >= existing.depth) latestByPv.set(parsed.multipv, parsed);
  }

  const candidates = [];
  const candidatesToCheck = [];
  const add = (candidate) => {
    if (!candidate?.move || candidatesToCheck.some((item) => item.move === candidate.move)) return;
    candidatesToCheck.push(candidate);
  };
  if (firstCandidate && firstCandidate !== "(none)") add({ move: firstCandidate });
  [...latestByPv.values()].sort((a, b) => a.multipv - b.multipv).forEach(add);

  for (const candidate of candidatesToCheck) {
    if (shouldCancel()) return null;
    if (!moveIsTactical(fen, candidate.move, candidate.scoreType === "mate" ? candidate.score : null)) {
      candidates.push(candidate);
      const position = new Chess(fen);
      const move = position.moves({ verbose: true }).find((item) => (
        canonicalMoveKey(item) === candidate.move.toLowerCase()
      ));
      if (candidate.move === firstCandidate && move?.isCapture()) return firstCandidate;
    }
    // Let the hard-deadline timer run between candidate classifications.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (shouldCancel()) return null;

  if (candidates.length) {
    // Keep the choice weak: select randomly from the engine's safe candidate set.
    return candidates[Math.floor(random() * candidates.length)].move;
  }

  // Last-resort legal move. Prefer a non-checking, non-capturing move; this
  // path is used only if every searched candidate has a tactical marker.
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  const quiet = legal.filter((move) => {
    if (move.isCapture()) return false;
    const next = new Chess(fen);
    const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    return !!played && !next.inCheck();
  });
  const fallback = quiet.length ? quiet : legal;
  if (!fallback.length) return firstCandidate || "(none)";
  return uciMove(fallback[Math.floor(random() * fallback.length)]);
}
