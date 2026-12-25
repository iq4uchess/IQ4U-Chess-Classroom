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
  claimLocalGameSession, claimLocalGameSessionCallable, saveLocalGameSnapshotCallable, endLocalGameSessionCallable,
  finalizePreviousPlayGameCallable,
  finalizePreviousPlayGame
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
  endLocalGameSessionCallable,
  finalizePreviousPlayGameCallable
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

function deterministicHistory(plies) {
  const chess = new Chess();
  const sequence = ["Nf3", "Nf6", "Ng1", "Ng8"];
  const moveHistory = [];
  for (let index = 0; index < plies; index += 1) {
    const move = chess.move(sequence[index % sequence.length]);
    moveHistory.push({ san: move.san, from: move.from, to: move.to,
      promotion: move.promotion || null, before: move.before, fen: move.after });
  }
  return { startingFen: new Chess().fen(), fen: chess.fen(), moveHistory };
}

function localRecord({ uid, gameId, gameSessionId, trainingSessionId, plies, now = Date.now() }) {
  const game = deterministicHistory(plies);
  return { uid,
    meta: { kind: "local", gameId, status: "active", startingFen: game.startingFen,
      createdAt: now - 1_000, updatedAt: now, lastActivityAt: now, retentionSchemaVersion: 1,
      retentionGeneration: `lg_${now}_${randomUUID().replaceAll("-", "").slice(0, 12)}` },
    gameState: { fen: game.fen, moveHistory: game.moveHistory, gameEnded: false },
    training: { config: { enabled: true, trainingColor: "white" }, completedTurns: {
      [`decision_${plies}`]: { ply: plies - 1, studentColor: "white", decision: { winningAccuracyCpl: 0 } } } },
    sync: { gameOwnerSessionId: gameSessionId, trainingOwnerSessionId: trainingSessionId,
      gameRevision: plies, trainingRevision: 1, updatedAt: now },
    activeSessions: { [gameSessionId]: { schemaVersion: 1, gameOwnerSessionId: gameSessionId,
      trainingOwnerSessionId: trainingSessionId, startedAt: now - 1_000, lastActiveAt: now } } };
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
  const claim = await first.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsA, trainingSessionId: tsA,
    intent: "new-game", expectedPreviousGameId: null });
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
  assert.equal((await adminDb.ref(`users/${uid}/playTraining/index/currentLocalGameId`).get()).val(), gameId,
    "a rejected resume leaves the current-game pointer in place");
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
  const resumedClaim = await resumed.call("claimLocalGameSessionCallable", { gameId, gameSessionId: gsC, trainingSessionId: tsC,
    intent: "resume" });
  assert.equal(resumedClaim.data.record.sync.gameOwnerSessionId, gsC,
    "a resume can recover ownership after the previous server-owned session marker is released");
  await resumed.call("saveLocalGameSnapshotCallable", { gameId, gameSessionId: gsC, trainingSessionId: tsC,
    snapshot: snapshotFor(uid, gameId, gsC, tsC, "legitimate-resume") });
  const resumedRecord = (await adminDb.ref(path).get()).val();
  assert.equal(resumedRecord.training.completedTurns.turn_1.turnKey, "turn_1",
    "resume preserves the completed educational turn in the canonical record");
});

