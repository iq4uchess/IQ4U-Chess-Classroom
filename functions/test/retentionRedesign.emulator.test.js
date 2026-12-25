import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase as getAdminDatabase } from "firebase-admin/database";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectDatabaseEmulator, get as clientGet, getDatabase, goOffline, ref, set } from "firebase/database";
import { Chess } from "chess.js";
import {
  claimLocalGameSessionCallable,
  endLocalGameSessionCallable,
  finalizePreviousPlayGameCallable,
  finalizePreviousPlayGame,
  saveFinalGameScores,
  saveFinalGameScoresCallable
} from "../src/localGameSessions.js";
import { compactSavedGameToReview, computeRecordHash, pruneEmptyRtdbObjects,
  retentionRecordByteLength, stampByteLength } from "../src/retentionLifecycle.js";
import { recordTacticsReview, recordTacticsReviewCallable } from "../src/tacticsReview.js";
import { onSavedPlayGameScoresWritten, onSavedPlayGameWritten } from "../src/teacherViews.js";
import {
  permanentlyDeleteExpiredRoomActivity,
  permanentlyDeleteSavedGame,
  permanentlyDeleteTacticsReview
} from "../src/rtdbRetentionCleanup.js";
import { cancelPlayRoom } from "../src/rooms.js";
import { expiryQueueEntryFor, expiryQueueKey, runScheduledRetention } from "../src/rtdbRetention.js";
import { claimTeachingSession, endTeachingSession } from "../src/teachingSessions.js";
import { setTeacherAssignment, setTeacherControl, setTeacherWatch } from "../src/assignments.js";
import { RETENTION_MS, sha256 } from "../src/shared.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing retention redesign Emulator tests outside ${PROJECT}.`);
}

let adminApp;
let adminAuth;
let adminDb;
const clientApps = [];
const createdUids = [];
const cleanupPaths = new Set();
const testOrSkip = (name, fn) => test(name, { skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
  adminApp = initializeAdminApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
  });
  adminAuth = getAdminAuth(adminApp);
  adminDb = getAdminDatabase(adminApp);
});

after(async () => {
  if (!enabled) return;
  await Promise.all([...cleanupPaths].map((p) => adminDb.ref(p).remove().catch(() => {})));
  await Promise.all(clientApps.map(async (app) => {
    try { goOffline(getDatabase(app)); } catch {}
    await deleteClientApp(app).catch(() => {});
  }));
  await Promise.all(createdUids.map((uid) => adminAuth.deleteUser(uid).catch(() => {})));
  adminDb?.goOffline();
  if (adminApp) await deleteAdminApp(adminApp);
});

async function createUser(role, label) {
  const uid = `${label}_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-redesign-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  cleanupPaths.add(`authorization/users/${uid}`);
  await adminDb.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    accountLifecycleVersion: 0,
    revokedAfterAuthTimeSeconds: 0,
    roles: { [role]: true },
    accountType: "registeredUser"
  });

  const app = initializeClientApp({
    apiKey: "demo-api-key",
    authDomain: `${PROJECT}.firebaseapp.com`,
    databaseURL: `https://${NAMESPACE}.firebaseio.com`,
    projectId: PROJECT
  }, `client-${uid}`);
  clientApps.push(app);
  const auth = getAuth(app);
  const database = getDatabase(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(database, "127.0.0.1", 9000);
  await signInWithEmailAndPassword(auth, email, password);

  return {
    uid,
    email,
    database,
    req: (data) => ({
      auth: { uid, token: { auth_time: Math.floor(Date.now() / 1000), [role]: true } },
      data
    })
  };
}

