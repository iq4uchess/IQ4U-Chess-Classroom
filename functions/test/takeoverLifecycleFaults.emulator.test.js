import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase as getAdminDatabase } from "firebase-admin/database";
import { Chess } from "chess.js";
import {
  claimLocalGameSessionCallable,
  saveLocalGameSnapshotCallable,
  finalizePreviousPlayGameCallable
} from "../src/localGameSessions.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing takeover lifecycle fault tests outside ${PROJECT}.`);
}

let adminApp;
let adminAuth;
let adminDb;
const createdUids = [];
const testOrSkip = (name, fn) => test(name, { skip: !enabled }, fn);

const makeCtx = (uid) => ({
  auth: { uid, token: { auth_time: Math.floor(Date.now() / 1000) } }
});

async function createStudent(label) {
  const uid = `tlf_${label}_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const email = `${uid}@example.test`;
  const pw = `TlfPass_${randomUUID().slice(0, 12)}!`;
  await adminAuth.createUser({ uid, email, password: pw });
  createdUids.push(uid);
  await adminDb.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    accountLifecycleVersion: 0,
    revokedAfterAuthTimeSeconds: 0,
    roles: { student: true },
    accountType: "registeredUser"
  });
  return uid;
}

function buildMoveHistory(sans = ["e4", "e5", "Nf3", "Nc6"]) {
  const chess = new Chess();
  const startingFen = chess.fen();
  const moveHistory = sans.map((san) => {
    const m = chess.move(san);
    assert.ok(m, `Invalid move ${san}`);
    return { san: m.san, from: m.from, to: m.to, promotion: m.promotion || null, before: m.before, fen: m.after };
  });
  return { startingFen, fen: chess.fen(), moveHistory, moves: sans.join(" ") };
}

async function seedActiveGame(uid, gameId, gameSessionId, trainingSessionId, sans = ["e4", "e5"]) {
  const hist = buildMoveHistory(sans);
  const now = Date.now();
  const claimed = await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: {
      gameId,
      gameSessionId,
      trainingSessionId,
      intent: "new-game",
      expectedPreviousGameId: null
    }
  });
  assert.equal(claimed.ok, true);
  const snapshot = {
    uid,
    meta: { kind: "local", gameId, status: "active", startingFen: hist.startingFen,
      createdAt: now, updatedAt: now, lastActivityAt: now, retentionSchemaVersion: 1, retentionBytes: 256 },
    gameState: { fen: hist.fen, moveHistory: hist.moveHistory, orientation: "white", aiMode: "none", gameEnded: false },
    training: { config: { enabled: true, level: 3 },
      session: { ownerSessionId: trainingSessionId, ownerUpdatedAt: now, revision: 1 },
      state: { game: { kind: "local", gameId }, phase: "idle", updatedAt: now, revision: 1 } },
    sync: { gameRevision: 1, trainingRevision: 1, gameOwnerSessionId: gameSessionId,
      trainingOwnerSessionId: trainingSessionId, gameOwnerUpdatedAt: now, trainingOwnerUpdatedAt: now, updatedAt: now }
  };
  snapshot.meta.retentionBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  const saved = await saveLocalGameSnapshotCallable.run({
    ...makeCtx(uid),
    data: { gameId, gameSessionId, trainingSessionId, snapshot }
  });
  assert.equal(saved.ok, true);
  const generation = (await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}/meta/retentionGeneration`).get()).val();
  return { ...hist, generation };
}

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
  await Promise.all(createdUids.map(async (uid) => {
    await Promise.all([
      adminDb.ref(`users/${uid}`).remove().catch(() => {}),
      adminDb.ref(`liveBoards/${uid}`).remove().catch(() => {}),
      adminDb.ref(`authorization/users/${uid}`).remove().catch(() => {}),
      adminDb.ref(`retentionFences/localGames/${uid}`).remove().catch(() => {}),
      adminDb.ref(`retentionFences/savedPlayGames/${uid}`).remove().catch(() => {})
    ]);
    await adminAuth.deleteUser(uid).catch(() => {});
  }));
  adminDb?.goOffline();
  if (adminApp) await deleteAdminApp(adminApp);
});