testOrSkip("stale compact-review claims and delayed writers cannot change any active game at the 12/29/30/31/54/100-ply boundaries", async () => {
  const uid = `local_stale_boundary_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const device = await makeDevice(uid, email, password);
  const root = `users/${uid}/playTraining`;
  cleanupPaths.add(`users/${uid}`);
  cleanupPaths.add(`liveBoards/${uid}/savedPlayGames`);
  cleanupPaths.add(`retentionFences/localGames/${uid}`);
  cleanupPaths.add(`retentionFences/savedPlayGames/${uid}`);
  cleanupPaths.add("expiryQueue");

  for (const plies of [12, 29, 30, 31, 54, 100]) {
    const now = Date.now();
    const oldId = `ltg_review_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const activeId = `ltg_active_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const activeGameSessionId = `gs_${randomUUID()}`;
    const activeTrainingSessionId = `tos_${randomUUID()}`;
    const active = localRecord({ uid, gameId: activeId, gameSessionId: activeGameSessionId,
      trainingSessionId: activeTrainingSessionId, plies, now });
    const oldGame = deterministicHistory(30);
    const oldReview = { gameId: oldId, uid, status: "left", finished: false, retentionSchemaVersion: 2,
      startingFen: oldGame.startingFen, fen: oldGame.fen, moves: oldGame.moveHistory.map((move) => move.san).join(" "),
      legalPlies: 30, retentionLifecycleAt: now - 1000, expiresAt: now + 48 * 60 * 60 * 1000,
      retentionGeneration: `sg_${now}_legacy${plies}` };
    const expiryPath = `expiryQueue/probe_${uid}_${plies}`;
    const indexPath = `${root}/index`;
    const activePath = `${root}/localGames/${activeId}`;
    const oldPath = `${root}/localGames/${oldId}`;
    const oldReviewPath = `liveBoards/${uid}/savedPlayGames/${oldId}`;
    cleanupPaths.add(activePath); cleanupPaths.add(oldPath); cleanupPaths.add(oldReviewPath);
    cleanupPaths.add(indexPath); cleanupPaths.add(expiryPath);
    await adminDb.ref(activePath).set(active);
    await adminDb.ref(oldReviewPath).set(oldReview);
    await adminDb.ref(indexPath).set({ currentLocalGameId: activeId,
      currentLocalGameGeneration: active.meta.retentionGeneration, updatedAt: now });
    await adminDb.ref(expiryPath).set({ kind: "sentinel", gameId: activeId, updatedAt: now });
    assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${oldId}`).get()).exists(), false,
      "legacy compact review starts without a local-game fence");

    const before = {
      active: (await adminDb.ref(activePath).get()).val(),
      index: (await adminDb.ref(indexPath).get()).val(),
      queue: (await adminDb.ref(expiryPath).get()).val(),
      review: (await adminDb.ref(oldReviewPath).get()).val()
    };
    const staleSession = `gs_stale_${randomUUID()}`;
    const staleTraining = `tos_stale_${randomUUID()}`;
    await assert.rejects(device.call("claimLocalGameSessionCallable", { gameId: oldId,
      gameSessionId: staleSession, trainingSessionId: staleTraining, intent: "takeover", takeover: true }),
    /review-only|retired/i, `a ${plies}-ply active game must reject claims for a compact predecessor`);

    assert.deepEqual((await adminDb.ref(activePath).get()).val(), before.active,
      `${plies}-ply current position, notation, scores, sessions and activity timestamps stay byte-for-byte unchanged`);
    assert.deepEqual((await adminDb.ref(indexPath).get()).val(), before.index, "the current-game identity does not rewind");
    assert.deepEqual((await adminDb.ref(expiryPath).get()).val(), before.queue, "the current expiry queue is unchanged");
    assert.deepEqual((await adminDb.ref(oldReviewPath).get()).val(), before.review, "the historical review is unchanged");
    assert.equal((await adminDb.ref(oldPath).get()).exists(), false, "the compact game is never recreated under localGames");
    assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${oldId}/status`).get()).val(), "deleted",
      "a legacy compact review receives a permanent local-ID fence");

    const staleSnapshot = snapshotFor(uid, oldId, staleSession, staleTraining, "stale-position");
    await assert.rejects(device.call("saveLocalGameSnapshotCallable", { gameId: oldId,
      gameSessionId: staleSession, trainingSessionId: staleTraining, snapshot: staleSnapshot }));
    assert.deepEqual((await adminDb.ref(activePath).get()).val(), before.active,
      "a delayed old save cannot alter the active game's ownership or data");
    assert.deepEqual((await adminDb.ref(indexPath).get()).val(), before.index);
  }
});

testOrSkip("explicit New Game validates previous identity, owner and generation at every retention boundary", async () => {
  const uid = `local_newgame_boundary_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const device = await makeDevice(uid, email, password);
  cleanupPaths.add(`users/${uid}`); cleanupPaths.add(`liveBoards/${uid}`);
  cleanupPaths.add(`retentionFences/localGames/${uid}`); cleanupPaths.add(`retentionFences/savedPlayGames/${uid}`);
  cleanupPaths.add(`adminWatchIndex/savedGames/${uid}`); cleanupPaths.add(`managementDirectory/savedPlayGames/${uid}`);
  cleanupPaths.add("expiryQueue");

  for (const plies of [12, 29, 30, 31, 54, 100]) {
    const now = Date.now();
    const previousId = `ltg_prev_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const nextId = `ltg_next_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    const previousGameSessionId = `gs_${randomUUID()}`;
    const previousTrainingSessionId = `tos_${randomUUID()}`;
    const previous = localRecord({ uid, gameId: previousId, gameSessionId: previousGameSessionId,
      trainingSessionId: previousTrainingSessionId, plies, now });
    const previousPath = `users/${uid}/playTraining/localGames/${previousId}`;
    const indexPath = `users/${uid}/playTraining/index`;
    const expiryPath = `expiryQueue/probe_new_${uid}_${plies}`;
    cleanupPaths.add(previousPath); cleanupPaths.add(`users/${uid}/playTraining/localGames/${nextId}`);
    cleanupPaths.add(indexPath); cleanupPaths.add(expiryPath);
    await adminDb.ref(previousPath).set(previous);
    await adminDb.ref(indexPath).set({ currentLocalGameId: previousId,
      currentLocalGameGeneration: previous.meta.retentionGeneration, updatedAt: now });
    await adminDb.ref(expiryPath).set({ kind: "sentinel", gameId: previousId, updatedAt: now });

    const before = { previous: (await adminDb.ref(previousPath).get()).val(),
      index: (await adminDb.ref(indexPath).get()).val(), queue: (await adminDb.ref(expiryPath).get()).val() };
    await assert.rejects(device.call("claimLocalGameSessionCallable", { gameId: nextId,
      gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, intent: "new-game",
      expectedPreviousGameId: previousId, previousGameSessionId, previousTrainingSessionId,
      expectedPreviousGeneration: "stale-generation" }), /generation changed/i,
    "wrong generation is rejected before any finalization or queue mutation");
    assert.deepEqual((await adminDb.ref(previousPath).get()).val(), before.previous);
    assert.deepEqual((await adminDb.ref(indexPath).get()).val(), before.index);
    assert.deepEqual((await adminDb.ref(expiryPath).get()).val(), before.queue);
    assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${nextId}`).get()).exists(), false);

    const created = await device.call("claimLocalGameSessionCallable", { gameId: nextId,
      gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, intent: "new-game",
      expectedPreviousGameId: previousId, previousGameSessionId, previousTrainingSessionId,
      expectedPreviousGeneration: previous.meta.retentionGeneration });
    assert.equal(created.data.gameId, nextId);
    assert.equal((await adminDb.ref(`${indexPath}/currentLocalGameId`).get()).val(), nextId);
    assert.equal((await adminDb.ref(previousPath).get()).exists(), false);
    if (plies < 30) {
      assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${previousId}/status`).get()).val(), "deleted");
      assert.equal((await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${previousId}`).get()).exists(), false);
    } else {
      const review = (await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${previousId}`).get()).val();
      assert.equal(review?.status, "left");
      assert.equal(review?.legalPlies, plies);
      assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${previousId}/status`).get()).val(), "review-only");
      assert.ok(Number(review?.expiresAt) >= now + 48 * 60 * 60 * 1000 - 1000);
      assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${previousId}`).get()).exists(), false);
    }
  }
});

