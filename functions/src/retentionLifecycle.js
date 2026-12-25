import { createHash } from "node:crypto";
import { Chess } from "chess.js";
import { RETENTION_MS, sha256 } from "./shared.js";

export const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const LEFT_RETENTION_MIN_PLIES = 30; // 15 completed full moves = 30 legal plies
export const FINAL_SCORE_GRACE_MS = 60 * 1000;
export const CLOCK_SKEW_FUTURE_MS = 5 * 60 * 1000;
export const CLOCK_SKEW_PAST_MS = 24 * 60 * 60 * 1000;

export function validTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function normalizeFen(fen) {
  if (!fen || fen === "startpos") return DEFAULT_FEN;
  return String(fen).trim();
}

function positionKey(fen) {
  return normalizeFen(fen).split(/\s+/).slice(0, 4).join(" ");
}

/** Recursively removes undefined, null, and empty object/array branches before hashing or writing to RTDB. */
export function pruneEmptyRtdbObjects(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const mapped = value
      .map((item) => (item === undefined || item === null ? null : pruneEmptyRtdbObjects(item)))
      .filter((item) => item !== undefined && item !== null);
    return mapped.length ? mapped : undefined;
  }
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined || child === null) continue;
    const normalized = pruneEmptyRtdbObjects(child);
    if (normalized === undefined) continue;
    if (typeof normalized === "object" && !Array.isArray(normalized) && Object.keys(normalized).length === 0) continue;
    next[key] = normalized;
  }
  return Object.keys(next).length ? next : undefined;
}

function canonicalScoresByPly(scoresByPly) {
  if (!scoresByPly || typeof scoresByPly !== "object") return null;
  const entries = Array.isArray(scoresByPly)
    ? Object.entries(scoresByPly)
    : Object.entries(scoresByPly);
  if (entries.some(([key]) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= 500)) return null;
  const canonical = {};
  for (const [key, score] of entries) {
    if (score !== null && score !== undefined) canonical[String(Number(key))] = score;
  }
  return canonical;
}

export function normalizeScoresByPly(scoresByPly) {
  return canonicalScoresByPly(scoresByPly);
}

function recordWithRtdbScoreShape(record) {
  if (!record || typeof record !== "object" || !Object.hasOwn(record, "scoresByPly")) return record;
  const scores = canonicalScoresByPly(record.scoresByPly);
  if (!scores) return record;
  const keys = Object.keys(scores);
  if (!keys.length) return { ...record, scoresByPly: {} };
  const storedScores = new Array(Math.max(...keys.map(Number)) + 1);
  for (const key of keys) storedScores[Number(key)] = scores[key];
  return { ...record, scoresByPly: storedScores };
}

export function retentionRecordByteLength(record) {
  return Buffer.byteLength(JSON.stringify(recordWithRtdbScoreShape(record)), "utf8");
}

export function computeRecordHash(record, excludedKeys = ["retentionBytes", "retentionHash", "retentionGeneration"]) {
  if (!record || typeof record !== "object") return "";
  const clone = {};
  for (const key of Object.keys(record).sort()) {
    if (excludedKeys.includes(key)) continue;
    if (key === "meta" && record.meta && typeof record.meta === "object") {
      const metaClone = {};
      for (const metaKey of Object.keys(record.meta).sort()) {
        if (excludedKeys.includes(metaKey)) continue;
        metaClone[metaKey] = record.meta[metaKey];
      }
      clone.meta = metaClone;
      continue;
    }
    clone[key] = key === "scoresByPly"
      ? canonicalScoresByPly(record[key]) || record[key]
      : record[key];
  }
  return sha256(pruneEmptyRtdbObjects(clone) || {});
}

export function stampByteLength(record, writeTarget) {
  writeTarget.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = retentionRecordByteLength(record);
    if (writeTarget.retentionBytes === size) return size;
    writeTarget.retentionBytes = size;
  }
  return retentionRecordByteLength(record);
}

/**
 * Clamps client-supplied activity/completion timestamps against trusted server time
 * without truncating valid historical timestamps up to 24h in the past.
 */
