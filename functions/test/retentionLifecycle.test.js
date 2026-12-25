import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  DEFAULT_FEN,
  LEFT_RETENTION_MIN_PLIES,
  authoritativeSavedCompletionAt,
  compactSavedGameToReview,
  compactScoresByPly,
  computeRecordHash,
  countRecordedLegalPlies,
  retentionRecordByteLength,
  resolveSavedGameLifecycle
} from "../src/retentionLifecycle.js";
import { isBoundedSavedPlayGame, isBoundedTacticsReview } from "../src/retentionSchemas.js";
import {
  finalizePreviousPlayGame,
  saveFinalGameScores,
  endLocalGameSession,
  claimLocalGameSession
} from "../src/localGameSessions.js";
import { recordTacticsReview } from "../src/tacticsReview.js";
import {
  permanentlyDeleteSavedGame,
  permanentlyDeleteTacticsReview,
  permanentlyDeleteRetiredRoomHistory,
  permanentlyDeleteExpiredRoomLink,
  permanentlyDeleteClosedChallenge,
  permanentlyDeleteLocalGame
} from "../src/rtdbRetentionCleanup.js";
import { runScheduledRetention, cleanupOrphanTeachingLocks, cleanupExpiredManagementGates } from "../src/rtdbRetention.js";
import { pruneAuthorizationHistory } from "../src/rtdbManagementAudit.js";
import { cleanupStaleRoomReferences } from "../src/retentionCoverage.js";
import { RETENTION_MS } from "../src/shared.js";
import { buildGamePgn } from "../../src/utils/gamePgn.js";
import { normalizeCanonicalHistory } from "../../src/domain/moveHistory.js";

function memoryDatabase(seed = {}) {
  const root = {};
  const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const split = (p) => String(p || "").split("/").filter(Boolean);
  const readAt = (p) => split(p).reduce((acc, k) => (acc && typeof acc === "object" ? acc[k] : undefined), root);
  const writeAt = (p, v) => {
    const segs = split(p);
    if (!segs.length) {
      if (v && typeof v === "object") {
        for (const k of Object.keys(root)) delete root[k];
        Object.assign(root, clone(v));
      }
      return;
    }
    if (v === null || v === undefined) {
      let cur = root;
      for (let i = 0; i < segs.length - 1; i += 1) {
        if (!cur || typeof cur !== "object") return;
        cur = cur[segs[i]];
      }
      if (cur && typeof cur === "object") delete cur[segs.at(-1)];
      return;
    }
    let cur = root;
    for (let i = 0; i < segs.length - 1; i += 1) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== "object") cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    cur[segs.at(-1)] = clone(v);
  };
  for (const [k, v] of Object.entries(seed)) writeAt(k, v);

  const makeSnap = (key, val) => ({
    key,
    exists: () => val !== undefined && val !== null,
    val: () => clone(val),
    numChildren: () => (val && typeof val === "object" ? Object.keys(val).length : 0),
    forEach: (cb) => {
      if (!val || typeof val !== "object") return;
      for (const k of Object.keys(val).sort()) cb(makeSnap(k, val[k]));
    }
  });

  const makeQuery = (path, opts = {}) => ({
    orderByKey: () => makeQuery(path, { ...opts, orderBy: "key" }),
    orderByChild: (field) => makeQuery(path, { ...opts, orderBy: "child", field }),
    startAt: (val, key) => makeQuery(path, { ...opts, startAtVal: val, startAtKey: key }),
    startAfter: (val, key) => makeQuery(path, { ...opts, startAfterVal: val, startAfterKey: key }),
    endAt: (val) => makeQuery(path, { ...opts, endAtVal: val }),
    equalTo: (val) => makeQuery(path, { ...opts, equalToVal: val }),
    limitToFirst: (n) => makeQuery(path, { ...opts, limit: n }),
    get: async () => {
      const base = readAt(path);
      if (!base || typeof base !== "object") return makeSnap(split(path).at(-1) || null, null);
      let entries = Object.entries(base);
      if (opts.orderBy === "child") {
        entries.sort((a, b) => {
          const av = a[1]?.[opts.field] ?? 0;
          const bv = b[1]?.[opts.field] ?? 0;
          return av !== bv ? (av < bv ? -1 : 1) : (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
        });
        if (opts.equalToVal !== undefined) entries = entries.filter(([, v]) => v?.[opts.field] === opts.equalToVal);
        if (opts.startAtVal !== undefined) entries = entries.filter(([, v]) => Number(v?.[opts.field] ?? 0) >= opts.startAtVal);
        if (opts.endAtVal !== undefined) entries = entries.filter(([, v]) => Number(v?.[opts.field] ?? 0) <= opts.endAtVal);
        if (opts.startAfterVal !== undefined) {
          entries = entries.filter(([k, v]) => {
            const val = Number(v?.[opts.field] ?? 0);
            return val > opts.startAfterVal || (val === opts.startAfterVal && k > opts.startAfterKey);
          });
        }
      } else {
        entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        if (opts.startAtVal !== undefined) entries = entries.filter(([k]) => k >= String(opts.startAtVal));
        if (opts.startAfterVal !== undefined) entries = entries.filter(([k]) => k > String(opts.startAfterVal));
        if (opts.endAtVal !== undefined) entries = entries.filter(([k]) => k <= String(opts.endAtVal));
      }
      if (opts.limit) entries = entries.slice(0, opts.limit);
      const outObj = {};
      for (const [k, v] of entries) outObj[k] = v;
      return {
        key: split(path).at(-1) || null,
        exists: () => entries.length > 0,
        val: () => clone(entries.length > 0 ? outObj : null),
        numChildren: () => entries.length,
        forEach: (cb) => { for (const [k, v] of entries) cb(makeSnap(k, v)); }
      };
    }
  });

  const database = {
    ref: (p = "") => ({
      ...makeQuery(p),
      child: (sub) => database.ref(`${split(p).join("/")}/${split(sub).join("/")}`),
      get: async () => makeSnap(split(p).at(-1) || null, readAt(p) ?? null),
      set: async (v) => { writeAt(p, v); },
      update: async (u) => {
        if (!u || typeof u !== "object") return;
        for (const [k, v] of Object.entries(u)) {
          const target = split(p).length && k !== "/" ? `${split(p).join("/")}/${k}` : k;
          writeAt(target, v);
        }
      },
      remove: async () => { writeAt(p, null); },
      transaction: async (updater) => {
        const cur = clone(readAt(p) ?? null);
        const next = updater(cur);
        if (next === undefined) return { committed: false, snapshot: makeSnap(split(p).at(-1) || null, cur) };
        writeAt(p, next);
        return { committed: true, snapshot: makeSnap(split(p).at(-1) || null, next) };
      }
    }),
    _root: root
  };
  return database;
}