testOrSkip("Case B: active local game with stale saved status=left and NO fence resumes on Take Over without fencing", async () => {
  const uid = await createStudent("case_b");
  const gameId = `ltg_case_b_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_b_1_session_01", "ts_b_1_session_01");

  // Simulate non-atomic stale saved record left over without any deletion fence.
  await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).set({
    gameId, fen: hist.fen, startingFen: hist.startingFen, moves: hist.moves,
    moveCount: hist.moveHistory.length, status: "left", finished: false, updatedAt: Date.now()
  });

  const takeover = await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: { gameId, gameSessionId: "gs_b_2_session_01", trainingSessionId: "ts_b_2_session_01", intent: "takeover", takeover: true }
  });
  assert.equal(takeover.ok, true);
  assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${gameId}`).get()).exists(), false);
  const local = (await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}`).get()).val();
  assert.equal(local.meta.status, "active");
  assert.equal(local.sync.gameOwnerSessionId, "gs_b_2_session_01");
  assert.equal(local.gameState.fen, hist.fen);
});

testOrSkip("Case C: exact previously affected state (active local + saved left + review-only-game-id fence) stays blocked by authoritative fence", async () => {
  const uid = await createStudent("case_c");
  const gameId = `ltg_case_c_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_c_1_session_01", "ts_c_1_session_01");

  await Promise.all([
    adminDb.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).set({
      gameId, fen: hist.fen, startingFen: hist.startingFen, moves: hist.moves,
      moveCount: hist.moveHistory.length, status: "left", finished: false, updatedAt: Date.now()
    }),
    adminDb.ref(`retentionFences/localGames/${uid}/${gameId}`).set({
      status: "deleted", deletedAt: Date.now(), reason: "review-only-game-id", sourceRetentionGeneration: null
    })
  ]);

  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId, gameSessionId: "gs_c_2_session_01", trainingSessionId: "ts_c_2_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only/i
  );
  const fence = (await adminDb.ref(`retentionFences/localGames/${uid}/${gameId}`).get()).val();
  assert.equal(fence?.status, "deleted");
  assert.equal(fence?.reason, "review-only-game-id");
});

testOrSkip("Case D: genuine New Game retirement fence stays permanently blocked", async () => {
  const uid = await createStudent("case_d");
  const oldId = `ltg_case_d_old_${randomUUID().slice(0, 8)}`;
  const newId = `ltg_case_d_new_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, oldId, "gs_d_1_session_01", "ts_d_1_session_01");

  await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: {
      gameId: newId, gameSessionId: "gs_d_2_session_01", trainingSessionId: "ts_d_2_session_01",
      intent: "new-game", expectedPreviousGameId: oldId,
      previousGameSessionId: "gs_d_1_session_01", previousTrainingSessionId: "ts_d_1_session_01",
      expectedPreviousGeneration: hist.generation
    }
  });

  assert.equal((await adminDb.ref(`users/${uid}/playTraining/index/currentLocalGameId`).get()).val(), newId);
  assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${oldId}`).get()).exists(), true);
  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId: oldId, gameSessionId: "gs_d_3_session_01", trainingSessionId: "ts_d_3_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only|no longer current/i
  );
});

testOrSkip("Case E & checkmate+failed-finalization: finished savedPlayGames cannot be resurrected even if localGames still says active", async () => {
  const uid = await createStudent("case_e");
  const gameId = `ltg_case_e_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_e_1_session_01", "ts_e_1_session_01", ["f3", "e5", "g4", "Qh4#"]);

  // Simulate checkmate: client persistArchive succeeded (finished: true) while finalization failed.
  await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).set({
    gameId, fen: hist.fen, startingFen: hist.startingFen, moves: hist.moves,
    moveCount: 4, legalPlies: 4, status: "finished", finished: true, updatedAt: Date.now()
  });

  // Confirm localGames still says active BEFORE Take Over.
  assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}/meta/status`).get()).val(), "active");

  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId, gameSessionId: "gs_e_2_session_01", trainingSessionId: "ts_e_2_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only/i
  );
  // Also ensure ended localGames cannot be resumed as active (isolated student).
  const uid2 = await createStudent("case_e2");
  const gameId2 = `ltg_case_e2_${randomUUID().slice(0, 8)}`;
  const hist2 = await seedActiveGame(uid2, gameId2, "gs_e2_1_session_01", "ts_e2_1_session_01", ["e4", "e5"]);
  await adminDb.ref(`users/${uid2}/playTraining/localGames/${gameId2}/meta/status`).set("ended");
  await adminDb.ref(`liveBoards/${uid2}/savedPlayGames/${gameId2}`).set({
    gameId: gameId2, fen: hist2.fen, startingFen: hist2.startingFen, moves: hist2.moves,
    moveCount: 2, status: "left", finished: false, updatedAt: Date.now()
  });
  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid2),
      data: { gameId: gameId2, gameSessionId: "gs_e2_2_session_01", trainingSessionId: "ts_e2_2_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only/i
  );
});

