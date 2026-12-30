import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithCustomToken } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase as getClientDatabase, ref as clientRef, get as clientGet, set as clientSet } from "firebase/database";
import {
  MANUAL_CLEANUP_HOUR_OPTIONS,
  MANUAL_CLEANUP_HISTORY_LIMIT,
  MANUAL_CLEANUP_OPERATION_PATH,
  MANUAL_CLEANUP_LEASE_PATH,
  MANUAL_CLEANUP_DELETE_ENABLED_ENV,
  createManualCleanupOperation,
  getManualCleanupStatus,
  runManualCleanupPreview,
  runManualCleanupExecution,
  listManualCleanupHistory,
  manualCleanupPreviewCallable,
  manualCleanupRunCallable,
} from "../src/rtdbManualCleanup.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing manual cleanup emulator tests outside ${PROJECT}.`);
}
const testOrSkip = (name, fn) => test(name, { skip: !enabled }, fn);

let app;
let database;
const uid = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const HOUR = 60 * 60 * 1000;

function makeTacticsReview({ attemptId, ownerUid, completedAt, extra = {} }) {
  const base = {
    attemptId,
    uid: ownerUid,
    puzzleId: `pz_${randomUUID().slice(0, 8)}`,
    rating: "1200",
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moves: "e2e4",
    result: "solved",
    score: { solvedDelta: 1, incorrectDelta: 0, incorrectAttempts: 0, accuracy: 100 },
    completedAt,
    retentionLifecycleAt: completedAt,
    expiresAt: completedAt + 48 * HOUR,
    retentionGeneration: `gen_${attemptId}_${completedAt}`,
    retentionSchemaVersion: 1,
    retentionBytes: 0,
    ...extra,
  };
  for (let i = 0; i < 3; i++) base.retentionBytes = Buffer.byteLength(JSON.stringify(base), "utf8");
  return base;
}

function makeFinishedSavedGame({ completedAt, uid: ownerUid, gameId }) {
  const base = {
    gameId,
    uid: ownerUid,
    status: "finished",
    finished: true,
    result: "1-0",
    startedAt: completedAt - 10 * 60 * 1000,
    completedAt,
    updatedAt: completedAt,
    retentionLifecycleAt: completedAt,
    retentionSchemaVersion: 1,
    retentionBytes: 0,
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e4"],
  };
  for (let i = 0; i < 3; i++) base.retentionBytes = Buffer.byteLength(JSON.stringify(base), "utf8");
  return base;
}

before(async () => {
  if (!enabled) return;
  const hostPort = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://${hostPort}?ns=${NAMESPACE}`,
  }, `manual-cleanup-${randomUUID().slice(0, 8)}`);
  database = getDatabase(app);
});

after(async () => {
  if (app) await deleteApp(app).catch(() => {});
});