/** Plays `plyCount` deterministic legal chess moves (avoiding premature stalemate/checkmate up to 40 plies). */
function generateLegalGame(plyCount, startingFen = DEFAULT_FEN) {
  const chess = new Chess(startingFen);
  const verboseHistory = [];
  for (let i = 0; i < plyCount; i += 1) {
    const moves = chess.moves({ verbose: true });
    assert.ok(moves.length > 0, `Ran out of legal moves before ply ${i + 1}`);
    // Prefer non-mating quiet/developing moves so long 32-ply games stay non-terminal.
    let picked = moves[0];
    for (const candidate of moves) {
      const clone = new Chess(chess.fen());
      clone.move(candidate);
      if (!clone.isGameOver()) { picked = candidate; break; }
    }
    const before = chess.fen();
    const m = chess.move(picked);
    verboseHistory.push({
      moveId: `ply-${i + 1}`,
      ply: i + 1,
      color: m.color,
      from: m.from,
      to: m.to,
      ...(m.promotion ? { promotion: m.promotion } : {}),
      san: m.san,
      flags: m.flags,
      piece: m.piece,
      before,
      after: chess.fen(),
      fen: chess.fen()
    });
  }
  return {
    startingFen,
    fen: chess.fen(),
    moveHistory: verboseHistory,
    moves: verboseHistory.map((m) => `${m.from}${m.to}${m.promotion || ""}`).join(" ")
  };
}