async function finalizeOwnedGame(student, uid, gameId, reason, gameSessionId, trainingSessionId) {
  const local = (await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}`).get()).val();
  return finalizePreviousPlayGameCallable.run(student.req({ gameId, reason,
    expectedCurrentGameId: gameId, gameSessionId, trainingSessionId,
    expectedGeneration: local?.meta?.retentionGeneration }));
}

function legalMoves(plyCount) {
  const chess = new Chess();
  const moveHistory = [];
  for (let i = 0; i < plyCount; i += 1) {
    const candidates = chess.moves({ verbose: true });
    let picked = candidates[0];
    for (const m of candidates) {
      const probe = new Chess(chess.fen());
      probe.move(m);
      if (!probe.isGameOver()) { picked = m; break; }
    }
    const before = chess.fen();
    const played = chess.move(picked);
    moveHistory.push({
      moveId: `ply-${i + 1}`,
      ply: i + 1,
      from: played.from,
      to: played.to,
      ...(played.promotion ? { promotion: played.promotion } : {}),
      san: played.san,
      before,
      after: chess.fen(),
      fen: chess.fen()
    });
  }
  return { fen: chess.fen(), moveHistory };
}

function legacyRetentionHash(record) {
  const hashable = {};
  for (const key of Object.keys(record).sort()) {
    if (!["retentionBytes", "retentionHash", "retentionGeneration"].includes(key)) hashable[key] = record[key];
  }
  return sha256(pruneEmptyRtdbObjects(hashable) || {});
}

testOrSkip("RTDB score round-trip, concurrent callable writes, queue expiry and retention hash integrity", async () => {
  const student = await createUser("student", "stu_score_integrity");
  const gameId = `score_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const path = `liveBoards/${student.uid}/savedPlayGames/${gameId}`;
  cleanupPaths.add(`liveBoards/${student.uid}`);
  cleanupPaths.add(`retentionFences/savedPlayGames/${student.uid}`);

  const game = legalMoves(30);
  const originalScore = {
    winningAccuracyCpl: 0,
    qualityTag: "good",
    studentColor: "white",
    completedAt: Date.now()
  };
  const preWrite = compactSavedGameToReview({
    uid: student.uid,
    gameId,
    source: {
      ...game,
      gameId,
      status: "left",
      finished: false,
      startedAt: Date.now() - 10_000,
      updatedAt: Date.now(),
      scoresByPly: { "1": originalScore },
      trainingColor: "white"
    },
    status: "left",
    now: Date.now()
  });
  assert.ok(preWrite);
  preWrite.scoresByPly["1"] = {
    ...preWrite.scoresByPly["1"],
    turnKey: "existing-score-turn",
    decision: { winningAccuracyCpl: 89, qualityTag: "mistake", studentColor: "white" }
  };
  preWrite.retentionHash = computeRecordHash(preWrite);
  stampByteLength(preWrite, preWrite);
  const hashBeforeRTDB = legacyRetentionHash(preWrite);
  assert.equal(preWrite.retentionHash, hashBeforeRTDB,
    "the old hash is generated over the pre-write numeric-keyed object");

  await adminDb.ref(path).set(preWrite);
  const stored = (await adminDb.ref(path).get()).val();
  assert.ok(Array.isArray(stored.scoresByPly), "RTDB returns numeric-keyed scores as an array");
  assert.equal(stored.scoresByPly[1].winningAccuracyCpl, 0, "zero scores keep their original ply");
  assert.equal(stored.scoresByPly[1].decision.winningAccuracyCpl, 89, "legacy nested decision score is represented in the fixture");
  assert.notEqual(legacyRetentionHash(stored), hashBeforeRTDB,
    "the pre-fix structural hash reproduces the representation-only mismatch");
  assert.equal(computeRecordHash(stored), stored.retentionHash,
    "the canonical verifier accepts the unchanged RTDB round-trip");
  assert.equal(retentionRecordByteLength(stored), preWrite.retentionBytes);

  const originalExpiry = stored.expiresAt;
  const originalLifecycleAt = stored.retentionLifecycleAt;
  const firstScore = await saveFinalGameScoresCallable.run(student.req({
    gameId,
    scoresByPly: { "5": { winningAccuracyCpl: 22, qualityTag: "mistake", studentColor: "black" } },
    trainingColor: "black"
  }));
  assert.equal(firstScore.saved, true);

  const nestedDecisionRefresh = await saveFinalGameScoresCallable.run(student.req({
    gameId,
    scoresByPly: { "1": { winningAccuracyCpl: 12, studentColor: "white", completedAt: Date.now() + 1000 } }
  }));
  assert.equal(nestedDecisionRefresh.saved, true);
  const afterNestedDecisionRefresh = (await adminDb.ref(path).get()).val();
  assert.equal(afterNestedDecisionRefresh.scoresByPly[1].winningAccuracyCpl, 12);
  assert.equal(afterNestedDecisionRefresh.scoresByPly[1].decision.winningAccuracyCpl, 12,
    "late compact score refreshes the nested field preferred by Admin notation");
  assert.equal(afterNestedDecisionRefresh.scoresByPly[1].turnKey, "existing-score-turn",
    "nested score synchronization preserves turn metadata");
  const staleScore = await saveFinalGameScoresCallable.run(student.req({
    gameId,
    scoresByPly: { "1": { winningAccuracyCpl: 89, studentColor: "white", completedAt: Date.now() } }
  }));
  assert.equal(staleScore.saved, true);
  const afterStaleScore = (await adminDb.ref(path).get()).val();
  assert.equal(afterStaleScore.scoresByPly[1].winningAccuracyCpl, 12,
    "an older score request cannot replace the latest result at that ply");
  assert.equal(afterStaleScore.scoresByPly[1].decision.winningAccuracyCpl, 12);

  await Promise.all([
    saveFinalGameScoresCallable.run(student.req({
      gameId, scoresByPly: { "7": { winningAccuracyCpl: 0, studentColor: "white" } }
    })),
    saveFinalGameScoresCallable.run(student.req({
      gameId, scoresByPly: { "9": { winningAccuracyCpl: 13, studentColor: "black" } }
    }))
  ]);
  const afterConcurrent = (await adminDb.ref(path).get()).val();
  assert.equal(afterConcurrent.scoresByPly[1].winningAccuracyCpl, 12);
  assert.equal(afterConcurrent.scoresByPly[1].decision.winningAccuracyCpl, 12);
  assert.equal(afterConcurrent.scoresByPly[1].turnKey, "existing-score-turn",
    "updates preserve existing valid score metadata");
  assert.equal(afterConcurrent.scoresByPly[5].winningAccuracyCpl, 22);
  assert.equal(afterConcurrent.scoresByPly[7].winningAccuracyCpl, 0);
  assert.equal(afterConcurrent.scoresByPly[9].winningAccuracyCpl, 13);
  assert.equal(afterConcurrent.trainingColor, "white", "a late score cannot replace the original training color");
  assert.equal(afterConcurrent.expiresAt, originalExpiry);
  assert.equal(afterConcurrent.retentionLifecycleAt, originalLifecycleAt);
  assert.equal(computeRecordHash(afterConcurrent), afterConcurrent.retentionHash);

  const entry = expiryQueueEntryFor("savedPlayGames", gameId, student.uid, afterConcurrent, { now: Date.now() });
  assert.ok(entry, "a verified score update remains queue eligible");
  const queueKey = expiryQueueKey("savedPlayGames", gameId,
    entry.value.generation, student.uid);
  assert.deepEqual((await adminDb.ref(`expiryQueue/${queueKey}`).get()).val(), entry.value,
    "the score transaction reconciles the authoritative queue entry");

  const duplicate = await saveFinalGameScoresCallable.run(student.req({
    gameId, scoresByPly: { "5": { winningAccuracyCpl: 22, qualityTag: "mistake", studentColor: "black" } }
  }));
  assert.equal(duplicate.saved, true);
  const afterDuplicate = (await adminDb.ref(path).get()).val();
  assert.equal(afterDuplicate.expiresAt, originalExpiry);
  assert.equal(computeRecordHash(afterDuplicate), afterDuplicate.retentionHash);

  const tamperedScores = Array.isArray(afterDuplicate.scoresByPly)
    ? afterDuplicate.scoresByPly.slice()
    : { ...afterDuplicate.scoresByPly };
  const tampered = { ...afterDuplicate, scoresByPly: tamperedScores };
  tampered.scoresByPly[5] = { ...tampered.scoresByPly[5], winningAccuracyCpl: 999 };
  await adminDb.ref(path).set(tampered);
  const rejectedTamper = await saveFinalGameScoresCallable.run(student.req({
    gameId, scoresByPly: { "11": { winningAccuracyCpl: 1 } }
  }));
  assert.equal(rejectedTamper.saved, false);
  assert.equal(rejectedTamper.reason, "retention-integrity-failed");
  assert.equal((await adminDb.ref(path).get()).val().scoresByPly[11], undefined);
  await adminDb.ref(path).set(afterDuplicate);

  const dueAt = Number(afterDuplicate.expiresAt);
  const beforeExpiry = await permanentlyDeleteSavedGame({
    database: adminDb, uid: student.uid, gameId, now: dueAt - 1, deleteEnabled: true
  });
  assert.equal(beforeExpiry.deleted, false);
  assert.equal(beforeExpiry.reason, "not-eligible");

  const [lateScore, dueDeletion] = await Promise.all([
    saveFinalGameScores({
      database: adminDb, uid: student.uid, gameId,
      scoresByPly: { "13": { winningAccuracyCpl: 3 } }, now: dueAt + 60_001
    }),
    permanentlyDeleteSavedGame({
      database: adminDb, uid: student.uid, gameId, now: dueAt, deleteEnabled: true
    })
  ]);
  assert.equal(lateScore.saved, false);
  assert.equal(dueDeletion.deleted, true);
  assert.equal((await adminDb.ref(path).get()).exists(), false);
  assert.equal((await adminDb.ref(`retentionFences/savedPlayGames/${student.uid}/${gameId}/status`).get()).val(), "deleted");
  assert.equal((await saveFinalGameScoresCallable.run(student.req({
    gameId, scoresByPly: { "15": { winningAccuracyCpl: 4 } }
  }))).reason, "deleted-record-fenced");
  assert.equal((await adminDb.ref(`expiryQueue/${queueKey}`).get()).exists(), false);
});