export function authoritativeTimestamp(clientMs, serverNowMs = Date.now(), minimumFloorMs = 0) {
  const serverNow = validTimestamp(serverNowMs) || Date.now();
  const candidate = validTimestamp(clientMs);
  const floor = validTimestamp(minimumFloorMs);
  if (!candidate) return Math.max(serverNow, floor);
  if (candidate > serverNow + CLOCK_SKEW_FUTURE_MS) return Math.max(serverNow, floor);
  if (candidate < serverNow - CLOCK_SKEW_PAST_MS) return Math.max(serverNow, floor);
  return floor && candidate < floor ? serverNow : candidate;
}

/**
 * Single authoritative completion/retirement timestamp resolution for savedPlayGames.
 * Bounded completedAt within 24h of server lifecycleAt (and never far in the future)
 * may advance completion without opening a client clock-skew loophole.
 */
export function authoritativeSavedCompletionAt(record, now = null) {
  const lifecycleAt = validTimestamp(record?.retentionLifecycleAt);
  const completedAt = validTimestamp(record?.completedAt);
  const leftAt = validTimestamp(record?.leftAt);
  const migrationAt = record?.retentionMigrationVersion === 1 ? validTimestamp(record?.retentionMigrationAt) : 0;
  const parsedNow = validTimestamp(now);
  const ceiling = parsedNow ? parsedNow + CLOCK_SKEW_FUTURE_MS : Number.POSITIVE_INFINITY;
  const validCompleted = completedAt && completedAt <= ceiling ? completedAt : 0;
  if (lifecycleAt && validCompleted) {
    if (validCompleted - lifecycleAt > CLOCK_SKEW_PAST_MS) return lifecycleAt;
    return Math.max(lifecycleAt, validCompleted);
  }
  if (validCompleted && migrationAt) return Math.max(validCompleted, migrationAt);
  if (validCompleted) return validCompleted;
  return lifecycleAt || leftAt || migrationAt || 0;
}

/**
 * Replays moves on a chess.js board starting from `startingFen` and parses either:
 * - compact UCI move string ("e2e4 e7e5") or array of UCI/SAN tokens
 * - verbose `moveHistory` array or object map
 */
export function extractMoveTokens(record) {
  if (!record || typeof record !== "object") return [];
  if (typeof record.moves === "string") {
    return record.moves.trim() ? record.moves.trim().split(/\s+/).filter(Boolean) : [];
  }
  if (Array.isArray(record.moves)) {
    return record.moves.filter(Boolean);
  }
  if (record.moveHistory != null) {
    const list = Array.isArray(record.moveHistory)
      ? record.moveHistory
      : typeof record.moveHistory === "object"
        ? Object.keys(record.moveHistory)
            .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))
            .map((key) => record.moveHistory[key])
        : [];
    return list.filter(Boolean);
  }
  return [];
}

function playSingleToken(chess, token) {
  if (typeof token === "string") {
    const trimmed = token.trim();
    if (/^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(trimmed)) {
      return chess.move({
        from: trimmed.slice(0, 2),
        to: trimmed.slice(2, 4),
        ...(trimmed[4] ? { promotion: trimmed[4].toLowerCase() } : {})
      });
    }
    return chess.move(trimmed);
  }
  if (token && typeof token === "object") {
    if (typeof token.from === "string" && typeof token.to === "string") {
      return chess.move({
        from: token.from,
        to: token.to,
        ...(token.promotion ? { promotion: String(token.promotion).toLowerCase() } : {})
      });
    }
    if (typeof token.uci === "string" && /^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(token.uci)) {
      return chess.move({
        from: token.uci.slice(0, 2),
        to: token.uci.slice(2, 4),
        ...(token.uci[4] ? { promotion: token.uci[4].toLowerCase() } : {})
      });
    }
    if (typeof token.san === "string") {
      return chess.move(token.san);
    }
  }
  return null;
}

/**
 * Verifies recorded legal half-moves (plies) against startingFen and final fen.
 * Corrupted/incomplete/invalid histories return `{ status: "unverified" }` and are
 * never misclassified as 0-move games.
 */