testOrSkip("Fault injection: persistArchive active succeeds + finalization fails leaves game safely resumable", async () => {
  const uid = await createStudent("fault_archive");
  const gameId = `ltg_fa_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_fa_1_session_01", "ts_fa_1_session_01", ["e4", "e5", "Nf3"]);

  await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`).set({
    gameId, fen: hist.fen, startingFen: hist.startingFen, moves: hist.moves,
    moveCount: 3, status: "active", finished: false, updatedAt: Date.now()
  });

  const takeover = await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: { gameId, gameSessionId: "gs_fa_2_session_01", trainingSessionId: "ts_fa_2_session_01", intent: "takeover", takeover: true }
  });
  assert.equal(takeover.ok, true);
  assert.equal((await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}/meta/status`).get()).val(), "active");
});

testOrSkip("Fault injection: duplicate finalization requests are idempotent (response lost retry)", async () => {
  const uid = await createStudent("fault_dup_fin");
  const gameId = `ltg_df_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_df_1_session_01", "ts_df_1_session_01", ["e4", "e5"]);

  const first = await finalizePreviousPlayGameCallable.run({
    ...makeCtx(uid),
    data: {
      gameId, reason: "new-game-started", expectedCurrentGameId: gameId,
      gameSessionId: "gs_df_1_session_01", trainingSessionId: "ts_df_1_session_01", expectedGeneration: hist.generation
    }
  });
  assert.equal(first.ok, true);
  assert.equal(first.action, "deleted-short-left-game");

  // Retry simulating lost response.
  const second = await finalizePreviousPlayGameCallable.run({
    ...makeCtx(uid),
    data: {
      gameId, reason: "new-game-started", expectedCurrentGameId: gameId,
      gameSessionId: "gs_df_1_session_01", trainingSessionId: "ts_df_1_session_01", expectedGeneration: hist.generation
    }
  });
  assert.equal(second.ok, true);
  assert.equal((await adminDb.ref(`retentionFences/localGames/${uid}/${gameId}`).get()).exists(), true);
});

testOrSkip("Fault injection: previous-owner delayed snapshot write after takeover is rejected", async () => {
  const uid = await createStudent("fault_prev_owner");
  const gameId = `ltg_po_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_po_1_session_01", "ts_po_1_session_01", ["e4", "e5"]);

  await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: { gameId, gameSessionId: "gs_po_2_session_01", trainingSessionId: "ts_po_2_session_01", intent: "takeover", takeover: true }
  });

  const now = Date.now();
  const staleSnapshot = {
    uid,
    meta: { kind: "local", gameId, status: "active", startingFen: hist.startingFen,
      createdAt: now, updatedAt: now, lastActivityAt: now, retentionSchemaVersion: 1, retentionBytes: 256 },
    gameState: { fen: hist.fen, moveHistory: hist.moveHistory, orientation: "white", aiMode: "none", gameEnded: false },
    training: { config: { enabled: true, level: 3 },
      session: { ownerSessionId: "ts_po_1_session_01", ownerUpdatedAt: now, revision: 1 },
      state: { game: { kind: "local", gameId }, phase: "idle", updatedAt: now, revision: 1 } },
    sync: { gameRevision: 1, trainingRevision: 1, gameOwnerSessionId: "gs_po_1_session_01",
      trainingOwnerSessionId: "ts_po_1_session_01", gameOwnerUpdatedAt: now, trainingOwnerUpdatedAt: now, updatedAt: now }
  };
  staleSnapshot.meta.retentionBytes = Buffer.byteLength(JSON.stringify(staleSnapshot), "utf8");
  await assert.rejects(
    () => saveLocalGameSnapshotCallable.run({
      ...makeCtx(uid),
      data: { gameId, gameSessionId: "gs_po_1_session_01", trainingSessionId: "ts_po_1_session_01", snapshot: staleSnapshot }
    }),
    /owner|permission|failed-precondition/i
  );
  const local = (await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}`).get()).val();
  assert.equal(local.sync.gameOwnerSessionId, "gs_po_2_session_01");
});