testOrSkip("finalizePreviousPlayGame enforces 30-ply rule, compact v2 review, delayed scores & resurrection guard", async () => {
  const student = await createUser("student", "stu_play");
  cleanupPaths.add(`liveBoards/${student.uid}`);
  cleanupPaths.add(`users/${student.uid}`);
  cleanupPaths.add(`retentionFences/savedPlayGames/${student.uid}`);
  cleanupPaths.add(`retentionFences/localGames/${student.uid}`);
  cleanupPaths.add(`adminWatchIndex/savedGames/${student.uid}`);
  cleanupPaths.add(`managementDirectory/savedPlayGames/${student.uid}`);

  // 1) 29-ply unfinished game stays active on disconnect, then deletes immediately on new-game/finalize
  const shortId = `ltg_short_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const gSess = `gs_${randomUUID()}`;
  const tSess = `tos_${randomUUID()}`;
  await claimLocalGameSessionCallable.run(student.req({ gameId: shortId, gameSessionId: gSess, trainingSessionId: tSess,
    intent: "new-game", expectedPreviousGameId: null }));
  const shortGame = legalMoves(29);
  await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${shortId}`).set({
    gameId: shortId,
    uid: student.uid,
    fen: shortGame.fen,
    moveHistory: shortGame.moveHistory,
    status: "active",
    finished: false,
    updatedAt: Date.now()
  });

  await endLocalGameSessionCallable.run(student.req({ gameId: shortId, gameSessionId: gSess, trainingSessionId: tSess }));
  assert.equal(
    (await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${shortId}/status`).get()).val(),
    "active",
    "browser close/disconnect keeps latest unfinished game resumable"
  );

  await claimLocalGameSessionCallable.run(student.req({ gameId: shortId, gameSessionId: gSess,
    trainingSessionId: tSess, intent: "resume" }));
  const finShort = await finalizeOwnedGame(student, student.uid, shortId, "new-game-started", gSess, tSess);
  assert.equal(finShort.action, "deleted-short-left-game");
  assert.equal(finShort.legalPlies, 29);
  assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${shortId}`).get()).exists(), false);
  assert.equal((await adminDb.ref(`users/${student.uid}/playTraining/localGames/${shortId}`).get()).exists(), false);
  assert.equal((await adminDb.ref(`retentionFences/savedPlayGames/${student.uid}/${shortId}/status`).get()).val(), "deleted");

  // Delayed final score must not resurrect deleted <30 ply game
  const delayedRejected = await saveFinalGameScoresCallable.run(student.req({
    gameId: shortId,
    scoresByPly: { "28": { winningAccuracyCpl: 15, qualityTag: "good" } }
  }));
  assert.equal(delayedRejected.saved, false);
  assert.equal(delayedRejected.reason, "deleted-record-fenced");
  assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${shortId}`).get()).exists(), false);

  // 2) 30-ply unfinished game compacts to v2 review on finalize, deletes localGames, accepts delayed final score
  const longId = `ltg_long_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const longGame = legalMoves(30);
  const longGameSessionId = `gs_${randomUUID()}`;
  const longTrainingSessionId = `tos_${randomUUID()}`;
  await claimLocalGameSessionCallable.run(student.req({
    gameId: longId,
    gameSessionId: longGameSessionId,
    trainingSessionId: longTrainingSessionId, intent: "new-game", expectedPreviousGameId: null
  }));
  await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${longId}`).set({
    gameId: longId,
    uid: student.uid,
    fen: longGame.fen,
    moveHistory: longGame.moveHistory,
    scoresByPly: { "0": { decision: { winningAccuracyCpl: 10, qualityTag: "best" }, studentColor: "white" } },
    trainingColor: "white",
    status: "active",
    finished: false,
    updatedAt: Date.now()
  });

  const finLong = await finalizeOwnedGame(student, student.uid, longId, "explicit-leave", longGameSessionId, longTrainingSessionId);
  assert.equal(finLong.action, "compacted-and-retained");
  assert.equal(finLong.legalPlies, 30);

  const compacted = (await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${longId}`).get()).val();
  assert.equal(compacted.retentionSchemaVersion, 2);
  assert.equal(compacted.status, "left");
  assert.equal(compacted.legalPlies, 30);
  assert.equal(compacted.moveHistory, undefined);
  assert.equal(compacted.moves.trim().split(/\s+/).length, 30);
  assert.equal((await adminDb.ref(`users/${student.uid}/playTraining/localGames/${longId}`).get()).exists(), false);

  const delayedSaved = await saveFinalGameScoresCallable.run(student.req({
    gameId: longId,
    scoresByPly: { "29": { winningAccuracyCpl: 22, qualityTag: "good" } }
  }));
  assert.equal(delayedSaved.saved, true);
  assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${longId}/scoresByPly/29/winningAccuracyCpl`).get()).val(), 22);

  // Clean up remaining queue entry
  await permanentlyDeleteSavedGame({
    database: adminDb,
    uid: student.uid,
    gameId: longId,
    now: Number(compacted.expiresAt) + 1000,
    deleteEnabled: true
  });

  // 3) Corrupted move history returns preserved-unverified (never deleted as 0 moves)
  const badId = `ltg_bad_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${badId}`).set({
    gameId: badId,
    uid: student.uid,
    fen: longGame.fen,
    moves: "e2e9 invaliduci",
    status: "active",
    finished: false,
    updatedAt: Date.now()
  });
  const finBad = await finalizePreviousPlayGame({ database: adminDb, uid: student.uid, gameId: badId, reason: "new-game" });
  assert.equal(finBad.ok, false);
  assert.equal(finBad.action, "preserved-unverified");
  assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${badId}`).get()).exists(), true);
});

