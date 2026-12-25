import { Chess } from 'chess.js';

/**
 * Opportunity rule chess helpers (Phase 2). Engine-free; all board operations
 * run on cloned chess.js instances from the original FEN. Never mutate a live
 * chessRef/Chessground.
 */

export function cloneFromFen(fen) {
  const chess = new Chess();
  try {
    // chess.js accepts `startpos` in some contexts; normalize to standard FEN.
    const raw = fen === 'startpos' ? undefined : fen;
    if (raw == null) return chess;
    const ok = chess.load(raw);
    if (ok === false) return null;
    return chess;
  } catch {
    return null;
  }
}

export function normalizeSquare(s) {
  return typeof s === 'string' ? s.trim().toLowerCase() : '';
}

export function isPromotionMoveVerbose(move) {
  return !!move && (move.flags?.includes?.('p') || !!move.promotion);
}

export function canonicalMoveKey({ from, to, promotion } = {}) {
  const f = normalizeSquare(from);
  const t = normalizeSquare(to);
  const p = promotion ? String(promotion).toLowerCase() : '';
  if (!f || !t) return '';
  return p ? `${f}${t}${p}` : `${f}${t}`;
}

export function verboseMatchesSubmission(verbose, submission = {}) {
  if (!verbose) return false;
  const from = normalizeSquare(submission.from);
  const to = normalizeSquare(submission.to);
  if (from && to) {
    if (normalizeSquare(verbose.from) !== from || normalizeSquare(verbose.to) !== to) return false;
    const subPromo = submission.promotion ? String(submission.promotion).toLowerCase() : '';
    // Some Chessground callbacks pass their default promotion ('q') even for
    // ordinary moves. Only compare promotion metadata when the legal move is
    // actually a promotion; a non-promotion must still match by its squares.
    if (verbose.promotion) return !!subPromo && String(verbose.promotion).toLowerCase() === subPromo;
    return true;
  }
  const san = typeof submission.san === 'string' ? submission.san.trim() : typeof submission.attemptedSan === 'string' ? submission.attemptedSan.trim() : '';
  if (san) return verbose.san === san;
  return false;
}

export function findLegalVerboseMove(fen, submission = {}) {
  const chess = cloneFromFen(fen);
  if (!chess) return { ok: false, reason: 'invalid-fen', chess: null, move: null };
  const moves = chess.moves({ verbose: true });
  const move = moves.find((m) => verboseMatchesSubmission(m, submission)) || null;
  return { ok: true, chess, moves, move };
}

/**
 * Validate whether a submission is a legal chess move in original FEN.
 * Never mutates live board; uses clone only.
 */
export function assessSubmissionLegality(fen, submission = {}) {
  const res = findLegalVerboseMove(fen, submission);
  if (!res.ok) return { chessLegal: false, reason: res.reason, move: null };
  if (!res.move) {
    return {
      chessLegal: false,
      reason: 'illegal-move',
      move: null,
      message: 'This move is not legal in the current position.',
    };
  }
  return {
    chessLegal: true,
    reason: null,
    move: res.move,
    san: res.move.san,
    from: res.move.from,
    to: res.move.to,
    piece: res.move.piece,
    promotion: res.move.promotion || null,
  };
}

export function moveGivesCheckToOpponent(fen, verboseMove) {
  if (!verboseMove) return false;
  const chess = cloneFromFen(fen);
  if (!chess) return false;
  try {
    const played = chess.move({
      from: verboseMove.from,
      to: verboseMove.to,
      promotion: verboseMove.promotion || undefined,
    });
    return !!played && chess.inCheck();
  } catch {
    return false;
  }
}

function kingSquare(chess, color) {
  const board = chess?.board?.() || [];
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = board[rank]?.[file];
      if (piece?.type === 'k' && piece.color === color) {
        return `${'abcdefgh'[file]}${8 - rank}`;
      }
    }
  }
  return null;
}

function isPinnedToKing(chess, square) {
  const piece = chess?.get?.(square);
  if (!piece || piece.type === 'k') return false;
  const king = kingSquare(chess, piece.color);
  if (!king) return false;
  const directions = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];
  const kingFile = 'abcdefgh'.indexOf(king[0]);
  const kingRank = Number(king[1]) - 1;
  for (const [df, dr] of directions) {
    let file = kingFile + df;
    let rank = kingRank + dr;
    let candidate = null;
    while (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
      const at = `${'abcdefgh'[file]}${rank + 1}`;
      const occupant = chess.get(at);
      if (occupant) {
        if (!candidate && occupant.color === piece.color) {
          candidate = at;
        } else {
          if (candidate === square && occupant.color !== piece.color) {
            const orthogonal = df === 0 || dr === 0;
            if (occupant.type === 'q' || (orthogonal && occupant.type === 'r') || (!orthogonal && occupant.type === 'b')) return true;
          }
          break;
        }
      }
      file += df;
      rank += dr;
    }
  }
  return false;
}

/** Pinned pieces do not create ordinary opportunities, except when moving
 * them reveals a new attack or creates a double check. Chess.js legal moves
 * already enforces the king-safety part of the pin. */
export function allowsPinnedPieceOpportunity(chess, move) {
  if (!move || !isPinnedToKing(chess, move.from)) return true;
  const movingColor = chess.get(move.from)?.color;
  const opponentColor = movingColor === 'w' ? 'b' : 'w';
  const before = cloneFromFen(chess.fen());
  const after = cloneFromFen(chess.fen());
  if (!before || !after) return false;
  let played;
  try {
    played = after.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
  } catch {
    return false;
  }
  if (!played) return false;
  const enemyKing = kingSquare(after, opponentColor);
  if (enemyKing && after.isCheck() && after.attackers(enemyKing, movingColor).length > 1) return true;

  const enemyTargets = [];
  after.board().forEach((row, rank) => row.forEach((piece, file) => {
    if (piece && piece.color === opponentColor) enemyTargets.push(`${'abcdefgh'[file]}${8 - rank}`);
  }));
  return enemyTargets.some((target) => {
    const priorAttackers = new Set(before.attackers(target, movingColor));
    return after.attackers(target, movingColor).some((attackerSquare) => (
      attackerSquare !== move.to
      && attackerSquare !== move.from
      && !priorAttackers.has(attackerSquare)
    ));
  });
}

export function topicMeta(topic) {
  return {
    topicId: topic?.id || null,
    label: topic?.label || topic?.id || 'Topic',
    opportunityName: topic?.opportunityName || topic?.label || topic?.id || 'Opportunity',
    scoringIdentity: topic?.scoringIdentity || topic?.id || null,
    submissionLimitPerPosition: topic?.submissionLimitPerPosition ?? null,
  };
}

export function makeOpportunityId(topicId, verboseMove) {
  const moveKey = canonicalMoveKey(verboseMove);
  const san = verboseMove?.san ? String(verboseMove.san) : moveKey;
  return `${String(topicId || 'unknown')}::${moveKey || san}::${san}`;
}
