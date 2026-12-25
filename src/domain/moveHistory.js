import { Chess } from "chess.js";
import { adminL1Cache } from "../utils/adminL1Cache.js";

const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function normalizeFen(fen) {
  return !fen || fen === "startpos" ? DEFAULT_FEN : fen;
}

function positionKey(fen) {
  return normalizeFen(fen).split(" ").slice(0, 4).join(" ");
}

function normalizeEntry(entry, index) {
  if (!entry || typeof entry !== "object") return null;
  const fen = entry.fen || entry.after || null;
  const san = entry.san || null;
  if (!fen && !san) return null;
  return {
    moveId: entry.moveId || entry.id || `ply-${Number(entry.ply ?? index + 1)}`,
    ply: Number.isFinite(Number(entry.ply)) ? Number(entry.ply) : index + 1,
    san,
    before: entry.before || null,
    promotion: entry.promotion || null,
    fen,
    from: entry.from || null,
    to: entry.to || null,
    lastMove: Array.isArray(entry.lastMove) ? entry.lastMove : null,
    timestamp: entry.timestamp || entry.ts || null
  };
}

function timestampValue(value) {
  if (typeof value === "number") return value;
  if (value && typeof value.seconds === "number") return value.seconds * 1000;
  if (value && typeof value.toMillis === "function") {
    try { return value.toMillis(); } catch {}
  }
  return 0;
}

function deriveMove(previousFen, nextEntry) {
  const nextFen = nextEntry?.fen;
  if (!previousFen || !nextFen) return null;
  try {
    const chess = new Chess();
    chess.load(normalizeFen(previousFen));
    const candidates = Array.isArray(nextEntry.lastMove) && nextEntry.lastMove.length >= 2
      ? [{ from: nextEntry.lastMove[0], to: nextEntry.lastMove[1], promotion: nextEntry.lastMove[2] || "q" }]
      : chess.moves({ verbose: true });
    for (const candidate of candidates) {
      const clone = new Chess();
      clone.load(normalizeFen(previousFen));
      const move = clone.move(candidate);
      if (!move || positionKey(clone.fen()) !== positionKey(nextFen)) continue;
      return normalizeEntry({
        ...nextEntry,
        before: previousFen,
        san: nextEntry.san || move.san,
        promotion: nextEntry.promotion || move.promotion || null,
        from: nextEntry.from || move.from,
        to: nextEntry.to || move.to,
        fen: nextFen
      }, nextEntry.ply || 1);
    }
  } catch {}
  return null;
}

/** Convert the room snapshot format (initial position + later positions) to moves. */
export function rebuildMoveEntries(entries) {
  const list = Array.isArray(entries)
    ? entries
    : Object.values(entries || {}).sort((a, b) => timestampValue(a?.ts || a?.timestamp) - timestampValue(b?.ts || b?.timestamp));
  const normalized = list
    .map((entry, index) => normalizeEntry(entry, index))
    .filter(Boolean);
  if (normalized.length < 2) return [];

  const moves = [];
  let previousFen = normalized[0].fen;
  for (let index = 1; index < normalized.length; index += 1) {
    const move = deriveMove(previousFen, normalized[index]);
    if (move) {
      move.ply = moves.length + 1;
      move.moveId = move.moveId || `ply-${move.ply}`;
      moves.push(move);
    }
    previousFen = normalized[index].fen || previousFen;
  }
  return moves;
}

/** Convert already-materialized direct-game entries without creating new chess data. */
export function normalizeMoveEntries(entries) {
  const list = Array.isArray(entries) ? entries : Object.values(entries || {});
  return list.map(normalizeEntry).filter((entry) => entry?.san && entry?.fen).map((entry, index) => ({
    ...entry,
    ply: index + 1,
    moveId: entry.moveId || `ply-${index + 1}`
  }));
}

/**
 * Simple stable string hash for cache keying of history normalization results.
 * Not cryptographic; used only to create deterministic cache keys from input data.
 */
function hashInput(raw) {
  let h = 0x811c9dc5;
  const str = JSON.stringify(raw);
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) | 0;
  }
  return (h >>> 0).toString(36);
}

/** Reconstruct full move entries from compact UCI/SAN token strings or arrays. */
export function reconstructCompactMoves(moves, startingFen = DEFAULT_FEN) {
  const tokens = typeof moves === "string"
    ? (moves.trim() ? moves.trim().split(/\s+/).filter(Boolean) : [])
    : Array.isArray(moves) ? moves.filter(Boolean) : [];
  if (!tokens.length) return [];
  const chess = new Chess();
  try {
    chess.load(normalizeFen(startingFen));
  } catch {
    chess.load(DEFAULT_FEN);
  }
  const entries = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const before = chess.fen();
    let played = null;
    try {
      if (typeof token === "string" && /^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(token.trim())) {
        const clean = token.trim();
        played = chess.move({
          from: clean.slice(0, 2),
          to: clean.slice(2, 4),
          ...(clean[4] ? { promotion: clean[4].toLowerCase() } : {})
        });
      } else {
        played = chess.move(token);
      }
    } catch {
      played = null;
    }
    if (!played) break;
    entries.push({
      moveId: `ply-${index + 1}`,
      ply: index + 1,
      san: played.san,
      before,
      promotion: played.promotion || null,
      fen: chess.fen(),
      from: played.from,
      to: played.to,
      lastMove: [played.from, played.to],
      timestamp: null
    });
  }
  return entries;
}

/**
 * Convert raw room/direct-game history to canonical move entries.
 * Supports legacy full move objects, compact UCI token strings/arrays, and { moves, startingFen }.
 */
export function normalizeCanonicalHistory(raw, startingFen = DEFAULT_FEN) {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.moves !== undefined) {
    return normalizeCanonicalHistory(raw.moves, raw.startingFen ?? startingFen);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    const cacheKey = `history:${hashInput({ moves: trimmed, startingFen: normalizeFen(startingFen) })}`;
    const cached = adminL1Cache.get("__system", "history", cacheKey);
    if (cached !== null) return cached;
    const result = reconstructCompactMoves(trimmed, startingFen);
    adminL1Cache.set("__system", "history", cacheKey, result);
    return result;
  }
  const list = Array.isArray(raw) ? raw : Object.values(raw || {});
  if (!list.length) return [];
  if (typeof list[0] === "string") {
    const cacheKey = `history:${hashInput({ moves: list, startingFen: normalizeFen(startingFen) })}`;
    const cached = adminL1Cache.get("__system", "history", cacheKey);
    if (cached !== null) return cached;
    const result = reconstructCompactMoves(list, startingFen);
    adminL1Cache.set("__system", "history", cacheKey, result);
    return result;
  }
  const inputHash = hashInput(raw);
  const cacheKey = `history:${inputHash}`;

  const cached = adminL1Cache.get("__system", "history", cacheKey);
  if (cached !== null) return cached;

  const hasInitialSnapshot = list.length > 1 && list[0]?.san == null;
  const result = hasInitialSnapshot ? rebuildMoveEntries(list) : normalizeMoveEntries(list);
  adminL1Cache.set("__system", "history", cacheKey, result);
  return result;
}

export function appendMove(entries, entry, currentIndex = entries.length - 1) {
  const base = entries.slice(0, Math.max(-1, currentIndex) + 1);
  return base.concat(normalizeEntry({ ...entry, ply: base.length + 1 }, base.length)).filter(Boolean);
}