testOrSkip("Tactics Review Option B enforces Rules, preserves puzzleStats & cleans expired attempts on schedule", async () => {
  const student = await createUser("student", "stu_tactics");
  const attemptId = `tac_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  cleanupPaths.add(`users/${student.uid}`);
  cleanupPaths.add(`profiles/${student.uid}`);
  cleanupPaths.add(`retentionFences/tacticsReview/${student.uid}`);

  await adminDb.ref(`profiles/${student.uid}/puzzleStats`).set({
    solved: 7,
    incorrect: 2,
    rating: 1350,
    balance: 14.5
  });

  // Client direct write to users/$uid/tacticsReview must be denied by RTDB rules
  await assert.rejects(
    set(ref(student.database, `users/${student.uid}/tacticsReview/${attemptId}`), { attemptId }),
    (err) => err.code === "PERMISSION_DENIED"
  );

  // Callable stores compact review and enrolls expiryQueue
  const res = await recordTacticsReviewCallable.run(student.req({
    attemptId,
    puzzleId: "puz_00123",
    rating: 1400,
    startingFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e7e5", "g1f3"],
    result: "solved",
    incorrectAttempts: 0,
    solvedDelta: 1,
    incorrectDelta: 0
  }));
  assert.equal(res.saved, true);
  assert.equal(res.record.retentionSchemaVersion, 1);
  assert.equal(res.record.score?.accuracy, 100);
  const indexSnap = (await adminDb.ref(`adminWatchIndex/tacticsReviews/${student.uid}/${attemptId}`).get()).val();
  assert.equal(indexSnap?.puzzleId, "puz_00123");
  assert.equal(indexSnap?.accuracy, 100);
  assert.ok(Number.isSafeInteger(indexSnap?.reviewExpiresAt) && indexSnap.reviewExpiresAt > Date.now());
  cleanupPaths.add(`adminWatchIndex/tacticsReviews/${student.uid}`);

  // Owner client can read review
  const clientRead = await clientGet(ref(student.database, `users/${student.uid}/tacticsReview/${attemptId}`));
  assert.equal(clientRead.val()?.puzzleId, "puz_00123");

  // Seed an expired Tactics review attempt (>48h old) and verify scheduled cleanup deletes it + Admin index while preserving puzzleStats
  const oldCompletedAt = Date.now() - RETENTION_MS - 60_000;
  const expiredAttemptId = `tac_exp_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const seededExpired = await recordTacticsReview({
    database: adminDb,
    uid: student.uid,
    attemptId: expiredAttemptId,
    puzzleId: "puz_00124",
    rating: 1410,
    startingFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e7e5", "g1f3"],
    result: "solved",
    incorrectAttempts: 0,
    solvedDelta: 1,
    incorrectDelta: 0,
    now: oldCompletedAt
  });
  assert.equal(seededExpired.saved, true);
  assert.equal((await adminDb.ref(`adminWatchIndex/tacticsReviews/${student.uid}/${expiredAttemptId}`).get()).exists(), true);
  const deleted = await permanentlyDeleteTacticsReview({
    database: adminDb,
    uid: student.uid,
    attemptId: expiredAttemptId,
    now: Date.now(),
    deleteEnabled: true
  });
  assert.equal(deleted.deleted, true);
  assert.equal((await adminDb.ref(`users/${student.uid}/tacticsReview/${expiredAttemptId}`).get()).exists(), false);
  assert.equal((await adminDb.ref(`adminWatchIndex/tacticsReviews/${student.uid}/${expiredAttemptId}`).get()).exists(), false);
  assert.equal((await adminDb.ref(`profiles/${student.uid}/puzzleStats/solved`).get()).val(), 7);

  // Re-submitting fenced attemptId is blocked
  const fenced = await recordTacticsReviewCallable.run(student.req({
    attemptId: expiredAttemptId,
    puzzleId: "puz_00124",
    startingFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e7e5"],
    result: "solved"
  }));
  assert.equal(fenced.saved, false);
  assert.equal(fenced.reason, "deleted-record-fenced");
});

