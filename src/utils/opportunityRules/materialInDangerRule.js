import { SUBMISSION_STATUS, okResult, randomIncorrectResult } from './ruleContract.js';
import { assessSubmissionLegality, cloneFromFen, makeOpportunityId, topicMeta } from './chessHelpers.js';

const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });
const FILES = 'abcdefgh';

function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

function pieceValue(piece) {
  return PIECE_VALUES[piece?.type || piece] || 0;
}

function cloneWithTurn(chess, color) {
  const parts = chess.fen().split(' ');
  parts[1] = color;
  return cloneFromFen(parts.join(' '));
}

function squares() {
  return [...FILES].flatMap((file) => Array.from({ length: 8 }, (_, index) => `${file}${index + 1}`));
}

function exchangeBalance(chess, targetSquare) {
  const captures = chess.moves({ verbose: true }).filter((move) => move.to === targetSquare && !!move.captured);
  let best = 0;
  for (const move of captures) {
    const capturedValue = pieceValue(chess.get(targetSquare));
    const next = cloneFromFen(chess.fen());
    if (!next) continue;
    try {
      const played = next.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      if (!played) continue;
      best = Math.max(best, capturedValue - exchangeBalance(next, targetSquare));
    } catch {
      // Ignore malformed candidates; chess.js legal moves are authoritative.
    }
  }
  return best;
}

function captureSee(chess, move) {
  const capturedValue = pieceValue(chess.get(move.to));
  const after = cloneFromFen(chess.fen());
  if (!after) return null;
  try {
    const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
    return played ? capturedValue - exchangeBalance(after, move.to) : null;
  } catch {
    return null;
  }
}

function dangerousCaptures(chess, targetSquare, opponentColor) {
  const opponent = cloneWithTurn(chess, opponentColor);
  if (!opponent) return [];
  return opponent.moves({ verbose: true })
    .filter((move) => move.to === targetSquare && !!move.captured)
    .map((move) => ({ move, see: captureSee(opponent, move) }))
    .filter(({ see }) => see != null && see > 0);
}

function findDanger(chess, color) {
  const opponentColor = oppositeColor(color);
  return squares()
    .map((square) => ({ square, piece: chess.get(square) }))
    .filter(({ piece }) => piece?.color === color && piece.type !== 'k')
    .map(({ square, piece }) => ({
      square,
      piece,
      value: pieceValue(piece),
      attackers: dangerousCaptures(chess, square, opponentColor),
    }))
    .filter((entry) => entry.attackers.length > 0);
}

function isSafeDestination(chess, square, opponentColor) {
  return dangerousCaptures(chess, square, opponentColor).length === 0;
}

function makeOpportunity(topicId, move, danger, reason, category = 'danger-save') {
  return {
    opportunityId: makeOpportunityId(topicId, move),
    topicId,
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    san: move.san,
    piece: move.piece,
    canonicalMoveKey: `${move.from}${move.to}${move.promotion ? String(move.promotion).toLowerCase() : ''}`,
    category,
    dangerSquare: danger.square,
    dangerPiece: danger.piece.type,
    dangerSee: Math.max(...danger.attackers.map(({ see }) => see)),
    reason,
  };
}

function moveKey(move) {
  return `${move?.from || ''}${move?.to || ''}${String(move?.promotion || '').toLowerCase()}`;
}

function moveMatchesOpportunity(opportunity, move) {
  const candidates = Array.isArray(opportunity?.acceptableMoves) && opportunity.acceptableMoves.length
    ? opportunity.acceptableMoves
    : [opportunity];
  return candidates.some((candidate) => moveKey(candidate) === moveKey(move));
}

function countControlledEmptySquares(chess, from, color) {
  return squares().filter((square) => !chess.get(square) && chess.attackers(square, color).includes(from)).length;
}

function isBetween(source, target, candidate) {
  const file = (square) => FILES.indexOf(square[0]);
  const rank = (square) => Number(square[1]) - 1;
  const sx = file(source), sy = rank(source), tx = file(target), ty = rank(target);
  const dx = tx - sx, dy = ty - sy;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  let x = sx + stepX, y = sy + stepY;
  while (x !== tx || y !== ty) {
    if (`${FILES[x]}${y + 1}` === candidate) return true;
    x += stepX;
    y += stepY;
  }
  return false;
}

function moveBlocksDanger(chess, move, danger) {
  return danger.attackers.some(({ move: attackerMove }) => {
    const attacker = chess.get(attackerMove.from);
    if (!attacker || !['b', 'r', 'q'].includes(attacker.type)) return false;
    return isBetween(attackerMove.from, danger.square, move.to);
  });
}