export function countRecordedLegalPlies(record) {
  if (!record || typeof record !== "object") {
    return { status: "unverified", reason: "missing-record" };
  }
  const hasStartingFen = record.startingFen !== undefined && record.startingFen !== null && record.startingFen !== "";
  const initialFen = normalizeFen(hasStartingFen ? record.startingFen : DEFAULT_FEN);
  const rawFinalFen = typeof record.fen === "string" ? normalizeFen(record.fen) : "";
  if (!rawFinalFen) {
    return { status: "unverified", reason: "missing-final-fen" };
  }

  let startBoard;
  let finalBoard;
  try {
    startBoard = new Chess(initialFen);
  } catch {
    return { status: "unverified", reason: "invalid-starting-fen" };
  }
  try {
    finalBoard = new Chess(rawFinalFen);
  } catch {
    return { status: "unverified", reason: "invalid-final-fen" };
  }

  const tokens = extractMoveTokens(record);
  const hasExplicitMoveField = record.moves !== undefined || record.moveHistory !== undefined;
  if (tokens.length === 0) {
    if (positionKey(startBoard.fen()) === positionKey(finalBoard.fen()) && startBoard.turn() === finalBoard.turn()) {
      return {
        status: "verified",
        legalPlies: 0,
        ucis: [],
        sans: [],
        startingFen: startBoard.fen(),
        finalFen: finalBoard.fen(),
        isGameOver: startBoard.isGameOver(),
        inferredResult: startBoard.isCheckmate() ? (startBoard.turn() === "w" ? "0-1" : "1-0") : startBoard.isDraw() ? "1/2-1/2" : "*"
      };
    }
    return {
      status: "unverified",
      reason: hasExplicitMoveField ? "empty-history-fen-mismatch" : "missing-move-history"
    };
  }

  if (tokens.length > 500) {
    return { status: "unverified", reason: "history-exceeds-bound" };
  }

  const ucis = [];
  const sans = [];
  for (let index = 0; index < tokens.length; index += 1) {
    let played = null;
    try {
      played = playSingleToken(startBoard, tokens[index]);
    } catch {
      played = null;
    }
    if (!played) {
      return { status: "unverified", reason: `illegal-move-at-ply-${index}` };
    }
    ucis.push(`${played.from}${played.to}${played.promotion || ""}`);
    sans.push(played.san);
  }

  if (positionKey(startBoard.fen()) !== positionKey(finalBoard.fen())) {
    return { status: "unverified", reason: "replayed-fen-mismatch" };
  }

  return {
    status: "verified",
    legalPlies: ucis.length,
    ucis,
    sans,
    startingFen: normalizeFen(hasStartingFen ? record.startingFen : DEFAULT_FEN),
    finalFen: startBoard.fen(),
    isGameOver: startBoard.isGameOver(),
    inferredResult: startBoard.isCheckmate()
      ? (startBoard.turn() === "w" ? "0-1" : "1-0")
      : startBoard.isDraw()
        ? "1/2-1/2"
        : "*"
  };
}

/** Counts verified legal plies from a multiplayer `rooms/{roomId}` snapshot. */
export function countRoomLegalPlies(room) {
  if (!room || typeof room !== "object") {
    return { status: "unverified", reason: "missing-room" };
  }
  const boardFen = typeof room.board?.fen === "string" ? normalizeFen(room.board.fen) : "";
  if (!boardFen) {
    return { status: "unverified", reason: "missing-room-fen" };
  }
  const entries = Object.values(room.history || {})
    .filter((entry) => entry && !entry.undone)
    .sort((a, b) => (Number(a.revision || 0) - Number(b.revision || 0)) || (Number(a.ts || 0) - Number(b.ts || 0)));

  const seedEntry = entries.find((entry) => !entry.uci && !entry.san && !(Array.isArray(entry.lastMove) && entry.lastMove.length >= 2));
  const startingFen = normalizeFen(seedEntry?.fen || room.meta?.initialFen || room.meta?.startingFen || DEFAULT_FEN);
  const moveEntries = entries.filter((entry) => entry !== seedEntry && (entry.uci || entry.san || (Array.isArray(entry.lastMove) && entry.lastMove.length >= 2)));

  let board;
  try {
    board = new Chess(startingFen);
  } catch {
    return { status: "unverified", reason: "invalid-room-starting-fen" };
  }

  const ucis = [];
  for (let index = 0; index < moveEntries.length; index += 1) {
    const entry = moveEntries[index];
    const token = entry.uci
      || (Array.isArray(entry.lastMove) && entry.lastMove.length >= 2 ? `${entry.lastMove[0]}${entry.lastMove[1]}` : null)
      || entry.san;
    let played = null;
    try {
      played = playSingleToken(board, token);
    } catch {
      played = null;
    }
    if (!played) {
      return { status: "unverified", reason: `illegal-room-move-at-ply-${index}` };
    }
    ucis.push(`${played.from}${played.to}${played.promotion || ""}`);
  }

  try {
    const expected = new Chess(boardFen);
    if (positionKey(board.fen()) !== positionKey(expected.fen())) {
      return { status: "unverified", reason: "room-fen-mismatch" };
    }
  } catch {
    return { status: "unverified", reason: "invalid-room-final-fen" };
  }

  return {
    status: "verified",
    legalPlies: ucis.length,
    ucis,
    startingFen: boardFen === DEFAULT_FEN && ucis.length === 0 ? DEFAULT_FEN : startingFen,
    finalFen: board.fen(),
    isGameOver: board.isGameOver()
  };
}

