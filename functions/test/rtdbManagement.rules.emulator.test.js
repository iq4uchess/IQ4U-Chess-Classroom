import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase as getAdminDatabase } from "firebase-admin/database";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectDatabaseEmulator, get as clientGet, getDatabase, ref, remove, set, update } from "firebase/database";
import { randomUUID } from "node:crypto";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing RTDB Rules tests outside explicit demo project ${PROJECT}.`);
}

let adminApp;
let adminAuth;
let adminDb;
const cleanupPaths = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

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
  await Promise.all(cleanupPaths.map((path) => adminDb.ref(path).remove().catch(() => {})));
  if (adminApp) await deleteAdminApp(adminApp);
});

testOrSkip("emulator-loaded RTDB Rules allow a known client write and deny protected writes and resurrection", {}, async () => {
  const uid = `rules_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const email = `${uid}@example.test`;
  const password = "synthetic-rules-test-123";
  await adminAuth.createUser({ uid, email, password });
  cleanupPaths.push(`presence/${uid}`, `liveBoards/${uid}/savedPlayGames/rules_game`,
    `liveBoards/${uid}/savedPlayGames/locked_game`, `liveBoards/${uid}/savedPlay`, `managementDeletedPlayGames/${uid}/rules_game`,
    `retentionFences/savedPlayGames/${uid}/fenced_game`, `retentionFences/savedPlayGames/${uid}/fenced_snapshot`,
    `retentionFences/localGames/${uid}/fenced_local`,
    `users/${uid}/playTraining/localGames/fenced_local`, `users/${uid}/playTraining/localGames/session_probe`,
    "expiryQueue/rules_probe",
    `authorization/users/${uid}`);
  await adminDb.ref(`managementDeletedPlayGames/${uid}/rules_game`).set({ status: "deleted", operationKey: "test-only" });
  await adminDb.ref(`retentionFences/savedPlayGames/${uid}/fenced_game`).set({ status: "deleted" });
  await adminDb.ref(`retentionFences/savedPlayGames/${uid}/fenced_snapshot`).set({ status: "deleted" });
  await adminDb.ref(`liveBoards/${uid}/savedPlayGames/locked_game`).set({ gameId: "locked_game", status: "finished",
    finished: true, updatedAt: Date.now(), retentionSchemaVersion: 1, retentionLifecycleAt: Date.now(), retentionBytes: 200 });
  await adminDb.ref(`liveBoards/${uid}/savedPlay`).set({ gameId: "locked_game", status: "finished",
    finished: true, updatedAt: Date.now(), retentionSchemaVersion: 1, retentionLifecycleAt: Date.now(), retentionBytes: 200 });
  await adminDb.ref(`retentionFences/localGames/${uid}/fenced_local`).set({ status: "deleted" });
  await adminDb.ref(`users/${uid}/playTraining/localGames/session_probe`).set({
    uid, meta: { kind: "local", gameId: "session_probe", status: "active", updatedAt: Date.now() },
    gameState: { moveHistory: [] }
  });
  await adminDb.ref("expiryQueue/rules_probe").set({ schemaVersion: 1, category: "playInvites", identity: "probe",
    expiresAt: Date.now(), generation: "test-generation", phase: "retention" });

  const clientApp = initializeClientApp({
    apiKey: "demo-api-key",
    authDomain: `${PROJECT}.firebaseapp.com`,
    databaseURL: `https://${NAMESPACE}.firebaseio.com`,
    projectId: PROJECT
  }, `rules-client-${uid}`);
  const clientAuth = getAuth(clientApp);
  const clientDb = getDatabase(clientApp);
  connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(clientDb, "127.0.0.1", 9000);
  try {
    await signInWithEmailAndPassword(clientAuth, email, password);
    const presenceRef = ref(clientDb, `presence/${uid}`);
    await set(presenceRef, { online: true, rulesProbe: true });
    assert.equal((await clientGet(presenceRef)).val().rulesProbe, true, "a known allowed client write succeeds");

    await assert.rejects(set(ref(clientDb, "managementAudit/rules-probe"), { payload: "denied" }),
      (error) => error.code === "PERMISSION_DENIED");
    await assert.rejects(set(ref(clientDb, "serverSecrets/rules-probe"), { token: "denied" }),
      (error) => error.code === "PERMISSION_DENIED");
    await assert.rejects(clientGet(ref(clientDb, "expiryQueue/rules_probe")),
      (error) => /permission/i.test(String(error?.message || error?.code)), "clients cannot read the expiry queue");
    await assert.rejects(set(ref(clientDb, "expiryQueue/client_probe"), { expiresAt: Date.now() }),
      (error) => error.code === "PERMISSION_DENIED", "clients cannot insert or alter expiry queue entries");
    await assert.rejects(set(ref(clientDb, `liveBoards/${uid}/savedPlayGames/rules_game`), {
      gameId: "rules_game", finished: true, status: "finished"
    }), (error) => error.code === "PERMISSION_DENIED", "a deleted archive cannot be recreated by an authenticated client");
    await assert.rejects(set(ref(clientDb, `liveBoards/${uid}/savedPlayGames/fenced_game`), {
      gameId: "fenced_game", finished: true, status: "finished"
    }), (error) => error.code === "PERMISSION_DENIED", "a retention-fenced saved game cannot be recreated");
    await assert.rejects(set(ref(clientDb, `liveBoards/${uid}/savedPlay`), {
      gameId: "fenced_snapshot", finished: true, status: "finished"
    }), (error) => error.code === "PERMISSION_DENIED", "a savedPlay resume snapshot cannot recreate a retention-fenced game");
    await assert.rejects(update(ref(clientDb, `liveBoards/${uid}/savedPlay`), { fen: "client-rewrite" }),
      (error) => error.code === "PERMISSION_DENIED", "a lifecycle-stamped savedPlay snapshot is frozen for safe bounded cleanup");
    await assert.rejects(set(ref(clientDb, `liveBoards/${uid}/savedPlayGames/locked_game/scoresByPly/99`), {
      turnKey: "late", completedAt: Date.now(), winningAccuracyCpl: 0
    }), (error) => error.code === "PERMISSION_DENIED", "a lifecycle-stamped saved game cannot grow through its nested score writer");
    await assert.rejects(set(ref(clientDb, `users/${uid}/playTraining/localGames/fenced_local`), { meta: { status: "ended" } }),
      (error) => error.code === "PERMISSION_DENIED", "a retention-fenced local game cannot be rewritten");
    const localPath = `users/${uid}/playTraining/localGames/session_probe`;
    await assert.rejects(set(ref(clientDb, `${localPath}/meta/status`), "ended"),
      (error) => error.code === "PERMISSION_DENIED", "an old client without an active-session marker cannot update a historical local game");
    const sessionPath = `${localPath}/activeSessions/test_session`;
    await assert.rejects(set(ref(clientDb, sessionPath), { startedAt: Date.now(), lastActiveAt: Date.now() }),
      (error) => error.code === "PERMISSION_DENIED", "clients cannot forge or renew session ownership markers");
    const connectionId = `${uid}_connection`;
    const connectionPath = `${localPath}/activeSessions/${connectionId}`;
    await adminDb.ref(`${localPath}/sync/gameOwnerSessionId`).set(connectionId);
    await adminDb.ref(connectionPath).set({ schemaVersion: 1, gameOwnerSessionId: connectionId,
      trainingOwnerSessionId: "training_session", startedAt: Date.now(), lastActiveAt: Date.now() });
    const otherConnectionId = `${uid}_other_connection`;
    const otherConnectionPath = `${localPath}/activeSessions/${otherConnectionId}`;
    await adminDb.ref(otherConnectionPath).set({ schemaVersion: 1, gameOwnerSessionId: otherConnectionId,
      trainingOwnerSessionId: "other_training_session", startedAt: Date.now(), lastActiveAt: Date.now() });
    await remove(ref(clientDb, connectionPath));
    assert.equal((await adminDb.ref(connectionPath).get()).exists(), false,
      "a connection may remove only its own server-created disconnect marker");
    assert.equal((await adminDb.ref(otherConnectionPath).get()).exists(), true,
      "removing one connection path preserves the separate valid marker");
    await assert.rejects(set(ref(clientDb, `${localPath}/meta/status`), "active"),
      (error) => error.code === "PERMISSION_DENIED", "all local-game mutations must use the ownership-checked callable");
    await assert.rejects(update(ref(clientDb, localPath), { "meta/lastActivityAt": Date.now() }),
      (error) => error.code === "PERMISSION_DENIED", "partial updates cannot inherit an active marker to bypass ownership checks");
    await assert.rejects(set(ref(clientDb, localPath), { uid, meta: { kind: "local", gameId: "session_probe" } }),
      (error) => error.code === "PERMISSION_DENIED", "partial or full legacy writes remain denied even if a marker exists");
    await assert.rejects(set(ref(clientDb, `users/${uid}/playTraining/index`), { currentLocalGameId: "session_probe" }),
      (error) => error.code === "PERMISSION_DENIED", "stale tabs cannot rewrite the derived resume pointer");
    await assert.rejects(set(ref(clientDb, `playInvites/${uid}`), { status: "pending" }),
      (error) => error.code === "PERMISSION_DENIED", "invitation writes stay server-only");
    await assert.rejects(set(ref(clientDb, `challenges/${uid}/sender`), { status: "pending" }),
      (error) => error.code === "PERMISSION_DENIED", "challenge writes stay server-only");
    await assert.rejects(set(ref(clientDb, `boardAnnotations/rooms/room_${uid}`), { updatedAt: Date.now() }),
      (error) => error.code === "PERMISSION_DENIED", "annotation writes stay server-only");
    await assert.rejects(clientGet(ref(clientDb, `studentLearningRecords/${uid}/games/game`)),
      (error) => /permission/i.test(String(error?.message || error?.code)),
      "obsolete permanent gameplay archives are no longer part of the allowed student data schema");
  } finally {
    await signOut(clientAuth).catch(() => {});
    await deleteClientApp(clientApp);
    await adminAuth.deleteUser(uid).catch(() => {});
  }
});