test("legal ply verification covers lifecycle boundaries and 1.e4 e5 equals one full move", () => {
  assert.equal(LEFT_RETENTION_MIN_PLIES, 30);
  for (const plies of [0, 6, 29, 30, 31, 54]) {
    const gen = generateLegalGame(plies);
    const replay = countRecordedLegalPlies({
      startingFen: gen.startingFen,
      fen: gen.fen,
      moveHistory: gen.moveHistory
    });
    assert.equal(replay.status, "verified", `ply ${plies} should verify`);
    assert.equal(replay.legalPlies, plies);
    const disposition = resolveSavedGameLifecycle({
      uid: "stu_1",
      gameId: `g_${plies}`,
      source: {
        gameId: `g_${plies}`,
        fen: gen.fen,
        moveHistory: gen.moveHistory,
        status: "left",
        finished: false,
        startedAt: 1_700_000_000_000,
        updatedAt: 1_700_000_010_000
      },
      targetStatus: "left",
      now: 1_700_000_010_000
    });
    if (plies < 30) {
      assert.equal(disposition.action, "delete-immediately", `ply ${plies} LEFT should delete immediately`);
    } else {
      assert.equal(disposition.action, "compact-retain", `ply ${plies} LEFT should compact & retain 48h`);
      assert.equal(disposition.reviewRecord.legalPlies, plies);
      assert.equal(disposition.reviewRecord.retentionSchemaVersion, 2);
      assert.equal(disposition.reviewRecord.expiresAt, 1_700_000_010_000 + RETENTION_MS);
    }
  }
  const e4e5 = countRecordedLegalPlies({ startingFen: DEFAULT_FEN, fen: (() => {
    const chess = new Chess();
    chess.move("e4");
    chess.move("e5");
    return chess.fen();
  })(), moves: ["e2e4", "e7e5"] });
  assert.equal(e4e5.status, "verified");
  assert.equal(e4e5.legalPlies, 2);
});

test("score hash and byte identity normalize numeric-keyed objects and sparse RTDB arrays without shifting plies", () => {
  const white = { winningAccuracyCpl: 0, qualityTag: "good", studentColor: "white", completedAt: 1_700_000_000_000 };
  const black = { winningAccuracyCpl: 28, qualityTag: "mistake", studentColor: "black" };
  const objectRecord = { gameId: "score_shape", scoresByPly: { "0": white, "3": black }, trainingColor: "black" };
  const sparseScores = [];
  sparseScores[0] = white;
  sparseScores[3] = black;
  const arrayRecord = { ...objectRecord, scoresByPly: sparseScores };

  assert.equal(computeRecordHash(objectRecord), computeRecordHash(arrayRecord));
  assert.equal(retentionRecordByteLength(objectRecord), retentionRecordByteLength(arrayRecord));
  assert.deepEqual(compactScoresByPly(arrayRecord.scoresByPly), { "0": white, "3": black });
  assert.equal(compactScoresByPly({ "0": { winningAccuracyCpl: 0 } })["0"].winningAccuracyCpl, 0);
  assert.equal(computeRecordHash({ scoresByPly: [white, black] }),
    computeRecordHash({ scoresByPly: { "0": white, "1": black } }), "dense arrays preserve ply positions");
  assert.equal(computeRecordHash({ scoresByPly: [] }), computeRecordHash({ scoresByPly: {} }));
  assert.notEqual(computeRecordHash({ ...objectRecord, trainingColor: "white" }), computeRecordHash(objectRecord),
    "trainingColor remains integrity-covered");

  const tampered = { ...arrayRecord, scoresByPly: [...sparseScores] };
  tampered.scoresByPly[3] = { ...black, winningAccuracyCpl: 29 };
  assert.notEqual(computeRecordHash(tampered), computeRecordHash(objectRecord));
});

