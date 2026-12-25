import { DEFAULT_MATCH_CONFIG, MATCH_LAB_STORAGE_KEY, MATCH_LAB_STORAGE_VERSION, sanitizeMatchConfig } from "./config.js";

export const ACTIVE_MATCH_STORAGE_KEY = "iq4u.match-lab.active.v1";

function getStorage(storage) {
  if (storage) return storage;
  try { return typeof window !== "undefined" ? window.localStorage : null; }
  catch { return null; }
}

export function loadActiveMatchSnapshot(storage) {
  const target = getStorage(storage);
  if (!target) return null;
  try {
    const value = JSON.parse(target.getItem(ACTIVE_MATCH_STORAGE_KEY) || "null");
    if (!value || value.version !== 1 || !["manual", "local", "lichess"].includes(value.kind)) return null;
    const moves = Array.isArray(value.moves) ? value.moves.filter((move) => typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move)).slice(0, 1000) : [];
    if (value.kind === "lichess" && !/^[\w-]{4,32}$/.test(String(value.gameId || ""))) return null;
    return {
      version: 1,
      kind: value.kind,
      moves,
      config: sanitizeMatchConfig(value.config || DEFAULT_MATCH_CONFIG),
      gameId: value.kind === "lichess" ? value.gameId : "",
      gameUrl: typeof value.gameUrl === "string" && /^https:\/\/lichess\.org\/[\w-]+$/.test(value.gameUrl) ? value.gameUrl : "",
      updatedAt: Number(value.updatedAt) || Date.now(),
    };
  } catch { return null; }
}

export function saveActiveMatchSnapshot(snapshot, storage) {
  const target = getStorage(storage);
  if (!target) return;
  const safe = {
    version: 1,
    kind: ["manual", "local", "lichess"].includes(snapshot?.kind) ? snapshot.kind : "manual",
    moves: Array.isArray(snapshot?.moves) ? snapshot.moves.filter((move) => typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move)).slice(0, 1000) : [],
    config: sanitizeMatchConfig(snapshot?.config || DEFAULT_MATCH_CONFIG),
    gameId: /^[\w-]{4,32}$/.test(String(snapshot?.gameId || "")) ? snapshot.gameId : "",
    gameUrl: typeof snapshot?.gameUrl === "string" && /^https:\/\/lichess\.org\/[\w-]+$/.test(snapshot.gameUrl) ? snapshot.gameUrl : "",
    updatedAt: Date.now(),
  };
  if (safe.kind === "lichess" && !safe.gameId) return;
  try { target.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(safe)); }
  catch { return null; }
  return safe;
}

export function clearActiveMatchSnapshot(storage) {
  const target = getStorage(storage);
  try { target?.removeItem(ACTIVE_MATCH_STORAGE_KEY); } catch {}
}

export function createEmptyMatchLabState() {
  return { version: MATCH_LAB_STORAGE_VERSION, config: sanitizeMatchConfig(DEFAULT_MATCH_CONFIG), matches: [] };
}

export function sanitizeMatchRecord(record) {
  if (!record || typeof record !== "object" || typeof record.id !== "string") return null;
  const allowed = {
    id: record.id.slice(0, 80),
    createdAt: Number.isFinite(Number(record.createdAt)) ? Number(record.createdAt) : Date.now(),
    status: ["complete", "draw", "aborted", "error"].includes(record.status) ? record.status : "complete",
    result: typeof record.result === "string" ? record.result.slice(0, 80) : "",
    whiteEngine: String(record.whiteEngine || "").slice(0, 32),
    blackEngine: String(record.blackEngine || "").slice(0, 32),
    moves: Array.isArray(record.moves) ? record.moves.filter((move) => typeof move === "string").slice(0, 1000) : [],
    pgn: typeof record.pgn === "string" ? record.pgn.slice(0, 200000) : "",
    gameUrl: typeof record.gameUrl === "string" && /^https:\/\/lichess\.org\/[\w-]+$/.test(record.gameUrl) ? record.gameUrl : "",
    settings: sanitizeMatchConfig(record.settings || DEFAULT_MATCH_CONFIG),
  };
  return allowed;
}

export function loadMatchLabState(storage) {
  const target = getStorage(storage);
  if (!target) return createEmptyMatchLabState();
  try {
    const raw = target.getItem(MATCH_LAB_STORAGE_KEY);
    if (!raw) return createEmptyMatchLabState();
    const parsed = JSON.parse(raw);
    if (parsed?.version !== MATCH_LAB_STORAGE_VERSION) return createEmptyMatchLabState();
    return {
      version: MATCH_LAB_STORAGE_VERSION,
      config: sanitizeMatchConfig(parsed.config || DEFAULT_MATCH_CONFIG),
      matches: (Array.isArray(parsed.matches) ? parsed.matches : []).map(sanitizeMatchRecord).filter(Boolean).slice(0, 100),
    };
  } catch {
    return createEmptyMatchLabState();
  }
}

export function saveMatchLabState(state, storage) {
  const target = getStorage(storage);
  if (!target) throw new Error("Browser storage is unavailable");
  const safe = {
    version: MATCH_LAB_STORAGE_VERSION,
    config: sanitizeMatchConfig(state?.config || DEFAULT_MATCH_CONFIG),
    matches: (Array.isArray(state?.matches) ? state.matches : []).map(sanitizeMatchRecord).filter(Boolean).slice(0, 100),
  };
  target.setItem(MATCH_LAB_STORAGE_KEY, JSON.stringify(safe));
  return safe;
}

export function createMatchRecord({ id, createdAt = Date.now(), status, result, config, chess, gameUrl = "" }) {
  const safeConfig = sanitizeMatchConfig(config);
  const pgn = chess?.pgn?.({ maxWidth: 80, newline: "\n" }) || "";
  return sanitizeMatchRecord({
    id,
    createdAt,
    status,
    result,
    whiteEngine: safeConfig.whiteEngine,
    blackEngine: safeConfig.blackEngine,
    moves: chess?.history?.({ verbose: true })?.map((move) => move.lan) || [],
    pgn,
    gameUrl,
    settings: safeConfig,
  });
}