function analyzePositionInternal(fen) {
  const chess = cloneFromFen(fen);
  if (!chess) return null;
  const color = chess.turn();
  const opponentColor = oppositeColor(color);
  const danger = findDanger(chess, color);
  if (!danger.length) return { danger, opportunities: [] };

  const safeSquareMovesByDanger = new Map(danger.map((entry) => [entry.square, []]));
  const tacticalOpportunities = chess.moves({ verbose: true }).flatMap((move) => {
    const after = cloneFromFen(fen);
    if (!after) return [];
    try {
      const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      if (!played || !isSafeDestination(after, move.to, opponentColor)) return [];
      const remainingDanger = findDanger(after, color);
      const saved = danger.filter((entry) => !remainingDanger.some((next) => next.square === entry.square));
      const opportunities = [];
      for (const entry of saved) {
        if (move.from === entry.square && move.to !== entry.square && !move.captured) {
          safeSquareMovesByDanger.get(entry.square)?.push({
            move,
            controlledEmptySquareCount: countControlledEmptySquares(after, move.to, color),
          });
          continue;
        }
        const category = move.captured
          ? 'capture'
          : moveBlocksDanger(chess, move, entry)
            ? 'block'
            : 'defense';
        opportunities.push(makeOpportunity(
          'material-in-danger',
          move,
          entry,
          `saves-material-by-${category}`,
          category,
        ));
      }
      return opportunities;
    } catch {
      return [];
    }
  });

  const safeSquareOpportunities = [];
  for (const entry of danger) {
    const candidates = (safeSquareMovesByDanger.get(entry.square) || [])
      // These are alternatives for one endangered piece: any SEE-safe legal
      // escape is sufficient. Activity only chooses the representative shown
      // in analysis; it must not exclude otherwise safe submitted moves.
      .sort((a, b) => b.controlledEmptySquareCount - a.controlledEmptySquareCount
        || moveKey(a.move).localeCompare(moveKey(b.move)));
    if (!candidates.length) continue;
    const selected = candidates[0];
    const opportunity = makeOpportunity(
      'material-in-danger',
      selected.move,
      entry,
      'saves-material-by-moving-to-safe-square',
      'safe-square',
    );
    opportunity.controlledEmptySquareCount = selected.controlledEmptySquareCount;
    opportunity.acceptableMoves = candidates.map(({ move }) => ({
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      san: move.san,
    }));
    safeSquareOpportunities.push(opportunity);
  }
  const unique = new Map([...tacticalOpportunities, ...safeSquareOpportunities]
    .map((opportunity) => [opportunity.opportunityId, opportunity]));
  return { danger, opportunities: [...unique.values()] };
}

export const materialInDangerRule = {
  topicId: 'material-in-danger',

  analyzePosition({ fen, topic }) {
    const meta = topicMeta(topic);
    const analysis = analyzePositionInternal(fen);
    if (!analysis) return { ...meta, opportunities: [], danger: [], actualCount: 0, actualOpportunitiesKnown: false, reason: 'invalid-fen' };
    return {
      ...meta,
      danger: analysis.danger.map((entry) => ({
        square: entry.square,
        piece: entry.piece.type,
        see: Math.max(...entry.attackers.map(({ see }) => see)),
        attackerCount: entry.attackers.length,
      })),
      opportunities: analysis.opportunities,
      actualCount: analysis.opportunities.length,
      actualOpportunitiesKnown: true,
    };
  },

  validateSubmission({ fen, topic, submission }) {
    const meta = topicMeta(topic);
    const legality = assessSubmissionLegality(fen, submission);
    if (!legality.chessLegal) {
      return { ...meta, status: SUBMISSION_STATUS.ILLEGAL, reason: legality.reason || 'illegal-move', message: legality.message || 'This move is not legal in the current position.', chessLegal: false, matchedOpportunityId: null, submission };
    }
    const analysis = analyzePositionInternal(fen);
    const move = { from: legality.from, to: legality.to, promotion: legality.promotion || null };
    const match = analysis?.opportunities.find((opportunity) => moveMatchesOpportunity(opportunity, move));
    if (!match) return randomIncorrectResult({ ...meta, reason: 'does-not-save-material-in-danger', message: 'This move does not save material that is in danger.', chessLegal: true, matchedOpportunityId: null, submission, correctSan: legality.san });
    return okResult({ ...meta, reason: match.reason, message: 'Correct: this move saves material in danger.', chessLegal: true, matchedOpportunityId: match.opportunityId, matchedOpportunity: match, submission, correctSan: legality.san });
  },
};