testOrSkip("preview & execute respect all 6 thresholds (1, 5, 12, 24, 48, 72h) and do not mutate during preview", async () => {
  const testUid = uid("thresh");
  const now = Date.now();
  // Seed one tacticsReview strictly inside each age bucket
  const agesHours = [0.5, 2, 6, 15, 30, 55, 80];
  const ids = {};
  for (const age of agesHours) {
    const id = `tac_${String(age).replace(".", "_")}_${randomUUID().slice(0, 6)}`;
    ids[age] = id;
    await database.ref(`users/${testUid}/tacticsReview/${id}`).set(
      makeTacticsReview({ attemptId: id, ownerUid: testUid, completedAt: now - Math.round(age * HOUR) })
    );
  }
  try {
    // Preview must be read-only across all 6 approved thresholds
    for (const h of MANUAL_CLEANUP_HOUR_OPTIONS) {
      const preview = await runManualCleanupPreview({ database, selectedHours: h, maxPages: 10 });
      assert.equal(preview.mode, "preview");
      assert.equal(preview.selectedHours, h);
      const expectedOlder = agesHours.filter((a) => a > h).length;
      const cat = preview.byCategory.tacticsReview;
      assert.ok(cat.eligible >= expectedOlder, `threshold ${h}h expected >=${expectedOlder} eligible tacticsReview, got ${cat.eligible}`);
    }
    // Verify none were deleted by preview
    const afterPreview = (await database.ref(`users/${testUid}/tacticsReview`).get()).val();
    assert.equal(Object.keys(afterPreview || {}).length, agesHours.length);

    // Execute at 72h -> only 80h record should be deleted from testUid
    const op72 = await createManualCleanupOperation({ database, createdBy: "admin_test", selectedHours: 72, serverNow: now });
    const res72 = await runManualCleanupExecution({ database, operationId: op72.operationId, now, maxPages: 10 });
    assert.equal(res72.ok, true, JSON.stringify(res72));
    assert.equal(res72.status, "completed", JSON.stringify(res72));
    let remaining = Object.keys((await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {});
    assert.ok(!remaining.includes(ids[80]), "80h record should be deleted at 72h threshold");
    assert.ok(remaining.includes(ids[55]), "55h record must remain at 72h threshold");

    // Execute at 1h -> 2, 6, 15, 30, 55h should be deleted; 0.5h MUST remain
    const op1 = await createManualCleanupOperation({ database, createdBy: "admin_test", selectedHours: 1, serverNow: now });
    const res1 = await runManualCleanupExecution({ database, operationId: op1.operationId, now, maxPages: 10 });
    assert.equal(res1.ok, true);
    remaining = Object.keys((await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {});
    assert.deepEqual(remaining, [ids[0.5]], "only 0.5h record should remain after 1h cleanup");
  } finally {
    await database.ref(`users/${testUid}`).remove();
    await database.ref(`retentionFences/tacticsReview/${testUid}`).remove();
  }
});

testOrSkip("protected data, active games, missing/future timestamps, and stale queue entries are safely preserved", async () => {
  const testUid = uid("protect");
  const now = Date.now();
  const oldTs = now - 96 * HOUR;
  const activeGameId = `g_act_${randomUUID().slice(0, 8)}`;
  const finishedGameId = `g_fin_${randomUUID().slice(0, 8)}`;
  const missingTsId = `tac_nots_${randomUUID().slice(0, 6)}`;
  const futureTsId = `tac_fut_${randomUUID().slice(0, 6)}`;
  const staleQueueKey = `tacticsReview:missing_${randomUUID().slice(0, 8)}`;

  const protectedSnapshots = {
    auth: { role: "student", status: "active" },
    profile: { displayName: "StudentFixture" },
    secret: { sentinel: "do-not-touch" },
    progress: { lesson1: { completed: true } },
    teaching: { active: true, teacherUid: "t_1" },
  };

  await database.ref(`authorization/users/${testUid}`).set(protectedSnapshots.auth);
  await database.ref(`profiles/${testUid}`).set(protectedSnapshots.profile);
  await database.ref(`serverSecrets/${testUid}`).set(protectedSnapshots.secret);
  await database.ref(`users/${testUid}/progress`).set(protectedSnapshots.progress);
  await database.ref(`studentTeachingControl/${testUid}`).set(protectedSnapshots.teaching);

  // Active saved play game with OLD updatedAt -> MUST BE PROTECTED!
  await database.ref(`liveBoards/${testUid}/savedPlayGames/${activeGameId}`).set({
    gameId: activeGameId,
    ownerUid: testUid,
    status: "active",
    finished: false,
    updatedAt: oldTs,
    startedAt: oldTs,
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moves: ["e4"],
  });
  // Finished saved play game older than 48h -> eligible!
  await database.ref(`liveBoards/${testUid}/savedPlayGames/${finishedGameId}`).set(
    makeFinishedSavedGame({ completedAt: oldTs, uid: testUid, gameId: finishedGameId })
  );
  // Tactics review missing timestamp -> safe skip!
  await database.ref(`users/${testUid}/tacticsReview/${missingTsId}`).set({
    schemaVersion: 1, puzzleId: "pz_nots", correct: true,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    playedUci: "e2e4", bestUci: "e2e4",
  });
  // Tactics review future timestamp -> safe skip / ambiguous!
  await database.ref(`users/${testUid}/tacticsReview/${futureTsId}`).set(
    makeTacticsReview({ attemptId: futureTsId, ownerUid: testUid, completedAt: now + 24 * HOUR })
  );
  // Stale expiryQueue entry pointing to absent canonical record
  await database.ref(`expiryQueue/${staleQueueKey}`).set({
    category: "tacticsReview", ownerUid: testUid, identity: "ghost_attempt_999",
    expiresAt: oldTs, generation: "gen_old", phase: "due", schemaVersion: 1,
  });

  try {
    const preview = await runManualCleanupPreview({ database, selectedHours: 48, maxPages: 10 });
    assert.ok(preview.missingTimestamp >= 1 || preview.ambiguous >= 1, "missing/future timestamps must be reported");

    const { operationId } = await createManualCleanupOperation({ database, createdBy: "admin_test", selectedHours: 48, serverNow: now });
    const exec = await runManualCleanupExecution({ database, operationId, now, maxPages: 10 });
    assert.equal(exec.ok, true, JSON.stringify(exec));

    // Before/after protected-data comparison
    assert.deepEqual((await database.ref(`authorization/users/${testUid}`).get()).val(), protectedSnapshots.auth);
    assert.deepEqual((await database.ref(`profiles/${testUid}`).get()).val(), protectedSnapshots.profile);
    assert.deepEqual((await database.ref(`serverSecrets/${testUid}`).get()).val(), protectedSnapshots.secret);
    assert.deepEqual((await database.ref(`users/${testUid}/progress`).get()).val(), protectedSnapshots.progress);
    assert.deepEqual((await database.ref(`studentTeachingControl/${testUid}`).get()).val(), protectedSnapshots.teaching);

    // Active game MUST still exist; finished game MUST be deleted; missing & future TS MUST still exist
    assert.equal((await database.ref(`liveBoards/${testUid}/savedPlayGames/${activeGameId}`).get()).exists(), true);
    assert.equal((await database.ref(`liveBoards/${testUid}/savedPlayGames/${finishedGameId}`).get()).exists(), false);
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${missingTsId}`).get()).exists(), true);
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${futureTsId}`).get()).exists(), true);
    assert.equal((await database.ref(`retentionFences/savedPlayGames/${testUid}/${finishedGameId}`).get()).exists(), true);
  } finally {
    await Promise.all([
      database.ref(`authorization/users/${testUid}`).remove(),
      database.ref(`profiles/${testUid}`).remove(),
      database.ref(`serverSecrets/${testUid}`).remove(),
      database.ref(`users/${testUid}`).remove(),
      database.ref(`studentTeachingControl/${testUid}`).remove(),
      database.ref(`liveBoards/${testUid}`).remove(),
      database.ref(`expiryQueue/${staleQueueKey}`).remove(),
      database.ref(`retentionFences/savedPlayGames/${testUid}`).remove(),
    ]);
  }
});