testOrSkip("Board Controls Lock callable enforces watch lease, ownership release & automatic cleanup", async () => {
  const teacher1 = await createUser("teacher", "tch_one");
  const teacher2 = await createUser("teacher", "tch_two");
  const student = await createUser("student", "stu_lock");
  cleanupPaths.add(`authorization/teacherStudentPairs/${teacher1.uid}`);
  cleanupPaths.add(`authorization/teacherAssignmentLists/${teacher1.uid}`);
  cleanupPaths.add(`authorization/teacherStudentPairs/${teacher2.uid}`);
  cleanupPaths.add(`authorization/teacherAssignmentLists/${teacher2.uid}`);
  cleanupPaths.add(`authorization/controlOperations/${teacher1.uid}`);
  cleanupPaths.add(`authorization/controlOperations/${teacher2.uid}`);
  cleanupPaths.add(`authorization/sessionOperationReceipts/${teacher1.uid}`);
  cleanupPaths.add(`authorization/sessionAudit/${student.uid}`);
  cleanupPaths.add(`authorization/sessionCleanup/${student.uid}`);
  cleanupPaths.add(`studentTeachingControl/${student.uid}`);
  cleanupPaths.add(`boardControlsLocks/${student.uid}`);
  cleanupPaths.add(`liveBoards/${student.uid}`);

  // Assign & enable watch for teacher1 (auto-assigns via self-service), then claim teaching session
  await setTeacherWatch(teacher1.req({
    studentUid: student.uid, enabled: true, operationId: `op_${randomUUID()}`
  }));
  const sessionClaim = await claimTeachingSession(teacher1.req({
    studentUid: student.uid, operationId: `op_${randomUUID()}`
  }));

  const activeSessionId = (await adminDb.ref(`studentTeachingControl/${student.uid}/activeSessionId`).get()).val();
  assert.ok(activeSessionId);

  // Teacher1 enables Board Controls Lock -> stores exact adminUid, sessionId, sessionGeneration, watchGeneration, leaseUntil
  await setTeacherControl(teacher1.req({
    studentUid: student.uid, control: "board", enabled: true, operationId: `op_${randomUUID()}`
  }));
  const lock1 = (await adminDb.ref(`boardControlsLocks/${student.uid}`).get()).val();
  assert.equal(lock1?.enabled, true);
  assert.equal(lock1?.adminUid, teacher1.uid);
  assert.equal(lock1?.sessionId, activeSessionId);
  assert.ok(Number(lock1?.watchGeneration) >= 1);
  assert.ok(Number(lock1?.leaseUntil) > Date.now());

  // Teacher2 cannot unlock Teacher1's lock
  await assert.rejects(
    setTeacherControl(teacher2.req({
      studentUid: student.uid, control: "board", enabled: false, operationId: `op_${randomUUID()}`
    })),
    (err) => err.code === "failed-precondition"
  );

  // Watch renewal bumps watchGeneration + refreshes leaseUntil on existing lock
  await setTeacherWatch(teacher1.req({
    studentUid: student.uid, enabled: true, operationId: `op_${randomUUID()}`
  }));
  const lock2 = (await adminDb.ref(`boardControlsLocks/${student.uid}`).get()).val();
  assert.ok(Number(lock2?.watchGeneration) > Number(lock1?.watchGeneration));

  // Turning watch off automatically releases Teacher1's lock
  await setTeacherWatch(teacher1.req({
    studentUid: student.uid, enabled: false, operationId: `op_${randomUUID()}`
  }));
  assert.equal((await adminDb.ref(`boardControlsLocks/${student.uid}`).get()).exists(), false);
  assert.equal(typeof endTeachingSession, "function");

  // Trigger coverage check for onSavedPlayGameWritten / onSavedPlayGameScoresWritten imports
  assert.equal(typeof onSavedPlayGameWritten, "function");
  assert.equal(typeof onSavedPlayGameScoresWritten, "function");
  assert.equal(typeof runScheduledRetention, "function");
});