testOrSkip("simultaneous New Game claims serialize and only the winning current generation can replace the active game", async () => {
  const uid = `local_newgame_race_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const device = await makeDevice(uid, email, password);
  cleanupPaths.add(`users/${uid}`); cleanupPaths.add(`liveBoards/${uid}`);
  cleanupPaths.add(`retentionFences/localGames/${uid}`); cleanupPaths.add(`retentionFences/savedPlayGames/${uid}`);
  cleanupPaths.add(`adminWatchIndex/savedGames/${uid}`); cleanupPaths.add(`managementDirectory/savedPlayGames/${uid}`);
  cleanupPaths.add("expiryQueue");
  const previousId = `ltg_race_prev_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const previousGameSessionId = `gs_${randomUUID()}`;
  const previousTrainingSessionId = `tos_${randomUUID()}`;
  const previous = localRecord({ uid, gameId: previousId, gameSessionId: previousGameSessionId,
    trainingSessionId: previousTrainingSessionId, plies: 31 });
  const previousPath = `users/${uid}/playTraining/localGames/${previousId}`;
  cleanupPaths.add(previousPath);
  await adminDb.ref(previousPath).set(previous);
  await adminDb.ref(`users/${uid}/playTraining/index`).set({ currentLocalGameId: previousId,
    currentLocalGameGeneration: previous.meta.retentionGeneration });
  const requests = [0, 1].map((index) => device.call("claimLocalGameSessionCallable", {
    gameId: `ltg_race_next_${index}_${randomUUID().replaceAll("-", "").slice(0, 10)}`,
    gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, intent: "new-game",
    expectedPreviousGameId: previousId, previousGameSessionId, previousTrainingSessionId,
    expectedPreviousGeneration: previous.meta.retentionGeneration
  }));
  const results = await Promise.allSettled(requests);
  const winners = results.filter((result) => result.status === "fulfilled");
  assert.equal(winners.length, 1, "only one contender can change the current game pointer");
  const currentId = (await adminDb.ref(`users/${uid}/playTraining/index/currentLocalGameId`).get()).val();
  assert.match(currentId, /^ltg_race_next_/);
  assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${currentId}`).get()).exists(), true);
  assert.equal((await adminDb.ref(previousPath).get()).exists(), false,
    "the exact previously current, owner- and generation-validated game is the only finalized record");
  const loser = results.find((result) => result.status === "rejected");
  assert.match(String(loser.reason?.message || loser.reason), /updat|changed|retry/i);
});

testOrSkip("legacy clients cannot replace or finalize the current game without explicit owner intent", async () => {
  const uid = `local_legacy_client_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-only-123";
  await adminAuth.createUser({ uid, email, password });
  createdUids.push(uid);
  const device = await makeDevice(uid, email, password);
  const currentId = `ltg_legacy_active_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const currentGameSessionId = `gs_${randomUUID()}`;
  const currentTrainingSessionId = `tos_${randomUUID()}`;
  const active = localRecord({ uid, gameId: currentId, gameSessionId: currentGameSessionId,
    trainingSessionId: currentTrainingSessionId, plies: 31 });
  const activePath = `users/${uid}/playTraining/localGames/${currentId}`;
  const indexPath = `users/${uid}/playTraining/index`;
  const expiryPath = `expiryQueue/probe_legacy_${uid}`;
  const nextId = `ltg_legacy_new_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  cleanupPaths.add(`users/${uid}`); cleanupPaths.add(`liveBoards/${uid}`);
  cleanupPaths.add(`retentionFences/localGames/${uid}`); cleanupPaths.add("expiryQueue");
  await adminDb.ref(activePath).set(active);
  await adminDb.ref(indexPath).set({ currentLocalGameId: currentId,
    currentLocalGameGeneration: active.meta.retentionGeneration, updatedAt: Date.now() });
  await adminDb.ref(expiryPath).set({ kind: "sentinel", gameId: currentId, updatedAt: Date.now() });
  const before = {
    active: (await adminDb.ref(activePath).get()).val(),
    index: (await adminDb.ref(indexPath).get()).val(),
    queue: (await adminDb.ref(expiryPath).get()).val()
  };

  await assert.rejects(device.call("claimLocalGameSessionCallable", {
    gameId: nextId,
    gameSessionId: `gs_${randomUUID()}`,
    trainingSessionId: `tos_${randomUUID()}`,
    takeover: false
  }), /no longer current|start a new game/i,
  "an older client without intent cannot implicitly replace an existing current game");
  await assert.rejects(device.call("finalizePreviousPlayGameCallable", {
    gameId: currentId,
    reason: "new-game-started"
  }), /current owner and generation validation/i,
  "an older client without owner/session generation fields cannot finalize the active game");
  await assert.rejects(device.call("finalizePreviousPlayGameCallable", {
    gameId: currentId,
    reason: "completed"
  }), /verified finished game/i,
  "an older completion request cannot finalize an active game that has not ended");

  assert.deepEqual((await adminDb.ref(activePath).get()).val(), before.active,
    "legacy requests leave position, notation, scores, owner sessions and activity timestamps unchanged");
  assert.deepEqual((await adminDb.ref(indexPath).get()).val(), before.index,
    "legacy requests leave the current-game pointer and generation unchanged");
  assert.deepEqual((await adminDb.ref(expiryPath).get()).val(), before.queue,
    "legacy requests leave the expiry queue unchanged");
  assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${nextId}`).get()).exists(), false,
    "legacy resume does not create a replacement game under a new identity");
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
  cleanupPaths.add(`users/${uid}/playTraining/index`);
  await adminDb.ref(`users/${uid}/playTraining/index`).set({ currentLocalGameId: expiredGameId });
  await assert.rejects(claimLocalGameSession({ database: adminDb, uid, gameId: expiredGameId,
    gameSessionId: `gs_${randomUUID()}`, trainingSessionId: `tos_${randomUUID()}`, takeover: true,
    now: migrationAt + 48 * 60 * 60 * 1000 }), /expired/i);
});

testOrSkip("retention emergency switch preserves a short LEFT local game before immediate deletion", async () => {
  const studentUid = `local_emergency_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const gameId = `ltg_emergency_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const now = Date.now();
  const localPath = `users/${studentUid}/playTraining/localGames/${gameId}`;
  const switchPath = "retentionConfig/emergencyDisableDeletion";
  cleanupPaths.add(localPath);
  cleanupPaths.add(switchPath);
  cleanupPaths.add(`retentionLocks/localGames/${studentUid}/${gameId}`);
  cleanupPaths.add(`retentionFences/savedPlayGames/${studentUid}/${gameId}`);
  cleanupPaths.add(`retentionFences/localGames/${studentUid}/${gameId}`);
  await adminDb.ref(localPath).set({ uid: studentUid,
    meta: { kind: "local", gameId, status: "active", createdAt: now - 60_000, lastActivityAt: now - 1_000 },
    gameState: { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moveHistory: [] },
    training: {}, sync: {} });
  await adminDb.ref(switchPath).set(true);

  const result = await finalizePreviousPlayGame({ database: adminDb, uid: studentUid, gameId, reason: "explicit-leave", now });
  assert.deepEqual({ ok: result.ok, action: result.action, legalPlies: result.legalPlies, reason: result.reason },
    { ok: false, action: "preserved-emergency-disable", legalPlies: 0, reason: "retention-emergency-disable" });
  assert.equal((await adminDb.ref(localPath).get()).exists(), true,
    "the active canonical local game remains available for resume after the switch is cleared");
  assert.equal((await adminDb.ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).get()).exists(), false,
    "the emergency switch does not write a permanent deletion fence");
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
  await device.call("claimLocalGameSessionCallable", { gameId, gameSessionId, trainingSessionId,
    intent: "new-game", expectedPreviousGameId: null });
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
  assert.equal(reviewBeforeStatus.val(), "active", `disconnecting a session preserves active resumability; local=${JSON.stringify((await adminDb.ref(localPath).get()).val())}; review=${JSON.stringify((await adminDb.ref(reviewPath).get()).val())}`);
  await onSavedPlayGameWritten.run({ data: { before: { val: () => "active" }, after: reviewBeforeStatus },
    params: { studentUid: uid, gameId }, time: new Date().toISOString() });
  const indexedReview = (await adminDb.ref(`adminWatchIndex/savedGames/${uid}/${gameId}`).get()).val();
  assert.equal(indexedReview?.moveCount, 1, "Teacher Panel can still list the active resumable offline game by its localTrainingGameId");

  await device.call("claimLocalGameSessionCallable", { gameId, gameSessionId, trainingSessionId, intent: "resume" });
  const previousGeneration = (await adminDb.ref(`${localPath}/meta/retentionGeneration`).get()).val();
  const finishedGameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const finishedLocalPath = `users/${uid}/playTraining/localGames/${finishedGameId}`;
  const finishedReviewPath = `liveBoards/${uid}/savedPlayGames/${finishedGameId}`;
  cleanupPaths.add(finishedLocalPath); cleanupPaths.add(finishedReviewPath);
  const finishedSessionId = `gs_${randomUUID()}`;
  const finishedTrainingId = `tos_${randomUUID()}`;
  await device.call("claimLocalGameSessionCallable", { gameId: finishedGameId,
    gameSessionId: finishedSessionId, trainingSessionId: finishedTrainingId, intent: "new-game",
    expectedPreviousGameId: gameId, previousGameSessionId: gameSessionId,
    previousTrainingSessionId: trainingSessionId, expectedPreviousGeneration: previousGeneration });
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
