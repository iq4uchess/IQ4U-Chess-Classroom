import test from "node:test";
import assert from "node:assert/strict";
import { buildGamePgn } from "../src/utils/gamePgn.js";
import { normalizeCanonicalHistory } from "../src/domain/moveHistory.js";
import { evaluateRealtimeBoardControlsLock, isPresenceRecordOnline } from "../src/utils/boardControlsLockEval.js";
import { currentlyReviewableGames, currentlyReviewableTactics } from "../src/utils/reviewExpiryFilter.js";

test("compact v2 UCI string reconstructs full notation and exports annotated PGN including custom FEN", () => {
  const customFen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
  const moves = normalizeCanonicalHistory("e2e4 e8d7", customFen);
  assert.equal(moves.length, 2);
  assert.equal(moves[0].san, "e4");
  assert.equal(moves[1].san, "Kd7");
  const pgn = buildGamePgn({
    moves,
    scoresByPly: { "0": { winningAccuracyCpl: 0, studentColor: "white" } },
    startingFen: customFen,
    result: "*"
  });
  assert.match(pgn, /\[FEN "4k3\/8\/8\/8\/8\/8\/4P3\/4K3 w - - 0 1"\]/);
  assert.match(pgn, /1\. e4 \{100%\}/);
});

test("realtime board lock evaluator enforces default OFF, admin presence, session, generation, watch & lease expiry", () => {
  const now = 1_700_000_000_000;
  const activeSession = { status: "active", activeSessionId: "sess_1", generation: 3, primaryTeacherUid: "adm_1" };
  const activePair = { assignment: { active: true }, watch: { enabled: true, watchGeneration: 7, leaseUntil: now + 60_000 } };
  const validLock = {
    enabled: true,
    adminUid: "adm_1",
    sessionId: "sess_1",
    sessionGeneration: 3,
    watchGeneration: 7,
    leaseUntil: now + 60_000
  };

  assert.equal(evaluateRealtimeBoardControlsLock({
    lockVal: validLock, studentUid: "stu_1", adminOnline: true, session: activeSession, pair: activePair, now
  }).locked, true);

  // Admin disconnects
  assert.equal(evaluateRealtimeBoardControlsLock({
    lockVal: validLock, studentUid: "stu_1", adminOnline: false, session: activeSession, pair: activePair, now
  }).locked, false);

  // Lease expires automatically at exact timestamp
  assert.equal(evaluateRealtimeBoardControlsLock({
    lockVal: validLock, studentUid: "stu_1", adminOnline: true, session: activeSession, pair: activePair, now: now + 60_000
  }).locked, false);

  // Session generation mismatch prevents stale reconnect reactivation
  assert.equal(evaluateRealtimeBoardControlsLock({
    lockVal: validLock, studentUid: "stu_1", adminOnline: true, session: { ...activeSession, generation: 4 }, pair: activePair, now
  }).locked, false);

  // Watch switched/disabled unlocks
  assert.equal(evaluateRealtimeBoardControlsLock({
    lockVal: validLock, studentUid: "stu_1", adminOnline: true, session: activeSession,
    pair: { assignment: { active: true }, watch: { enabled: false, watchGeneration: 7, leaseUntil: now + 60_000 } }, now
  }).locked, false);

  // Presence helper checks fresh connections map too
  assert.equal(isPresenceRecordOnline({ connections: { c1: { online: true, lastActive: now - 10_000 } } }, now), true);
  assert.equal(isPresenceRecordOnline({ connections: { c1: { online: false, lastActive: now - 10_000 } } }, now), false);
});

test("Manual-only retention preserves historical saved games and Tactics reviews at 49h, 72h, 7d, and 30d", () => {
  const now = 1_700_000_000_000;
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const filteredTactics = currentlyReviewableTactics({
    valid: { attemptId: "valid", reviewExpiresAt: now + 5_000 },
    age49h: { attemptId: "age49h", reviewExpiresAt: now - 1 * HOUR },
    age72h: { attemptId: "age72h", reviewExpiresAt: now - 24 * HOUR },
    age7d: { attemptId: "age7d", reviewExpiresAt: now - 5 * DAY },
    age30d: { attemptId: "age30d", reviewExpiresAt: now - 28 * DAY },
  }, now);
  assert.deepEqual(Object.keys(filteredTactics), ["valid", "age49h", "age72h", "age7d", "age30d"]);

  const filteredGames = currentlyReviewableGames({
    activeNoExpiry: { gameId: "g_act", status: "active", finished: false },
    finishedValid: { gameId: "g_fin", status: "finished", finished: true, reviewExpiresAt: now + 10_000 },
    finished49h: { gameId: "g_49h", status: "finished", finished: true, reviewExpiresAt: now - 1 * HOUR },
    finished72h: { gameId: "g_72h", status: "finished", finished: true, reviewExpiresAt: now - 24 * HOUR },
    finished7d: { gameId: "g_7d", status: "finished", finished: true, reviewExpiresAt: now - 5 * DAY },
    finished30d: { gameId: "g_30d", status: "finished", finished: true, reviewExpiresAt: now - 28 * DAY },
    left72h: { gameId: "g_l72h", status: "left", finished: false, reviewExpiresAt: now - 24 * HOUR },
  }, now);
  assert.deepEqual(
    Object.keys(filteredGames),
    ["activeNoExpiry", "finishedValid", "finished49h", "finished72h", "finished7d", "finished30d", "left72h"]
  );
  // Historical visibility must never turn a finished game back into playable/active.
  assert.equal(filteredGames.finished30d.finished, true);
  assert.equal(filteredGames.finished30d.status, "finished");
});
