import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase as getAdminDatabase } from "firebase-admin/database";
import { Chess } from "chess.js";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, goOffline, ref, set, update } from "firebase/database";
import { permanentlyDeleteLocalGame } from "../src/rtdbRetentionCleanup.js";
import {
  claimLocalGameSession, claimLocalGameSessionCallable, saveLocalGameSnapshotCallable, endLocalGameSessionCallable
} from "../src/localGameSessions.js";
import { onLocalGameSessionRemoved, onSavedPlayGameWritten } from "../src/teacherViews.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) throw new Error(`Refusing local-game session tests outside ${PROJECT}.`);

let adminApp;
let adminAuth;
let adminDb;
const clientApps = [];
const createdUids = [];
const cleanupPaths = new Set();
const testOrSkip = (name, fn) => test(name, { skip: !enabled }, fn);

const callables = {
  claimLocalGameSessionCallable,
  saveLocalGameSnapshotCallable,
  endLocalGameSessionCallable
};

before(async () => {
  if (!enabled) return;
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
  adminApp = initializeAdminApp({ projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}` });
  adminAuth = getAdminAuth(adminApp);
  adminDb = getAdminDatabase(adminApp);
});

after(async () => {
  if (!enabled) return;
  await Promise.all([...cleanupPaths].map((path) => adminDb.ref(path).remove().catch(() => {})));
  await Promise.all(clientApps.map(async (app) => {
    try { goOffline(getDatabase(app)); } catch {}
    await deleteClientApp(app).catch(() => {});
  }));
  adminDb?.goOffline();
  if (adminApp) await deleteAdminApp(adminApp);
});

async function makeDevice(uid, email, password) {
  const app = initializeClientApp({ apiKey: "demo-api-key", authDomain: `${PROJECT}.firebaseapp.com`,
    databaseURL: `https://${NAMESPACE}.firebaseio.com`, projectId: PROJECT }, `local-device-${randomUUID()}`);
  clientApps.push(app);
  const auth = getAuth(app);
  const database = getDatabase(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(database, "127.0.0.1", 9000);
  await signInWithEmailAndPassword(auth, email, password);
  return { database, call: async (name, data) => {
    const callable = callables[name];
    assert.ok(callable, `Unknown local-game callable: ${name}`);
    return { data: await callable.run({ auth: { uid: auth.currentUser.uid,
      token: { auth_time: Math.floor(Date.now() / 1000) } }, data }) };
  } };
}

function snapshotFor(uid, gameId, gameSessionId, trainingSessionId, fen = "startpos") {
  const now = Date.now();
  const snapshot = {
    uid,
    meta: { kind: "local", gameId, status: "active", createdAt: now, updatedAt: now,
      lastActivityAt: now, retentionSchemaVersion: 1, retentionBytes: 256 },
    gameState: { fen, moveHistory: [{ san: "e4" }], sideToMove: "b" },
    training: { config: { enabled: false, level: 3 },
      session: { ownerSessionId: trainingSessionId, ownerUpdatedAt: now, revision: 1 },
      state: { game: { kind: "local", gameId }, phase: "idle", updatedAt: now, revision: 1 },
      completedTurns: { turn_1: { turnKey: "turn_1", completedAt: now } }, summary: { count: 1 } },
    sync: { gameRevision: 1, trainingRevision: 1, gameOwnerSessionId: gameSessionId,
      trainingOwnerSessionId: trainingSessionId, gameOwnerUpdatedAt: now, trainingOwnerUpdatedAt: now, updatedAt: now },
  };
  snapshot.meta.retentionBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  return snapshot;
}

testOrSkip("Rules reject full and partial stale writes; callables enforce takeover, resume and current ownership", async () => {
  const uid = `local_session_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const gameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const path = `users/${uid}/playTraining/localGames/${gameId}`;
  cleanupPaths.add(path);
  cleanupPaths.add(`users/${uid}/playTraining/index`);
  const first = await makeDevice(uid, email, password);
  const gsA = `gs_${randomUUID()}`;
  const tsA = `tos_${randomUUID()}`;
  const claim = await first.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsA, trainingSessionId: tsA });
  assert.equal(claim.data.record.sync.gameOwnerSessionId, gsA);
  await first.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gsA, trainingSessionId: tsA,
    snapshot: snapshotFor(uid, gameId, gsA, tsA) });
  assert.equal((await adminDb.ref(`${path}/gameState/fen`).get()).val(), "startpos");

  await assert.rejects(update(ref(first.database, path), { "gameState/fen": "partial-stale" }),
    (error) => error.code === "PERMISSION_DENIED", "a client partial update cannot inherit the marker");
  await assert.rejects(set(ref(first.database, path), snapshotFor(uid, gameId, "gs_oldclient_1234", "tos_oldclient_1234")),
    (error) => error.code === "PERMISSION_DENIED", "a legacy full-root write is denied");
  await assert.rejects(set(ref(first.database, `${path}/activeSessions/gs_staleclient_1234`), null),
    (error) => error.code === "PERMISSION_DENIED", "a stale client cannot clear the current owner's disconnect marker");

  const second = await makeDevice(uid, email, password);
  const gsB = `gs_${randomUUID()}`;
  const tsB = `tos_${randomUUID()}`;
  await assert.rejects(second.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsB, trainingSessionId: tsB }),
    /Take Over action|resume/i, "a concurrent browser cannot silently claim an owned game");
  await second.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsB, trainingSessionId: tsB, takeover: true });
  await assert.rejects(first.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gsA, trainingSessionId: tsA,
    snapshot: snapshotFor(uid, gameId, gsA, tsA, "stale-after-takeover") }),
  /no longer owns|owner changed|Take over/i, "the old tab is rejected after takeover");
  await assert.rejects(update(ref(first.database, path), { "meta/lastActivityAt": Date.now() }),
    (error) => error.code === "PERMISSION_DENIED", "stale tabs cannot keep a game alive with partial activity writes");
  await second.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gsB, trainingSessionId: tsB,
    snapshot: snapshotFor(uid, gameId, gsB, tsB, "resumed-position") });
  assert.equal((await adminDb.ref(`${path}/gameState/fen`).get()).val(), "resumed-position");
  await second.call("endLocalGameSessionCallable", { gameId, gameSessionId: gsB, trainingSessionId: tsB });
  assert.equal((await adminDb.ref(`${path}/activeSessions`).get()).exists(), false, "clean disconnect removes the server-owned marker");

  const resumed = await makeDevice(uid, email, password);
  const gsC = `gs_${randomUUID()}`;
  const tsC = `tos_${randomUUID()}`;
  await assert.rejects(resumed.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsC, trainingSessionId: tsC }),
    /Take Over action|resume/i, "resume uses explicit takeover instead of reusing stale identity");
  await resumed.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsC, trainingSessionId: tsC, takeover: true });
  await resumed.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gsC, trainingSessionId: tsC,
    snapshot: snapshotFor(uid, gameId, gsC, tsC, "legitimate-resume") });
  const resumedRecord = (await adminDb.ref(path).get()).val();
  assert.equal(resumedRecord.training.completedTurns.turn_1.turnKey, "turn_1",
    "resume preserves the completed educational turn in the canonical record");
});

testOrSkip("migration grace preserves resume before expiry and blocks it after the 48-hour deadline", async () => {
  const uid = `local_migration_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const migrationAt = Date.now() - 1_000;
  const makeMigrated = (gameId) => {
    const record = { uid, meta: { kind: "local", gameId, status: "active", retentionGeneration: `mg_${migrationAt}_abc123`,
      retentionSchemaVersion: 1, retentionMigrationAt: migrationAt, retentionMigrationVersion: 1 },
      gameState: { fen: "startpos", moveHistory: [] }, training: {}, sync: {}, activeSessions: {} };
    record.meta.retentionBytes = 0;
    for (let index = 0; index < 4; index += 1) {
      const size = Buffer.byteLength(JSON.stringify(record), "utf8");
      if (record.meta.retentionBytes === size) break;
      record.meta.retentionBytes = size;
    }
    return record;
  };
  const earlyGameId = `mig_early_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const earlyPath = `users/${uid}/playTraining/localGames/${earlyGameId}`;
  cleanupPaths.add(earlyPath);
  await adminDb.ref(earlyPath).set(makeMigrated(earlyGameId));
  const early = await claimLocalGameSession({ database: adminDb, uid, gameId: earlyGameId,
    gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, takeover: true,
    now: migrationAt + 60 * 60 * 1000 });
  assert.equal(early.ok, true);
  assert.equal(early.record.meta.retentionMigrationAt, migrationAt);
  assert.equal(early.record.meta.retentionMigrationSupersededAt, migrationAt + 60 * 60 * 1000);

  const expiredGameId = `mig_expired_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const expiredPath = `users/${uid}/playTraining/localGames/${expiredGameId}`;
  cleanupPaths.add(expiredPath);
  await adminDb.ref(expiredPath).set(makeMigrated(expiredGameId));
  await assert.rejects(claimLocalGameSession({ database: adminDb, uid, gameId: expiredGameId,
    gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, takeover: true,
    now: migrationAt + 48 * 60 * 60 * 1000 }), /expired/i);
});

testOrSkip("a verified canonical move record is not duplicated in the local training snapshot", async () => {
  const uid = `local_canonical_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const gameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const localPath = `users/${uid}/playTraining/localGames/${gameId}`;
  const reviewPath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  cleanupPaths.add(localPath); cleanupPaths.add(reviewPath);
  cleanupPaths.add(`users/${uid}/playTraining/index`);
  const device = await makeDevice(uid, email, password);
  const gameSessionId = `gs_${randomUUID()}`;
  const trainingSessionId = `tos_${randomUUID()}`;
  await device.call("claimLocalGameSessionCallable", { gameId, gameSessionId, trainingSessionId });
  const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  await adminDb.ref(reviewPath).set({ gameId, status: "active", finished: false, startingFen: startFen,
    fen: afterE4, moveHistory: [{ from: "e2", to: "e4", san: "e4" }], updatedAt: Date.now() });
  const snapshot = snapshotFor(uid, gameId, gameSessionId, trainingSessionId, afterE4);
  snapshot.meta.startingFen = startFen;
  snapshot.gameState = { ...snapshot.gameState, gameEnded: false,
    moveHistory: [{ from: "e2", to: "e4", san: "e4" }] };
  const saved = await device.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId,
    trainingSessionId, snapshot });
  assert.equal((saved.data.record.gameState.moveHistory || []).length, 0,
    "the verified Teacher-review record is the only full move-history copy");
  assert.equal(saved.data.record.meta.reviewGamePath, reviewPath);
  assert.equal(saved.data.record.training.completedTurns.turn_1.turnKey, "turn_1",
    "local training data remains available in the resume record");

  const sessionMarkerPath = `${localPath}/activeSessions/${gameSessionId}`;
  const markerBefore = await adminDb.ref(sessionMarkerPath).get();
  assert.equal(markerBefore.exists(), true, "the test session marker is present before ending the session");
  await device.call("endLocalGameSessionCallable", { gameId, gameSessionId, trainingSessionId });
  const markerAfter = await adminDb.ref(sessionMarkerPath).get();
  assert.equal(markerAfter.exists(), false, "the trusted session end removes its own active marker");
  await onLocalGameSessionRemoved.run({ data: { before: markerBefore, after: markerAfter },
    params: { studentUid: uid, gameId, sessionId: gameSessionId } });
  const reviewBeforeStatus = await adminDb.ref(`${reviewPath}/status`).get();
  assert.equal(reviewBeforeStatus.val(), "left", `the last disconnected session leaves an offline review record; local=${JSON.stringify((await adminDb.ref(localPath).get()).val())}; review=${JSON.stringify((await adminDb.ref(reviewPath).get()).val())}`);
  await onSavedPlayGameWritten.run({ data: { before: { val: () => "active" }, after: reviewBeforeStatus },
    params: { studentUid: uid, gameId }, time: new Date().toISOString() });
  const indexedReview = (await adminDb.ref(`adminWatchIndex/savedGames/${uid}/${gameId}`).get()).val();
  assert.equal(indexedReview?.moveCount, 1, "Teacher Panel can list an unfinished offline game by its localTrainingGameId");

  const finishedGameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const finishedLocalPath = `users/${uid}/playTraining/localGames/${finishedGameId}`;
  const finishedReviewPath = `liveBoards/${uid}/savedPlayGames/${finishedGameId}`;
  cleanupPaths.add(finishedLocalPath); cleanupPaths.add(finishedReviewPath);
  const finishedSessionId = `gs_${randomUUID()}`;
  const finishedTrainingId = `tos_${randomUUID()}`;
  await device.call("claimLocalGameSessionCallable", { gameId: finishedGameId,
    gameSessionId: finishedSessionId, trainingSessionId: finishedTrainingId });
  const chess = new Chess();
  const startPosition = chess.fen();
  const terminalMoves = [
    { from: "f2", to: "f3" }, { from: "e7", to: "e5" },
    { from: "g2", to: "g4" }, { from: "d8", to: "h4" }
  ].map((move) => {
    const played = chess.move(move);
    return { from: played.from, to: played.to, san: played.san };
  });
  assert.equal(chess.isCheckmate(), true);
  await adminDb.ref(finishedReviewPath).set({ gameId: finishedGameId, status: "finished", finished: true,
    startingFen: startPosition, fen: chess.fen(), moveHistory: terminalMoves, updatedAt: Date.now() });
  const finishedSnapshot = snapshotFor(uid, finishedGameId, finishedSessionId, finishedTrainingId, chess.fen());
  finishedSnapshot.meta.startingFen = startPosition;
  finishedSnapshot.meta.status = "ended";
  finishedSnapshot.gameState = { ...finishedSnapshot.gameState, gameEnded: true, moveHistory: terminalMoves };
  const finishedSave = await device.call("saveLocalGameSnapshotCallable", { gameId: finishedGameId,
    gameSessionId: finishedSessionId, trainingSessionId: finishedTrainingId, snapshot: finishedSnapshot });
  assert.equal((finishedSave.data.record.gameState.moveHistory || []).length, 0,
    "completed review history is stored only in savedPlayGames");
  assert.ok(finishedSave.data.record.meta.retentionCompletedAt,
    "the completion-based retention clock remains verified in local training metadata");
  const finishedBeforeStatus = await adminDb.ref(`${finishedReviewPath}/status`).get();
  await onSavedPlayGameWritten.run({ data: { before: { val: () => "active" }, after: finishedBeforeStatus },
    params: { studentUid: uid, gameId: finishedGameId }, time: new Date().toISOString() });
  const indexedFinished = (await adminDb.ref(`adminWatchIndex/savedGames/${uid}/${finishedGameId}`).get()).val();
  assert.equal(indexedFinished?.finished, true, "Teacher Panel lists the finished canonical review game");
});

testOrSkip("retention deletion and a racing current writer serialize on the same per-game lock", async () => {
  const uid = `local_race_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const gameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const path = `users/${uid}/playTraining/localGames/${gameId}`;
  const fencePath = `retentionFences/localGames/${uid}/${gameId}`;
  cleanupPaths.add(path); cleanupPaths.add(fencePath);
  const oldAt = Date.now() - 49 * 60 * 60 * 1000;
  const gs = `gs_${randomUUID()}`; const ts = `tos_${randomUUID()}`;
  const base = snapshotFor(uid, gameId, gs, ts, "old-position");
  base.meta.lastActivityAt = oldAt; base.meta.updatedAt = oldAt; base.sync.updatedAt = oldAt;
  base.sync.gameOwnerUpdatedAt = oldAt; base.sync.trainingOwnerUpdatedAt = oldAt;
  base.activeSessions = { [gs]: { schemaVersion: 1, gameOwnerSessionId: gs, trainingOwnerSessionId: ts,
    startedAt: oldAt, lastActiveAt: oldAt } };
  await adminDb.ref(path).set(base);
  const raceUid = `raceclient_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const email = `${raceUid}@example.test`; const password = "synthetic-only-123";
  await adminAuth.createUser({ uid: raceUid, email, password }); createdUids.push(raceUid);
  const client = await makeDevice(raceUid, email, password);
  // Seed the race user's game and use the ownership ids above in its canonical record.
  const racePath = `users/${raceUid}/playTraining/localGames/${gameId}`;
  const raceFencePath = `retentionFences/localGames/${raceUid}/${gameId}`;
  cleanupPaths.add(racePath); cleanupPaths.add(raceFencePath);
  const raceRecord = { ...base, uid: raceUid };
  await adminDb.ref(racePath).set(raceRecord);
  const save = client.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gs, trainingSessionId: ts,
    snapshot: { ...raceRecord, gameState: { ...raceRecord.gameState, fen: "writer-won" } } });
  const deletion = permanentlyDeleteLocalGame({ database: adminDb, uid: raceUid, gameId, now: Date.now(), deleteEnabled: true });
  const [saveResult, deleteResult] = await Promise.allSettled([save, deletion]);
  const finalRecord = await adminDb.ref(racePath).get();
  const finalFence = await adminDb.ref(raceFencePath).get();
  if (!finalRecord.exists()) {
    assert.equal(finalFence.val()?.status, "deleted", "a committed cleanup leaves a permanent anti-recreation fence");
    assert.ok(saveResult.status === "rejected" || deleteResult.status === "fulfilled");
  } else {
    assert.ok(Number(finalRecord.val().meta.lastActivityAt) >= oldAt);
    assert.equal(finalFence.exists(), false, "a writer that wins first makes the game ineligible and cleanup releases its fence");
  }
});
