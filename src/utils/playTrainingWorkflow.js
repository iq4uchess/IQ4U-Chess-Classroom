import { Chess } from 'chess.js';

/**
 * Phase 6 additive Opportunity Training workflow helpers.
 * Engine-free, board-safe (cloned chess.js only), no React/Firebase.
 */

export function createSubmissionId(prefix = 'sub') {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {}
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function buildTrainingTurnContext({ originalFen, studentColor, level, topicIds = [], game, ply, createdAt = Date.now() } = {}) {
  const safeFen = typeof originalFen === 'string' && originalFen.trim() ? originalFen.trim() : null;
  return {
    originalFen: safeFen,
    studentColor: studentColor || null,
    level: level ?? null,
    topicIds: Array.isArray(topicIds) ? topicIds.slice() : [],
    game: game || null,
    ply: Number.isFinite(Number(ply)) ? Number(ply) : null,
    createdAt,
  };
}

export function describeIllegalSubmissionMove({ originalFen, from, to, promotion = null } = {}) {
  if (!originalFen || !from || !to) {
    return { chessLegal: false, reason: 'missing-move', from: from || null, to: to || null, promotion: promotion || null };
  }
  const chess = new Chess();
  try {
    chess.load(originalFen);
  } catch {
    return { chessLegal: false, reason: 'invalid-fen', from, to, promotion: promotion || null };
  }
  const piece = chess.get(from) || null;
  try {
    chess.move({ from, to, promotion: promotion || undefined });
    // Should not happen when called for a rejected move, but keep deterministic.
    return { chessLegal: true, reason: null, from, to, promotion: promotion || null, piece };
  } catch (err) {
    return {
      chessLegal: false,
      reason: 'illegal-move',
      message: 'This move is not legal in the current position.',
      from,
      to,
      promotion: promotion || null,
      piece,
      error: err?.message || String(err),
    };
  }
}

export function validateTrainingMove({ fen, from, to, promotion = null } = {}) {
  if (!fen || !from || !to) return { ok: false, chessLegal: false, reason: 'missing-move', from: from || null, to: to || null, promotion: promotion || null };
  try {
    const chess = new Chess(fen);
    const piece = chess.get(from) || null;
    const move = chess.move({ from, to, promotion: promotion || undefined });
    return { ok: true, chessLegal: true, reason: null, from, to, promotion: promotion || null, piece, san: move?.san || null, uci: `${from}${to}${promotion || ''}` };
  } catch (error) {
    return { ok: false, chessLegal: false, reason: 'illegal-move', from, to, promotion: promotion || null, error: error?.message || String(error) };
  }
}

export function captureSearchSubmission({
  originalFen,
  topicId,
  from,
  to,
  promotion = null,
  submissionId = createSubmissionId(),
  order = null,
  createdAt = Date.now(),
} = {}) {
  let effectivePromotion = null;
  if (originalFen && from && to) {
    try {
      const chess = new Chess(originalFen);
      const piece = chess.get(from);
      const targetRank = String(to).charAt(1);
      if (piece?.type === 'p' && (targetRank === '1' || targetRank === '8')) {
        effectivePromotion = promotion || 'q';
      }
    } catch {}
  }
  const legality = validateTrainingMove({ fen: originalFen, from, to, promotion: effectivePromotion });
  let san = null;
  let attemptedSan = null;
  if (legality.chessLegal) {
    // Recompute SAN from clone without mutating caller state.
    try {
      const chess = new Chess(originalFen);
      const played = chess.move({ from, to, promotion: effectivePromotion || undefined });
      san = played?.san || null;
    } catch {}
  } else if (from && to) {
    attemptedSan = `${String(from)}-${String(to)}${effectivePromotion ? `=${String(effectivePromotion).toUpperCase()}` : ''}`;
  }
  return {
    submissionId,
    topicId: topicId || null,
    from: from || null,
    to: to || null,
    piece: legality.piece || null,
    san,
    attemptedSan,
    promotion: effectivePromotion,
    chessLegal: !!legality.chessLegal,
    illegalReason: legality.chessLegal ? null : legality.reason || 'illegal-move',
    originalFen: originalFen || null,
    order,
    createdAt,
  };
}

export function toValidatedMoveUci(move = {}) {
  const from = String(move.from || '').trim();
  const to = String(move.to || '').trim();
  const promotion = move.promotion ? String(move.promotion).trim().toLowerCase() : '';
  if (!from || !to) return null;
  return `${from}${to}${promotion}`;
}

export function normalizeChessMoveResult(result) {
  if (!result) return null;
  if (typeof result === 'string') {
    const uci = result.trim().toLowerCase();
    if (uci.length < 4) return null;
    return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || null, uci };
  }
  const from = result.from || result.orig || null;
  const to = result.to || result.dest || null;
  const promotion = result.promotion || null;
  const uci = toValidatedMoveUci({ from, to, promotion });
  if (!uci) return null;
  return { from, to, promotion, san: result.san || null, uci };
}

export function getTrainingStudentColor({ currentRoom, myUid, roomGameConfig, aiMode, aiHumanColor } = {}) {
  if (currentRoom && roomGameConfig) {
    if (roomGameConfig.whiteUid === myUid) return 'white';
    if (roomGameConfig.blackUid === myUid) return 'black';
    return null; // spectator/unknown
  }
  if (aiMode === 'vs') return aiHumanColor === 'black' ? 'black' : 'white';
  return 'white';
}

export function isTrainingStudentTurn({ fen, studentColor } = {}) {
  if (!fen || !studentColor) return false;
  try {
    const turn = new Chess(fen).turn();
    return (turn === 'w' ? 'white' : 'black') === studentColor;
  } catch {
    return false;
  }
}