testOrSkip("Fault injection: stale-tab claim after fresh game starts cannot rewind index", async () => {
  const uid = await createStudent("fault_stale_tab");
  const oldId = `ltg_st_old_${randomUUID().slice(0, 8)}`;
  const newId = `ltg_st_new_${randomUUID().slice(0, 8)}`;
  const histOld = await seedActiveGame(uid, oldId, "gs_st_1_session_01", "ts_st_1_session_01", ["e4"]);

  await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: {
      gameId: newId, gameSessionId: "gs_st_2_session_01", trainingSessionId: "ts_st_2_session_01",
      intent: "new-game", expectedPreviousGameId: oldId,
      previousGameSessionId: "gs_st_1_session_01", previousTrainingSessionId: "ts_st_1_session_01",
      expectedPreviousGeneration: histOld.generation
    }
  });
  const indexBefore = (await adminDb.ref(`users/${uid}/playTraining/index`).get()).val();

  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId: oldId, gameSessionId: "gs_st_tab_session_01", trainingSessionId: "ts_st_tab_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only|no longer current/i
  );
  assert.deepEqual((await adminDb.ref(`users/${uid}/playTraining/index`).get()).val(), indexBefore);
});

testOrSkip("Fault injection: delayed archive write after New Game does not resurrect retired game or alter current index", async () => {
  const uid = await createStudent("fault_delayed_arch");
  const oldId = `ltg_da_old_${randomUUID().slice(0, 8)}`;
  const newId = `ltg_da_new_${randomUUID().slice(0, 8)}`;
  const histOld = await seedActiveGame(uid, oldId, "gs_da_1_session_01", "ts_da_1_session_01", ["e4", "e5"]);

  await claimLocalGameSessionCallable.run({
    ...makeCtx(uid),
    data: {
      gameId: newId, gameSessionId: "gs_da_2_session_01", trainingSessionId: "ts_da_2_session_01",
      intent: "new-game", expectedPreviousGameId: oldId,
      previousGameSessionId: "gs_da_1_session_01", previousTrainingSessionId: "ts_da_1_session_01",
      expectedPreviousGeneration: histOld.generation
    }
  });

  // Simulate delayed client persistArchive landing after retirement.
  await adminDb.ref(`liveBoards/${uid}/savedPlayGames/${oldId}`).set({
    gameId: oldId, fen: histOld.fen, startingFen: histOld.startingFen, moves: histOld.moves,
    moveCount: 2, status: "active", finished: false, updatedAt: Date.now()
  });

  assert.equal((await adminDb.ref(`users/${uid}/playTraining/index/currentLocalGameId`).get()).val(), newId);
  await assert.rejects(
    () => claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId: oldId, gameSessionId: "gs_da_late_session_01", trainingSessionId: "ts_da_late_session_01", intent: "takeover", takeover: true }
    }),
    /retired|review-only|no longer current/i
  );
});

testOrSkip("Fault injection: concurrent Take Over and finalization serialize cleanly without dual ownership", async () => {
  const uid = await createStudent("fault_concurrent");
  const gameId = `ltg_cc_${randomUUID().slice(0, 8)}`;
  const hist = await seedActiveGame(uid, gameId, "gs_cc_1_session_01", "ts_cc_1_session_01", ["e4", "e5"]);

  const [takeoverRes, finRes] = await Promise.allSettled([
    claimLocalGameSessionCallable.run({
      ...makeCtx(uid),
      data: { gameId, gameSessionId: "gs_cc_2_session_01", trainingSessionId: "ts_cc_2_session_01", intent: "takeover", takeover: true }
    }),
    finalizePreviousPlayGameCallable.run({
      ...makeCtx(uid),
      data: {
        gameId, reason: "new-game-started", expectedCurrentGameId: gameId,
        gameSessionId: "gs_cc_1_session_01", trainingSessionId: "ts_cc_1_session_01", expectedGeneration: hist.generation
      }
    })
  ]);

  // At least one must settle consistently: either finalized & fenced, or active with single owner.
  const fenceExists = (await adminDb.ref(`retentionFences/localGames/${uid}/${gameId}`).get()).exists();
  const localSnap = await adminDb.ref(`users/${uid}/playTraining/localGames/${gameId}`).get();
  if (fenceExists) {
    assert.equal(localSnap.exists(), false, "Fenced game must not remain in localGames");
  } else {
    assert.equal(takeoverRes.status, "fulfilled", "Unfenced concurrent race must have succeeded Take Over");
    assert.equal(localSnap.val()?.meta?.status, "active");
    assert.equal(localSnap.val()?.sync?.gameOwnerSessionId, "gs_cc_2_session_01");
  }
  assert.ok(takeoverRes.status === "fulfilled" || finRes.status === "fulfilled", "Concurrent race must make forward progress");
});