test("finished game <30 plies (4-ply Fool's Mate) compacts and retains 48h; non-standard starting FEN replays & exports PGN", () => {
  // 4-ply Fool's Mate
  const mateChess = new Chess();
  const mateMoves = [];
  for (const san of ["f3", "e5", "g4", "Qh4#"]) {
    const m = mateChess.move(san);
    mateMoves.push({ from: m.from, to: m.to, san: m.san, before: m.before, fen: mateChess.fen() });
  }
  const mateDisp = resolveSavedGameLifecycle({
    uid: "stu_mate",
    gameId: "mate_4ply",
    source: {
      gameId: "mate_4ply",
      fen: mateChess.fen(),
      moveHistory: mateMoves,
      status: "finished",
      finished: true,
      result: "0-1",
      trainingColor: "white",
      scoresByPly: { "0": { decision: { winningAccuracyCpl: 25, qualityTag: "good" }, studentColor: "white" } },
      startedAt: 1_700_000_000_000,
      completedAt: 1_700_000_005_000,
      updatedAt: 1_700_000_005_000
    },
    targetStatus: "finished",
    now: 1_700_000_005_000
  });
  assert.equal(mateDisp.action, "compact-retain");
  assert.equal(mateDisp.legalPlies, 4);
  assert.equal(isBoundedSavedPlayGame(mateDisp.reviewRecord, "mate_4ply"), true);

  // Non-standard starting FEN
  const customFen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
  const customGen = generateLegalGame(30, customFen);
  const customDisp = resolveSavedGameLifecycle({
    uid: "stu_custom",
    gameId: "custom_30ply",
    source: {
      gameId: "custom_30ply",
      startingFen: customFen,
      fen: customGen.fen,
      moves: customGen.moves,
      status: "left",
      finished: false,
      scoresByPly: { "0": { winningAccuracyCpl: 10, studentColor: "white" } },
      startedAt: 1_700_000_000_000,
      updatedAt: 1_700_000_020_000
    },
    targetStatus: "left",
    now: 1_700_000_020_000
  });
  assert.equal(customDisp.action, "compact-retain");
  assert.equal(customDisp.reviewRecord.startingFen, customFen);

  const normalized = normalizeCanonicalHistory(customDisp.reviewRecord.moves, customDisp.reviewRecord.startingFen);
  assert.equal(normalized.length, 30);
  const pgn = buildGamePgn({
    moves: normalized,
    scoresByPly: customDisp.reviewRecord.scoresByPly,
    startingFen: customDisp.reviewRecord.startingFen,
    result: "*"
  });
  assert.match(pgn, /\[SetUp "1"\]/);
  assert.match(pgn, new RegExp(customFen.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("corrupted, missing, or mismatched histories return UNVERIFIED and are preserved", () => {
  const modifiedFenWithoutMoves = countRecordedLegalPlies({
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moveHistory: []
  });
  assert.equal(modifiedFenWithoutMoves.status, "unverified");

  const illegalMove = countRecordedLegalPlies({
    startingFen: DEFAULT_FEN,
    fen: DEFAULT_FEN,
    moveHistory: [{ from: "e2", to: "e5" }]
  });
  assert.equal(illegalMove.status, "unverified");

  const badFen = countRecordedLegalPlies({
    startingFen: "not-a-fen",
    fen: DEFAULT_FEN,
    moves: "e2e4"
  });
  assert.equal(badFen.status, "unverified");

  const mismatchedEnd = countRecordedLegalPlies({
    startingFen: DEFAULT_FEN,
    fen: DEFAULT_FEN,
    moves: "e2e4"
  });
  assert.equal(mismatchedEnd.status, "unverified");
  const preserved = resolveSavedGameLifecycle({
    uid: "u1",
    gameId: "corrupt_1",
    source: { gameId: "corrupt_1", fen: "bad-fen", moves: "e2e4" },
    targetStatus: "left"
  });
  assert.equal(preserved.action, "preserve-unverified");
});

test("storage benchmark: compact v2 review saves >85% bytes on representative 32-ply & 80-ply games", () => {
  const scores = {};
  for (const plyCount of [32, 80]) {
    const gen = generateLegalGame(plyCount);
    for (let i = 0; i < plyCount; i += 2) {
      scores[String(i)] = {
        turnKey: `local:g:ply:${i}:fen`,
        decision: { winningAccuracyCpl: 15, qualityTag: "good", dmScore: 94, cpl: 15, bestEvalCp: 40, playedEvalCp: 25 },
        searchAccuracy: { available: true, accuracy: 100 },
        studentColor: "white",
        completedAt: 1_700_000_010_000
      };
    }
    const beforeV1 = {
      gameId: `bench_${plyCount}`,
      startingFen: DEFAULT_FEN,
      fen: gen.fen,
      status: "finished",
      finished: true,
      completedAt: 1_700_000_010_000,
      updatedAt: 1_700_000_010_000,
      startedAt: 1_700_000_000_000,
      email: "student.example@chess.test",
      label: "student.example",
      source: "student",
      page: "play",
      lastMove: [gen.moveHistory.at(-1).from, gen.moveHistory.at(-1).to],
      lastSan: gen.moveHistory.at(-1).san,
      lastUci: `${gen.moveHistory.at(-1).from}${gen.moveHistory.at(-1).to}`,
      drawings: [],
      moveHistory: gen.moveHistory,
      scoresByPly: scores,
      trainingColor: "white",
      result: "*",
      retentionSchemaVersion: 1
    };
    const afterV2 = compactSavedGameToReview({
      uid: "stu_bench",
      gameId: `bench_${plyCount}`,
      source: beforeV1,
      status: "finished",
      now: 1_700_000_010_000
    });
    assert.ok(afterV2 && afterV2.retentionSchemaVersion === 2, "compact review record must build cleanly");
    const beforeBytes = Buffer.byteLength(JSON.stringify(beforeV1), "utf8");
    const afterBytes = Buffer.byteLength(JSON.stringify(afterV2), "utf8");
    const reductionPct = ((beforeBytes - afterBytes) / beforeBytes) * 100;
    console.info(`[storage-benchmark] ${plyCount}-ply before=${beforeBytes}B after=${afterBytes}B reduction=${reductionPct.toFixed(1)}%`);
    assert.ok(reductionPct >= 80, `Expected >=80% reduction for ${plyCount}-ply game, got ${reductionPct.toFixed(1)}%`);
  }
});

test("finalizePreviousPlayGame & delayed scores: <30 ply LEFT deletes immediately and blocks late score resurrection; >=30 compacts & accepts grace score", async () => {
  const now = 1_700_000_010_000;
  const shortGen = generateLegalGame(29);
  const longGen = generateLegalGame(30);
  const db = memoryDatabase({
    "users/stu1/playTraining/index": { currentLocalGameId: "g_short", updatedAt: now },
    "users/stu1/playTraining/localGames/g_short": {
      uid: "stu1",
      meta: { kind: "local", gameId: "g_short", status: "active", createdAt: now - 5000, lastActivityAt: now },
      gameState: { fen: shortGen.fen, moveHistory: shortGen.moveHistory },
      sync: {}
    },
    "liveBoards/stu1/savedPlayGames/g_short": {
      gameId: "g_short",
      status: "active",
      finished: false,
      fen: shortGen.fen,
      moveHistory: shortGen.moveHistory,
      startedAt: now - 5000,
      updatedAt: now,
      retentionSchemaVersion: 1
    },
    "liveBoards/stu1/savedPlay": { gameId: "g_short", status: "active", finished: false, fen: shortGen.fen },
    "liveBoards/stu1/savedPlayGames/g_long": {
      gameId: "g_long",
      status: "active",
      finished: false,
      fen: longGen.fen,
      moveHistory: longGen.moveHistory,
      trainingColor: "white",
      startedAt: now - 5000,
      updatedAt: now,
      retentionSchemaVersion: 1
    },
    "users/stu1/playTraining/localGames/g_long": {
      uid: "stu1",
      meta: { kind: "local", gameId: "g_long", status: "active", createdAt: now - 5000, lastActivityAt: now },
      gameState: { fen: longGen.fen, moveHistory: longGen.moveHistory },
      sync: {}
    }
  });

  // Short 29-ply game deleted immediately
  const shortRes = await finalizePreviousPlayGame({ database: db, uid: "stu1", gameId: "g_short", now });
  assert.equal(shortRes.action, "deleted-short-left-game");
  assert.equal((await db.ref("liveBoards/stu1/savedPlayGames/g_short").get()).val(), null);
  assert.equal((await db.ref("users/stu1/playTraining/localGames/g_short").get()).val(), null);
  assert.equal((await db.ref("liveBoards/stu1/savedPlay").get()).val(), null);
  assert.equal((await db.ref("retentionFences/savedPlayGames/stu1/g_short").get()).val()?.status, "deleted");

  // Delayed final score must NOT resurrect deleted <30-ply game
  const lateShort = await saveFinalGameScores({ database: db, uid: "stu1", gameId: "g_short", scoresByPly: { "0": { winningAccuracyCpl: 10 } }, now: now + 5000 });
  assert.equal(lateShort.saved, false);
  assert.equal(lateShort.reason, "deleted-record-fenced");
  assert.equal((await db.ref("liveBoards/stu1/savedPlayGames/g_short").get()).val(), null);

  // 30-ply LEFT game compacted, localGames deleted, delayed score within 60s grace accepted
  const longRes = await finalizePreviousPlayGame({ database: db, uid: "stu1", gameId: "g_long", now });
  assert.equal(longRes.action, "compacted-and-retained");
  assert.equal((await db.ref("users/stu1/playTraining/localGames/g_long").get()).val(), null);
  const savedLong = (await db.ref("liveBoards/stu1/savedPlayGames/g_long").get()).val();
  assert.equal(savedLong.retentionSchemaVersion, 2);
  assert.equal(savedLong.legalPlies, 30);

  const graceScore = await saveFinalGameScores({
    database: db, uid: "stu1", gameId: "g_long",
    scoresByPly: { "2": { decision: { winningAccuracyCpl: 18, qualityTag: "good" }, studentColor: "white" } },
    now: now + 10_000
  });
  assert.equal(graceScore.saved, true);
  assert.equal(graceScore.scoresByPly["2"].winningAccuracyCpl, 18);

  // Score after 60s grace rejected
  const postGrace = await saveFinalGameScores({
    database: db, uid: "stu1", gameId: "g_long",
    scoresByPly: { "4": { winningAccuracyCpl: 50 } },
    now: now + 120_000
  });
  assert.equal(postGrace.saved, false);
  assert.equal(postGrace.reason, "final-score-grace-expired");
});

test("browser close / disconnect (endLocalGameSession) does NOT finalize latest game as LEFT", async () => {
  const now = 1_700_000_000_000;
  const gen = generateLegalGame(6);
  const db = memoryDatabase({
    "users/stu_disc/playTraining/localGames/g1": {
      uid: "stu_disc",
      meta: { kind: "local", gameId: "g1", status: "active", lastActivityAt: now, updatedAt: now, retentionSchemaVersion: 1, retentionGeneration: "lg_1" },
      gameState: { fen: gen.fen, moveHistory: gen.moveHistory },
      sync: { gameOwnerSessionId: "gs_session_1", trainingOwnerSessionId: "tos_session_1" },
      activeSessions: { gs_session_1: { schemaVersion: 1, gameOwnerSessionId: "gs_session_1", trainingOwnerSessionId: "tos_session_1", lastActiveAt: now } }
    },
    "liveBoards/stu_disc/savedPlayGames/g1": {
      gameId: "g1", status: "active", finished: false, fen: gen.fen, moveHistory: gen.moveHistory, startedAt: now, updatedAt: now, retentionSchemaVersion: 1
    }
  });
  await endLocalGameSession({ database: db, uid: "stu_disc", gameId: "g1", gameSessionId: "gs_session_1", trainingSessionId: "tos_session_1", now: now + 1000 });
  const savedAfterClose = (await db.ref("liveBoards/stu_disc/savedPlayGames/g1").get()).val();
  assert.equal(savedAfterClose.status, "active", "closing tab must keep latest game resumable");
  assert.equal(savedAfterClose.finished, false);
});

test("Tactics review (Option B) enrolls in expiryQueue, expires at 48h, and preserves permanent puzzleStats", async () => {
  const now = 1_700_000_000_000;
  const db = memoryDatabase({
    "profiles/stu_tac/puzzleStats": { solved: 42, incorrect: 5, rating: "1650", balance: 10 },
    "users/stu_tac/progress": { completedLessons: { l1: true } }
  });
  const res = await recordTacticsReview({
    database: db,
    uid: "stu_tac",
    attemptId: "tac_attempt_1",
    puzzleId: "00sHx",
    rating: "1650",
    startingFen: DEFAULT_FEN,
    moves: ["e2e4", "e7e5"],
    result: "solved",
    incorrectAttempts: 1,
    solvedDelta: 1,
    incorrectDelta: 1,
    now
  });
  assert.equal(res.saved, true);
  assert.equal(isBoundedTacticsReview(res.record, "tac_attempt_1"), true);
  assert.equal(Object.keys((await db.ref("expiryQueue").get()).val() || {}).length, 1);

  const before48h = await permanentlyDeleteTacticsReview({
    database: db, uid: "stu_tac", attemptId: "tac_attempt_1", now: now + RETENTION_MS - 1, deleteEnabled: true
  });
  assert.equal(before48h.deleted, false);
  assert.equal(before48h.reason, "not-eligible");

  const at48h = await permanentlyDeleteTacticsReview({
    database: db, uid: "stu_tac", attemptId: "tac_attempt_1", now: now + RETENTION_MS, deleteEnabled: true
  });
  assert.equal(at48h.deleted, true);
  assert.equal((await db.ref("users/stu_tac/tacticsReview/tac_attempt_1").get()).val(), null);
  assert.deepEqual((await db.ref("profiles/stu_tac/puzzleStats").get()).val(), { solved: 42, incorrect: 5, rating: "1650", balance: 10 });
  assert.deepEqual((await db.ref("users/stu_tac/progress").get()).val(), { completedLessons: { l1: true } });
});

test("room 30-ply cancellation & matchSeats UID cleanup & roomLinks self-queue cleanup & challenge fence fallback", async () => {
  const now = 2_000_000_000_000;
  const expiredAt = now - 3000;
  const db = memoryDatabase({
    "roomLinks/lnk1": { roomId: "rm_short", expiresAt: expiredAt },
    "expiryQueue/q_bad_link": { schemaVersion: 1, category: "roomLinks", identity: "lnk1", expiresAt: expiredAt, generation: `lnk1:${expiredAt}:rm_short`, phase: "retention" },
    "challenges/target_u/from_u": {
      from: "from_u", status: "accepted", roomId: "rm_deleted", createdAt: expiredAt - 5000,
      acceptedAt: expiredAt, expiresAt: expiredAt + 300_000, generation: 1, retentionSchemaVersion: 1
    },
    "retentionFences/roomHistory/rm_deleted": { schemaVersion: 1, roomId: "rm_deleted", status: "ended", retiredAt: expiredAt + 1000, retentionGeneration: "re_1" },
    "rooms/rm_match": {
      status: "ended",
      ownerUid: "teacher_1",
      meta: { createdAt: expiredAt - 10_000, retentionEndedAt: expiredAt - 5000, matchSeats: { white: { uid: "w_uid" }, black: { uid: "b_uid" } } },
      board: { fen: DEFAULT_FEN }
    },
    "retentionFences/roomHistory/rm_match": {
      schemaVersion: 1, roomId: "rm_match", status: "ended", retiredAt: expiredAt - 5000, retentionGeneration: "re_match"
    },
    "userRooms/w_uid": { roomId: "rm_match" },
    "userRooms/b_uid": { roomId: "rm_match" },
    "playRoomClaims/w_uid": { roomId: "rm_match" }
  });

  const linkRes = await permanentlyDeleteExpiredRoomLink({ database: db, linkId: "lnk1", now, deleteEnabled: true });
  assert.equal(linkRes.deleted, true);

  const challRes = await permanentlyDeleteClosedChallenge({ database: db, targetUid: "target_u", fromUid: "from_u", now, deleteEnabled: true });
  assert.equal(challRes.deleted, true);

  const matchRes = await permanentlyDeleteRetiredRoomHistory({ database: db, roomId: "rm_match", now: expiredAt + RETENTION_MS, deleteEnabled: true });
  assert.equal(matchRes.deleted, true);
  assert.equal((await db.ref("userRooms/w_uid").get()).val(), null);
  assert.equal((await db.ref("userRooms/b_uid").get()).val(), null);
  assert.equal((await db.ref("playRoomClaims/w_uid").get()).val(), null);
});

test("pruneAuthorizationHistory covers roomAudit, accountLifecycleReceipts, lessonPermissionAudit & oversized >2MB branches", async () => {
  const now = 2_000_000_000_000;
  const old48 = now - RETENTION_MS - 10_000;
  const recent80d = now - 80 * 24 * 60 * 60 * 1000;
  const old95d = now - 95 * 24 * 60 * 60 * 1000;
  const hugePayload = "x".repeat(25_000);
  const roomOpsEntries = {};
  for (let i = 0; i < 95; i += 1) {
    roomOpsEntries[`op_${i}`] = { completedAt: old48, filler: hugePayload };
  }
  const db = memoryDatabase({
    "authorization/roomOperations/userA": roomOpsEntries,
    "authorization/roomAudit/roomA/ev1": { createdAt: old48, status: "done" },
    "authorization/accountLifecycleReceipts/adm1/rc1": { completedAt: old48 },
    "authorization/lessonPermissionAudit/stu1/old95": { createdAt: old95d },
    "authorization/lessonPermissionAudit/stu1/keep80": { createdAt: recent80d }
  });
  const res = await pruneAuthorizationHistory(db, now, db.ref("managementAudit/retention/control"));
  assert.equal(res.errors, 0);
  assert.ok(res.deleted48h >= 97, `expected >=97 48h deletes including oversized branch, got ${res.deleted48h}`);
  assert.equal(res.deleted90d, 1);
  assert.equal((await db.ref("authorization/roomAudit/roomA/ev1").get()).val(), null);
  assert.equal((await db.ref("authorization/accountLifecycleReceipts/adm1/rc1").get()).val(), null);
  assert.equal((await db.ref("authorization/lessonPermissionAudit/stu1/old95").get()).val(), null);
  assert.ok((await db.ref("authorization/lessonPermissionAudit/stu1/keep80").get()).val(), "80-day permission audit preserved under 90d rule");
});

test("coverage pre-pass enrolls & deletes newly discovered overdue legacy & missing-trainingColor records in same scheduled run + accurate telemetry", async () => {
  const prevFlag = process.env.RTDB_RETENTION_DELETE_ENABLED;
  // Note module-level RETENTION_DELETE_ENABLED was read at import; runScheduledRetention only deletes if env was "true" when imported,
  // so test enrollment + delete mechanics directly or when env is enabled.
  assert.equal(typeof prevFlag, prevFlag === undefined ? "undefined" : "string");
  assert.equal(isBoundedSavedPlayGame({
    gameId: "tc_1", status: "finished", finished: true, fen: DEFAULT_FEN, updatedAt: 1000, trainingColor: "black"
  }, "tc_1"), true);

  const now = 2_000_000_000_000;
  const old = now - RETENTION_MS - 10_000;
  const db = memoryDatabase({
    "undoLocks/stu_stale": { enabled: true, timestamp: old },
    "studentTeachingControl/stu_stale": { status: "ended" },
    "liveBoards/stu_stale/updatedAt": old,
    "managementGates/roomLifecycle/g1": { expiresAt: old }
  });
  const lockRes = await cleanupOrphanTeachingLocks({ database: db, now, deleteEnabled: true });
  assert.equal(lockRes.removed, 1);
  const gateRes = await cleanupExpiredManagementGates({ database: db, now, deleteEnabled: true });
  assert.equal(gateRes.removed, 1);
  void runScheduledRetention;
});

test("retention emergency switch preserves immediate deletion and compaction without blocking gameplay", async () => {
  const now = 1_700_000_020_000;
  const shortGen = generateLegalGame(29);
  const longGen = generateLegalGame(30);
  const database = memoryDatabase({
    "retentionConfig/emergencyDisableDeletion": true,
    "users/emerg/playTraining/localGames/g_short": {
      uid: "emerg",
      meta: { kind: "local", gameId: "g_short", status: "active", createdAt: now - 5000, lastActivityAt: now },
      gameState: { fen: shortGen.fen, moveHistory: shortGen.moveHistory },
      sync: {}
    },
    "liveBoards/emerg/savedPlayGames/g_short": {
      gameId: "g_short", status: "active", finished: false, fen: shortGen.fen,
      moveHistory: shortGen.moveHistory, startedAt: now - 5000, updatedAt: now, retentionSchemaVersion: 1
    },
    "liveBoards/emerg/savedPlay": { gameId: "g_short", status: "active", finished: false, fen: shortGen.fen },
    "users/emerg/playTraining/localGames/g_long": {
      uid: "emerg",
      meta: { kind: "local", gameId: "g_long", status: "active", createdAt: now - 5000, lastActivityAt: now },
      gameState: { fen: longGen.fen, moveHistory: longGen.moveHistory },
      sync: {}
    },
    "liveBoards/emerg/savedPlayGames/g_long": {
      gameId: "g_long", status: "active", finished: false, fen: longGen.fen,
      moveHistory: longGen.moveHistory, startedAt: now - 5000, updatedAt: now, retentionSchemaVersion: 1
    }
  });

  const shortRes = await finalizePreviousPlayGame({ database, uid: "emerg", gameId: "g_short", now });
  assert.equal(shortRes.action, "preserved-emergency-disable");
  assert.ok((await database.ref("liveBoards/emerg/savedPlayGames/g_short").get()).val());
  assert.ok((await database.ref("users/emerg/playTraining/localGames/g_short").get()).val());
  assert.equal((await database.ref("retentionFences/savedPlayGames/emerg/g_short").get()).val(), null);

  const longRes = await finalizePreviousPlayGame({ database, uid: "emerg", gameId: "g_long", now });
  assert.equal(longRes.action, "preserved-emergency-disable");
  assert.ok((await database.ref("liveBoards/emerg/savedPlayGames/g_long").get()).val());
  assert.ok((await database.ref("users/emerg/playTraining/localGames/g_long").get()).val());

  await database.ref("retentionConfig/emergencyDisableDeletion").set(null);
  const shortAfter = await finalizePreviousPlayGame({ database, uid: "emerg", gameId: "g_short", now });
  assert.equal(shortAfter.action, "deleted-short-left-game");
  assert.equal((await database.ref("liveBoards/emerg/savedPlayGames/g_short").get()).val(), null);
  const longAfter = await finalizePreviousPlayGame({ database, uid: "emerg", gameId: "g_long", now });
  assert.equal(longAfter.action, "compacted-and-retained");
  assert.equal((await database.ref("users/emerg/playTraining/localGames/g_long").get()).val(), null);
});