/**
 * Strips unnecessary verbose evaluation/turn metadata from scoresByPly while
 * preserving per-ply percentage, quality tag, studentColor, and score timestamp
 * needed for Teacher review, PGN annotations, and local cache reconstruction.
 */
export function compactScoresByPly(scoresByPly, maxPly = 500) {
  if (!scoresByPly || typeof scoresByPly !== "object") return undefined;
  const entries = Array.isArray(scoresByPly)
    ? scoresByPly.map((val, idx) => [String(idx), val]).filter(([, val]) => val != null)
    : Object.entries(scoresByPly);
  const compact = {};
  for (const [rawKey, rawVal] of entries) {
    const ply = Number(rawKey);
    if (!Number.isInteger(ply) || ply < 0 || ply >= maxPly) continue;
    if (!rawVal || typeof rawVal !== "object") continue;
    const decision = rawVal.decision && typeof rawVal.decision === "object" ? rawVal.decision : rawVal;
    const winningAccuracyCpl = Number(decision.winningAccuracyCpl);
    if (!Number.isFinite(winningAccuracyCpl)) continue;
    const entry = { winningAccuracyCpl };
    const qualityTag = typeof decision.qualityTag === "string" ? decision.qualityTag.toLowerCase() : null;
    if (qualityTag === "mistake" || qualityTag === "blunder" || qualityTag === "good" || qualityTag === "inaccuracy") {
      entry.qualityTag = qualityTag;
    }
    const studentColor = rawVal.studentColor || decision.studentColor;
    if (studentColor === "white" || studentColor === "black") {
      entry.studentColor = studentColor;
    }
    if (Number.isSafeInteger(Number(rawVal.completedAt)) && Number(rawVal.completedAt) > 0) {
      entry.completedAt = Number(rawVal.completedAt);
    }
    compact[String(ply)] = entry;
  }
  return Object.keys(compact).length ? compact : undefined;
}

/**
 * Builds the canonical minimal v2 review record for a finished or >=30-ply LEFT game.
 * Removes redundant email, label, reconstructable FENs, lastMove, lastSan, lastUci,
 * drawings, source, page, and verbose move objects while preserving full replayability
 * and Teacher move-score review.
 */
export function compactSavedGameToReview({ uid, gameId, source, status, now = Date.now(), verifiedReplay = null } = {}) {
  if (!source || typeof source !== "object") return null;
  if (status !== "finished" && status !== "left") return null;
  const replay = verifiedReplay || countRecordedLegalPlies(source);
  if (replay.status !== "verified") return null;

  const isFinished = status === "finished";
  const serverNow = validTimestamp(now) || Date.now();
  const startedAt = validTimestamp(source.startedAt) || validTimestamp(source.createdAt) || serverNow;
  const lifecycleAt = isFinished
    ? authoritativeTimestamp(source.retentionLifecycleAt || source.completedAt || source.updatedAt, serverNow, startedAt)
    : authoritativeTimestamp(source.leftAt || source.retentionLifecycleAt || source.updatedAt, serverNow, startedAt);
  const expiresAt = lifecycleAt + RETENTION_MS;
  const scores = compactScoresByPly(source.scoresByPly, replay.legalPlies);
  const startingFen = replay.startingFen && replay.startingFen !== DEFAULT_FEN ? replay.startingFen : null;
  const movesString = replay.ucis.join(" ");
  const trainingColor = source.trainingColor === "white" || source.trainingColor === "black"
    ? source.trainingColor
    : undefined;
  const result = ["1-0", "0-1", "1/2-1/2", "*"].includes(source.result)
    ? source.result
    : (isFinished && replay.inferredResult ? replay.inferredResult : undefined);

  const raw = {
    gameId,
    ...(uid ? { uid } : {}),
    ...(startingFen ? { startingFen } : {}),
    fen: replay.finalFen,
    ...(movesString ? { moves: movesString } : {}),
    legalPlies: replay.legalPlies,
    ...(scores ? { scoresByPly: scores } : {}),
    ...(trainingColor ? { trainingColor } : {}),
    ...(result ? { result } : {}),
    ...(source.roomId ? { roomId: source.roomId } : {}),
    status,
    finished: isFinished,
    startedAt,
    updatedAt: lifecycleAt,
    ...(isFinished ? { completedAt: lifecycleAt } : { leftAt: lifecycleAt }),
    retentionLifecycleAt: lifecycleAt,
    expiresAt,
    retentionSchemaVersion: 2
  };
  const compact = pruneEmptyRtdbObjects(raw) || raw;
  compact.retentionHash = computeRecordHash(compact);
  stampByteLength(compact, compact);
  return compact;
}