testOrSkip("Item 5 Safety: immediate <30 LEFT deletion independent of scheduled cleanup, <30 completed retained, tab/score safety & multiplayer opponent protection", async () => {
  const prevDeleteFlag = process.env.RTDB_RETENTION_DELETE_ENABLED;
  process.env.RTDB_RETENTION_DELETE_ENABLED = "false";
  try {
    const student = await createUser("student", "stu_safety");
    const opponent = await createUser("student", "stu_opp");
    cleanupPaths.add(`liveBoards/${student.uid}`);
    cleanupPaths.add(`users/${student.uid}`);
    cleanupPaths.add(`adminWatchIndex/savedGames/${student.uid}`);
    cleanupPaths.add(`retentionFences/savedPlayGames/${student.uid}`);
    cleanupPaths.add(`retentionFences/localGames/${student.uid}`);
    cleanupPaths.add(`presence/${opponent.uid}`);
    cleanupPaths.add(`userRooms/${student.uid}`);
    cleanupPaths.add(`userRooms/${opponent.uid}`);

    // A) Physical deletion of <30-ply LEFT game even when RTDB_RETENTION_DELETE_ENABLED=false
    const leftShortId = `ltg_imm_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const sixPlies = legalMoves(6);
    const leftShortGameSessionId = `gs_${randomUUID()}`;
    const leftShortTrainingSessionId = `tos_${randomUUID()}`;
    await claimLocalGameSessionCallable.run(student.req({
      gameId: leftShortId,
      gameSessionId: leftShortGameSessionId,
      trainingSessionId: leftShortTrainingSessionId, intent: "new-game", expectedPreviousGameId: null
    }));
    await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${leftShortId}`).set({
      gameId: leftShortId,
      uid: student.uid,
      fen: sixPlies.fen,
      moveHistory: sixPlies.moveHistory,
      status: "active",
      finished: false,
      updatedAt: Date.now()
    });
    const immDel = await finalizeOwnedGame(student, student.uid, leftShortId, "explicit-leave", leftShortGameSessionId, leftShortTrainingSessionId);
    assert.equal(immDel.action, "deleted-short-left-game");
    assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${leftShortId}`).get()).exists(), false);
    assert.equal((await adminDb.ref(`users/${student.uid}/playTraining/localGames/${leftShortId}`).get()).exists(), false);
    assert.equal((await adminDb.ref(`retentionFences/savedPlayGames/${student.uid}/${leftShortId}/status`).get()).val(), "deleted");

    // Duplicate finalize & tab reclaim on deleted short LEFT game cannot resurrect it
    const dupFin = await finalizePreviousPlayGameCallable.run(student.req({ gameId: leftShortId, reason: "new-game-started" }));
    assert.equal(dupFin.action, "already-fenced-deleted");
    await assert.rejects(
      claimLocalGameSessionCallable.run(student.req({
        gameId: leftShortId,
        gameSessionId: `gs_tab2_${randomUUID()}`,
        trainingSessionId: `tos_tab2_${randomUUID()}`
      }))
    );
    assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${leftShortId}`).get()).exists(), false);

    // B) Completed game below 30 plies (10 plies, finished: true) stays reviewable & compacts to v2
    const compShortId = `ltg_fin10_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const tenPlies = legalMoves(10);
    await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${compShortId}`).set({
      gameId: compShortId,
      uid: student.uid,
      fen: tenPlies.fen,
      moveHistory: tenPlies.moveHistory,
      status: "finished",
      finished: true,
      result: "1-0",
      completedAt: Date.now(),
      updatedAt: Date.now()
    });
    const compRes = await finalizePreviousPlayGameCallable.run(student.req({ gameId: compShortId, reason: "completed" }));
    assert.equal(compRes.action, "compacted-and-retained");
    const retainedShort = (await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${compShortId}`).get()).val();
    const indexShort = (await adminDb.ref(`adminWatchIndex/savedGames/${student.uid}/${compShortId}`).get()).val();
    assert.equal(retainedShort?.finished, true);
    assert.equal(retainedShort?.legalPlies, 10);
    assert.ok(Number(retainedShort?.expiresAt) > Date.now());
    assert.ok(Number(indexShort?.reviewExpiresAt) > Date.now());
    // Delayed score save succeeds on finished <30 ply game without altering status
    const lateScore = await saveFinalGameScoresCallable.run(student.req({
      gameId: compShortId,
      scoresByPly: { "9": { winningAccuracyCpl: 0, qualityTag: "best" } }
    }));
    assert.equal(lateScore.saved, true);
    assert.equal((await adminDb.ref(`liveBoards/${student.uid}/savedPlayGames/${compShortId}/scoresByPly/9/winningAccuracyCpl`).get()).val(), 0);
    await permanentlyDeleteSavedGame({
      database: adminDb, uid: student.uid, gameId: compShortId,
      now: Number(retainedShort.expiresAt) + 1000, deleteEnabled: true
    });

    // C) Active multiplayer opponent protection + immediate <30-ply cancelled room deletion
    const mpRoomId = `room_mp_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const cancelRoomId = `room_cx_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    cleanupPaths.add(`rooms/${mpRoomId}`);
    cleanupPaths.add(`rooms/${cancelRoomId}`);
    cleanupPaths.add(`roomHistory/${cancelRoomId}`);
    cleanupPaths.add(`retentionFences/rooms/${cancelRoomId}`);
    cleanupPaths.add(`retentionFences/roomHistory/${cancelRoomId}`);
    const staleAt = Date.now() - RETENTION_MS - 120_000;
    await adminDb.ref(`presence/${opponent.uid}`).set({ online: true, lastActive: Date.now() });
    await adminDb.ref(`rooms/${mpRoomId}`).set({
      roomType: "playInvite",
      ownerUid: student.uid,
      status: "active",
      participants: { [student.uid]: { seat: "white" }, [opponent.uid]: { seat: "black" } },
      meta: { createdAt: staleAt, lastVerifiedActivityAt: staleAt },
      board: { fen: tenPlies.fen, rev: 1 }
    });
    const roomCheck = await permanentlyDeleteExpiredRoomActivity({
      database: adminDb, roomId: mpRoomId, now: Date.now(), deleteEnabled: true
    });
    assert.equal(roomCheck.deleted, false);
    assert.equal(roomCheck.reason, "active-participant-online");
    assert.equal((await adminDb.ref(`rooms/${mpRoomId}`).get()).exists(), true);

    // Cancelling a <30-ply room immediately physically deletes it even when RTDB_RETENTION_DELETE_ENABLED=false
    await adminDb.ref(`rooms/${cancelRoomId}`).set({
      roomType: "playInvite",
      ownerUid: student.uid,
      status: "active",
      participants: { [student.uid]: { seat: "white" }, [opponent.uid]: { seat: "black" } },
      meta: { createdAt: Date.now() - 10_000 },
      history: { m1: { san: "e4", uci: "e2e4", by: student.uid, ts: Date.now() - 5_000 } },
      board: { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", rev: 1 }
    });
    await cancelPlayRoom(student.req({ roomId: cancelRoomId, operationId: `op_${randomUUID()}` }));
    assert.equal((await adminDb.ref(`rooms/${cancelRoomId}`).get()).exists(), false);
  } finally {
    if (prevDeleteFlag === undefined) delete process.env.RTDB_RETENTION_DELETE_ENABLED;
    else process.env.RTDB_RETENTION_DELETE_ENABLED = prevDeleteFlag;
  }
});