testOrSkip("emergency switch, concurrent admin lease, interruption/resume, and bounded history work cleanly", async () => {
  const testUid = uid("ops");
  const now = Date.now();
  const oldTs = now - 72 * HOUR;
  const tid = `tac_emg_${randomUUID().slice(0, 6)}`;
  await database.ref(`users/${testUid}/tacticsReview/${tid}`).set(
    makeTacticsReview({ attemptId: tid, ownerUid: testUid, completedAt: oldTs })
  );

  try {
    // 1) Emergency switch blocks deletion
    const op = await createManualCleanupOperation({ database, createdBy: "admin_test", selectedHours: 48, serverNow: now });
    const blocked = await runManualCleanupExecution({ database, operationId: op.operationId, now, deleteEnabled: false });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, "manual-cleanup-disabled");
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${tid}`).get()).exists(), true);

    // 2) Concurrent lease blocks second run
    await database.ref(MANUAL_CLEANUP_LEASE_PATH).set({ owner: "other_admin_lock", operationId: "mco_other", leaseUntil: now + 60_000, claimedAt: now });
    const concurrent = await runManualCleanupExecution({ database, operationId: op.operationId, now });
    assert.equal(concurrent.ok, false);
    assert.equal(concurrent.reason, "concurrent-cleanup-running");
    await database.ref(MANUAL_CLEANUP_LEASE_PATH).remove();

    // 3) Interrupted execution (deadlineMs: 0) pauses safely without deleting, then resume completes
    const paused = await runManualCleanupExecution({ database, operationId: op.operationId, now, deadlineMs: 0 });
    assert.equal(paused.ok, true, JSON.stringify(paused));
    assert.equal(paused.status, "paused", JSON.stringify(paused));
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${tid}`).get()).exists(), true);

    const resumed = await runManualCleanupExecution({ database, operationId: op.operationId, now, maxPages: 10 });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.status, "completed");
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${tid}`).get()).exists(), false);

    // 4) Status & bounded history
    const status = await getManualCleanupStatus({ database, operationId: op.operationId });
    assert.equal(status.ok, true);
    assert.equal(status.operation.status, "completed");
    const history = await listManualCleanupHistory({ database, limit: MANUAL_CLEANUP_HISTORY_LIMIT });
    assert.ok(Array.isArray(history) && history.length >= 1 && history.length <= MANUAL_CLEANUP_HISTORY_LIMIT);
    const entry = history.find((h) => h.operationId === op.operationId);
    assert.ok(entry, `history must include completed operation ${op.operationId}; got=${JSON.stringify(history.map((h) => h.operationId))}`);
    assert.equal(entry.selectedHours, 48);
    assert.equal("fen" in entry, false, "history must never store deleted student records");
  } finally {
    await database.ref(`users/${testUid}`).remove();
    await database.ref(`retentionFences/tacticsReview/${testUid}`).remove();
    await database.ref(MANUAL_CLEANUP_LEASE_PATH).remove();
  }
});

testOrSkip("RTDB client rules deny direct read/write to manualCleanupOperations and manualCleanupHistory", async () => {
  const studentUid = uid("cli_stu");
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  const dbHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
  const [host, port] = dbHost.split(":");
  const clientApp = initializeClientApp({
    apiKey: "demo-api-key",
    authDomain: `${PROJECT}.firebaseapp.com`,
    databaseURL: `http://${dbHost}?ns=${NAMESPACE}`,
    projectId: PROJECT,
  }, `manual-rules-${randomUUID().slice(0, 8)}`);
  try {
    const token = await getAdminAuth(app).createCustomToken(studentUid);
    const cAuth = getAuth(clientApp);
    connectAuthEmulator(cAuth, `http://${authHost}`, { disableWarnings: true });
    await signInWithCustomToken(cAuth, token);
    const cDb = getClientDatabase(clientApp);
    connectDatabaseEmulator(cDb, host, Number(port));

    await assert.rejects(() => clientGet(clientRef(cDb, "manualCleanupOperations")), /permission/i);
    await assert.rejects(() => clientSet(clientRef(cDb, "manualCleanupOperations/hack"), { ok: true }), /permission/i);
    await assert.rejects(() => clientGet(clientRef(cDb, "manualCleanupHistory")), /permission/i);
    await assert.rejects(() => clientSet(clientRef(cDb, "manualCleanupHistory/hack"), { ok: true }), /permission/i);
  } finally {
    await deleteClientApp(clientApp).catch(() => {});
  }
});

