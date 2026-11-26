import { Chess } from "chess.js";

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
        san: nextEntry.san || move.san,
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

export function normalizeCanonicalHistory(raw) {
  const list = Array.isArray(raw) ? raw : Object.values(raw || {});
  if (!list.length) return [];
  const hasInitialSnapshot = list.length > 1 && list[0]?.san == null;
  return hasInitialSnapshot ? rebuildMoveEntries(list) : normalizeMoveEntries(list);
}

export function appendMove(entries, entry, currentIndex = entries.length - 1) {
  const base = entries.slice(0, Math.max(-1, currentIndex) + 1);
  return base.concat(normalizeEntry({ ...entry, ply: base.length + 1 }, base.length)).filter(Boolean);
}