/**
 * Resolves the disposition of a game transitioning to LEFT or finished:
 * - Unverified history -> `{ action: "preserve-unverified" }`
 * - LEFT with `< 30` verified legal plies -> `{ action: "delete-immediately" }`
 * - LEFT with `>= 30` legal plies or normally finished -> `{ action: "compact-retain", reviewRecord }`
 */
export function resolveSavedGameLifecycle({ uid, gameId, source, targetStatus, now = Date.now() }) {
  const replay = countRecordedLegalPlies(source);
  if (replay.status !== "verified") {
    return { action: "preserve-unverified", reason: replay.reason, legalPlies: null };
  }
  if (targetStatus === "left" && replay.legalPlies < LEFT_RETENTION_MIN_PLIES) {
    return { action: "delete-immediately", reason: "left-below-30-plies", legalPlies: replay.legalPlies };
  }
  if (targetStatus === "finished" && !replay.isGameOver && source?.finished !== true) {
    return { action: "preserve-unverified", reason: "not-terminal-position", legalPlies: replay.legalPlies };
  }
  const reviewRecord = compactSavedGameToReview({ uid, gameId, source, status: targetStatus, now, verifiedReplay: replay });
  if (!reviewRecord) {
    return { action: "preserve-unverified", reason: "compact-build-failed", legalPlies: replay.legalPlies };
  }
  return {
    action: "compact-retain",
    legalPlies: replay.legalPlies,
    reviewRecord
  };
}

/** Builds a compact 48-hour Tactics Trainer attempt review record (Option B). */
export function compactTacticsAttemptToReview({
  uid,
  attemptId,
  puzzleId,
  rating = null,
  startingFen,
  moves = [],
  result,
  incorrectAttempts = 0,
  solvedDelta = 0,
  incorrectDelta = 0,
  now = Date.now()
} = {}) {
  const serverNow = validTimestamp(now) || Date.now();
  const completedAt = serverNow;
  const expiresAt = completedAt + RETENTION_MS;
  const movesString = Array.isArray(moves)
    ? moves.map((m) => String(m || "").trim()).filter(Boolean).join(" ")
    : String(moves || "").trim();
  const digest = createHash("sha256").update(`${uid}\n${attemptId}\n${completedAt}`).digest("hex").slice(0, 24);
  const normalizedResult = ["solved", "failed", "resigned"].includes(result) ? result : "solved";
  const wrongCount = Math.max(0, Math.floor(Number(incorrectAttempts) || 0));
  const accuracy = normalizedResult === "solved" ? Math.round(100 / (1 + wrongCount)) : 0;
  const record = pruneEmptyRtdbObjects({
    attemptId,
    uid,
    puzzleId: String(puzzleId || "").slice(0, 128),
    ...(rating !== null && rating !== "" ? { rating: String(rating).slice(0, 32) } : {}),
    startingFen: normalizeFen(startingFen),
    ...(movesString ? { moves: movesString } : {}),
    result: normalizedResult,
    score: {
      solvedDelta: Number(solvedDelta) ? 1 : 0,
      incorrectDelta: Math.max(0, Math.floor(Number(incorrectDelta) || 0)),
      incorrectAttempts: wrongCount,
      accuracy
    },
    completedAt,
    retentionLifecycleAt: completedAt,
    expiresAt,
    retentionGeneration: `tr_${completedAt}_${digest}`,
    retentionSchemaVersion: 1
  });
  record.retentionHash = computeRecordHash(record);
  stampByteLength(record, record);
  return record;
}