testOrSkip("synthetic performance workloads (100, 500, 1000, 5000, 10000 records) stay bounded and complete quickly", async () => {
  const perfUid = uid("perf");
  const now = Date.now();
  const oldTs = now - 60 * HOUR;
  const tiers = [100, 500, 1000, 5000, 10000];
  try {
    for (const tier of tiers) {
      const updates = {};
      for (let i = 0; i < tier; i++) {
        updates[`users/${perfUid}/tacticsReview/pz_${tier}_${i}`] = {
          schemaVersion: 1, completedAt: oldTs, retentionLifecycleAt: oldTs,
          puzzleId: `p${i}`, correct: i % 2 === 0,
          fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
          playedUci: "e2e4", bestUci: "e2e4",
        };
      }
      await database.ref().update(updates);
      const t0 = Date.now();
      const preview = await runManualCleanupPreview({ database, selectedHours: 48, maxPages: 5 });
      const elapsed = Date.now() - t0;
      assert.equal(preview.mode, "preview");
      assert.ok(preview.candidateCount >= tier, `tier ${tier} preview must accurately count all ${tier} records, got ${preview.candidateCount}`);
      assert.ok(elapsed < 60_000, `tier ${tier} preview took too long: ${elapsed}ms`);
      console.log(`[perf] tier=${tier} inspected=${preview.inspected} candidates=${preview.candidateCount} truncated=${preview.truncated} elapsedMs=${elapsed}`);
      await database.ref(`users/${perfUid}`).remove();
    }
  } finally {
    await database.ref(`users/${perfUid}`).remove();
  }
});
