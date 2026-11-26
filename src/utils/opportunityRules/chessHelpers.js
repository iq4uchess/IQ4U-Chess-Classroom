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
