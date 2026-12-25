import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithCustomToken } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase as getClientDatabase, onDisconnect, ref as clientRef,
  set as clientSet, goOffline } from "firebase/database";
import { isBoundedSavedPlayGame } from "../src/retentionSchemas.js";
import { permanentlyDeleteClosedInvitation, permanentlyDeleteClosedChallenge, permanentlyDeleteSavedGame, permanentlyDeleteLocalGame, permanentlyDeleteRetiredRoomHistory, permanentlyDeleteClosedRoomAnnotation } from "../src/rtdbRetentionCleanup.js";
import { enrollMissingRetentionCoverage, cleanupStaleLiveBoardState } from "../src/retentionCoverage.js";
import { runScheduledRetention, RETENTION_ANCHOR_MS, expiryQueueEntryFor,
  cleanupRtdbRetentionScheduled, queueInvitationLifecycle, queueChallengeLifecycle,
  queueLocalGameLifecycle, queueSavedGameLifecycle, queueRoomRetirementLifecycle,
  queueRoomLinkExpiry } from "../src/rtdbRetention.js";
import { databaseTriggerRegion } from "../src/shared.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
const retentionTestPattern = process.env.RETENTION_TEST_PATTERN ? new RegExp(process.env.RETENTION_TEST_PATTERN) : null;
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) throw new Error(`Refusing RTDB retention tests outside ${PROJECT}.`);
const testOrSkip = (name, fn) => test(name, { skip: !enabled || (!!retentionTestPattern && !retentionTestPattern.test(name)) }, fn);
const triggerTest = (name, fn) => test(name, { skip: !enabled || process.env.RUN_FUNCTION_TRIGGER_TESTS !== "true"
  || (!!retentionTestPattern && !retentionTestPattern.test(name)) }, fn);
let app;
let database;
const cleanupPaths = [];
const addCleanup = (...paths) => cleanupPaths.push(...paths);
const uid = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
function pruneEmptyRtdbObjects(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    if (child === null || child === undefined) continue;
    const normalized = pruneEmptyRtdbObjects(child);
    if (normalized && typeof normalized === "object" && !Array.isArray(normalized) && !Object.keys(normalized).length) continue;
    next[key] = normalized;
  }
  return next;
}
function stampSavedGameLifecycle(record, completedAt) {
  const next = pruneEmptyRtdbObjects({ ...record, retentionLifecycleAt: completedAt, retentionSchemaVersion: 1, retentionBytes: 0 });
  if (next.scoresByPly && !Array.isArray(next.scoresByPly)) {
    const entries = Object.entries(next.scoresByPly);
    if (entries.length && entries.every(([key]) => /^(0|[1-9][0-9]*)$/.test(key))) {
      const highestPly = Math.max(...entries.map(([key]) => Number(key)));
      if (highestPly < 500 && entries.length / (highestPly + 1) >= 0.5) {
        const rows = Array(highestPly + 1).fill(null);
        for (const [key, score] of entries) rows[Number(key)] = score;
        next.scoresByPly = rows;
      }
    }
  }
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.retentionBytes === size) break;
    next.retentionBytes = size;
  }
  return next;
}
function stampLocalGameLifecycle(record) {
  const next = pruneEmptyRtdbObjects(structuredClone(record));
  next.meta.retentionSchemaVersion = 1;
  next.meta.retentionGeneration = `lg_${next.meta.lastActivityAt || next.meta.retentionCompletedAt || Date.now()}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  next.meta.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.meta.retentionBytes === size) break;
    next.meta.retentionBytes = size;
  }
  return next;
}
before(async () => {
  if (!enabled) return;
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
  app = initializeApp({ projectId: PROJECT, databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}` });
  database = getDatabase(app);
});

after(async () => {
  if (!enabled) return;
  await Promise.all(cleanupPaths.map((path) => database.ref(path).remove().catch(() => {})));
  await deleteApp(app);
});

triggerTest("Functions emulator delivers the RTDB room-link lifecycle trigger", async () => {
  const linkId = `rl_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const roomId = `room_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const expiresAt = Date.now() + 60_000;
  const link = { roomId, expiresAt };
  const indexed = expiryQueueEntryFor("roomLinks", linkId, null, link);
  addCleanup(`roomLinks/${linkId}`, `expiryQueue/${indexed.key}`);

  await database.ref(`roomLinks/${linkId}`).set(link);
  const deadline = Date.now() + 20_000;
  let queued = false;
  while (Date.now() < deadline) {
    const snapshot = await database.ref(`expiryQueue/${indexed.key}`).get();
    if (snapshot.val()?.category === "roomLinks") { queued = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.equal(queued, true, "the deployed Functions emulator received the RTDB link write trigger");
});

triggerTest("Functions emulator publishes the compact Admin watch index to an assigned teacher", async () => {
  const studentUid = uid("watch_student");
  const teacherUid = uid("watch_teacher");
  const unauthorizedTeacherUid = uid("watch_unauthorized");
  const pairPath = `authorization/teacherStudentPairs/${teacherUid}/${studentUid}`;
  const unauthorizedPairPath = `authorization/teacherStudentPairs/${unauthorizedTeacherUid}/${studentUid}`;
  const indexPath = `adminWatchIndex/students/${studentUid}`;
  addCleanup(`authorization/users/${studentUid}`, `authorization/studentTeacherIndex/${studentUid}`,
    pairPath, unauthorizedPairPath, indexPath);
  await database.ref().update({
    [`authorization/users/${studentUid}`]: { accountStatus: "active", accountLifecycleVersion: 0, roles: { student: true } },
    [`authorization/studentTeacherIndex/${studentUid}/${teacherUid}`]: { active: true },
    [`authorization/studentTeacherIndex/${studentUid}/${unauthorizedTeacherUid}`]: { active: true },
    [pairPath]: { studentLifecycleVersion: 0,
      assignment: { active: true, generation: 1 },
      watch: { enabled: true, leaseUntil: Date.now() + 60_000, watchGeneration: 1 },
      teacherView: { activeGeneration: 1, generations: { 1: { data: { controls: {} } } } } },
    [indexPath]: { uid: studentUid, fen: "canonical-live-fen", source: "student", page: "play", updatedAt: Date.now() }
  });
  const deadline = Date.now() + 15_000;
  let published = false;
  while (Date.now() < deadline) {
    const snapshot = await database.ref(`${pairPath}/teacherView/generations/1/data`).get();
    if (snapshot.val()?.fen === "canonical-live-fen") { published = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const finalPair = (await database.ref(pairPath).get()).val();
  assert.equal(published, true, `the RTDB index trigger publishes a compact board snapshot without reading saved histories; pair=${JSON.stringify(finalPair)}`);
  assert.equal((await database.ref(unauthorizedPairPath).get()).exists(), false,
    "a reverse-index row without an active teacher assignment cannot create or receive a teacher view");
});

triggerTest("Functions emulator removes aggregate presence after the final tab disconnects", async () => {
  const studentUid = uid("presence_tabs");
  const customToken = await getAdminAuth().createCustomToken(studentUid);
  const makeTab = async (tabName) => {
    const app = initializeClientApp({ projectId: PROJECT, apiKey: "demo-api-key",
      databaseURL: `https://${NAMESPACE}.firebaseio.com`, authDomain: `${PROJECT}.firebaseapp.com` }, `presence-${tabName}-${randomUUID()}`);
    const auth = getAuth(app);
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    await signInWithCustomToken(auth, customToken);
    const clientDb = getClientDatabase(app);
    connectDatabaseEmulator(clientDb, "127.0.0.1", 9000);
    return { app, clientDb };
  };
  const tabA = await makeTab("a");
  const tabB = await makeTab("b");
  const path = `presence/${studentUid}`;
  addCleanup(path);
  try {
    const connectionA = clientRef(tabA.clientDb, `${path}/connections/tabA`);
    const connectionB = clientRef(tabB.clientDb, `${path}/connections/tabB`);
    await database.ref(path).set({ online: true, connectionMode: 1,
      connections: { tabA: { online: true, lastActive: Date.now() }, tabB: { online: true, lastActive: Date.now() } } });
    await Promise.all([onDisconnect(connectionA).remove(), onDisconnect(connectionB).remove()]);
    goOffline(tabA.clientDb);
    const firstDisconnectDeadline = Date.now() + 10_000;
    let firstTabRemoved = false;
    while (Date.now() < firstDisconnectDeadline) {
      const snapshot = await database.ref(path).get();
      if (!snapshot.child("connections/tabA").exists() && snapshot.child("connections/tabB").exists()) {
        firstTabRemoved = true; break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(firstTabRemoved, true, "disconnecting one browser removes only its own onDisconnect marker");
    goOffline(tabB.clientDb);
    const deadline = Date.now() + 20_000;
    let removed = false;
    while (Date.now() < deadline) {
      const snapshot = await database.ref(path).get();
      if (!snapshot.exists()) { removed = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(removed, true, "the last browser onDisconnect removes aggregate presence through the Functions trigger");
  } finally {
    await Promise.all([deleteClientApp(tabA.app), deleteClientApp(tabB.app)]);
  }
});

function captureTransactions(db, targetPath, captured) {
  return { ref(path = "") {
    const ref = db.ref(path);
    if (path !== targetPath) return ref;
    return new Proxy(ref, { get(target, property) {
      if (property === "transaction") return async (...args) => {
        const update = args[0];
        args[0] = (current) => {
          const next = update(current);
          captured.push({ current, next });
          return next;
        };
        const result = await target.transaction(...args);
        captured.push({ snapshot: result.snapshot.val(), committed: result.committed });
        return result;
      };
      if (property === "set") return async (value) => {
        captured.push({ written: value });
        return target.set(value);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
}

function failTransactions(db, prefix) {
  return { ref(path = "") {
    const ref = db.ref(path);
    if (!path.startsWith(prefix)) return ref;
    return new Proxy(ref, { get(target, property) {
      if (property === "transaction") return async () => { throw new Error("injected emulator transaction failure"); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
}

testOrSkip("pending invitation expires after five minutes without a retention archive", async () => {
  const now = Date.now();
  const inviteId = `i_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const senderUid = uid("sender");
  const targetUid = uid("target");
  const createdAt = expiresAt - 300_000;
  const invite = { inviteId, senderUid, senderEmail: `${senderUid}@example.test`, targetUid, targetEmail: `${targetUid}@example.test`,
    inviterColor: "white", gameConfig: { whiteUid: senderUid, blackUid: targetUid, clockMode: "minutes", minutes: 5, ms: 300_000,
      configuredBy: senderUid, locked: true, configuredAt: createdAt },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "pending",
    createdAt, expiresAt, requestHash: "a".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const source = `playInvites/${inviteId}`;
  addCleanup(source, `playInviteAccounts/${invite.senderUid}/${inviteId}`, `playInviteAccounts/${invite.targetUid}/${inviteId}`,
    `managementDirectory/playInvites/${inviteId}`, `retentionFences/playInvites/${inviteId}`);
  await database.ref(source).set(invite);
  const transitions = [];
  const result = await permanentlyDeleteClosedInvitation({ database: captureTransactions(database, source, transitions), inviteId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify({ result, transitions, source: (await database.ref(source).get()).val() }));
  assert.equal(transitions.some((row) => row?.next?.status === "expired" && row.next.expiredAt === expiresAt), true, JSON.stringify(transitions));
  assert.equal((await database.ref(source).get()).exists(), false);
});

testOrSkip("RTDB lifecycle handlers index one queue and remove entries when records become protected", async () => {
  const now = Date.now();
  const inviteId = `i_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
  const senderUid = uid("sender");
  const targetUid = uid("target");
  const invite = { inviteId, senderUid, senderEmail: null, targetUid, targetEmail: null, inviterColor: "white",
    gameConfig: { whiteUid: senderUid, blackUid: targetUid, clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: senderUid, locked: true, configuredAt: now - 1000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "pending",
    createdAt: now - 1000, expiresAt: now + 299_000, requestHash: "c".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const queue = expiryQueueEntryFor("playInvites", inviteId, null, invite);
  const source = `playInvites/${inviteId}`;
  addCleanup(source, `expiryQueue/${queue.key}`);
  await database.ref(source).set(invite);
  await queueInvitationLifecycle.run({ params: { inviteId } });
  assert.deepEqual((await database.ref(`expiryQueue/${queue.key}`).get()).val(), queue.value);
  await database.ref(`${source}/status`).set("accepting");
  await queueInvitationLifecycle.run({ params: { inviteId } });
  assert.equal((await database.ref(`expiryQueue/${queue.key}`).get()).exists(), false,
    "an invitation undergoing acceptance is protected from cleanup");

  const challengeId = uid("sender");
  const challengeUid = uid("target");
  const challenge = { from: challengeId, fromEmail: null, roomId: null, fen: invite.initialFen, createdAt: now,
    status: "pending", expiresAt: now + 60_000, generation: 1, retentionSchemaVersion: 1, retentionBytes: 500 };
  const challengeQueue = expiryQueueEntryFor("challenges", challengeId, challengeUid, challenge);
  const challengePath = `challenges/${challengeUid}/${challengeId}`;
  addCleanup(challengePath, `expiryQueue/${challengeQueue.key}`);
  await database.ref(challengePath).set(challenge);
  await queueChallengeLifecycle.run({ params: { targetUid: challengeUid, challengeId } });
  assert.deepEqual((await database.ref(`expiryQueue/${challengeQueue.key}`).get()).val(), challengeQueue.value);
  await database.ref(`${challengePath}/roomId`).set(`p_${randomUUID().replaceAll("-", "").slice(0, 30)}`);
  await queueChallengeLifecycle.run({ params: { targetUid: challengeUid, challengeId } });
  assert.equal((await database.ref(`expiryQueue/${challengeQueue.key}`).get()).exists(), true,
    "a pending challenge retains its five-minute expiry regardless of room linkage");
});

testOrSkip("coverage enrolls overdue finished reviews beyond the first 25 live-board owners", async () => {
  const now = Date.now();
  const runId = randomUUID().replaceAll("-", "").slice(0, 16);
  const owners = Array.from({ length: 27 }, (_, index) => `zzpage_${runId}_${String(index).padStart(2, "0")}`);
  const updates = {};
  const gameIds = [];
  for (let index = 0; index < owners.length; index += 1) {
    const ownerUid = owners[index];
    const gameCount = index === 25 ? 11 : index === 26 ? 12 : 0;
    updates[`liveBoards/${ownerUid}/coverageFixture`] = true;
    addCleanup(`liveBoards/${ownerUid}`);
    for (let gameIndex = 0; gameIndex < gameCount; gameIndex += 1) {
      const gameId = `page_${runId}_${String(gameIndex).padStart(2, "0")}_${index}`;
      const completedAt = now - 72 * 60 * 60 * 1000;
      const record = stampSavedGameLifecycle({ uid: ownerUid, gameId, status: "finished", finished: true,
        startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        startedAt: completedAt - 60_000, completedAt, updatedAt: completedAt, moveHistory: [] }, completedAt);
      updates[`liveBoards/${ownerUid}/savedPlayGames/${gameId}`] = record;
      gameIds.push({ ownerUid, gameId });
    }
  }
  addCleanup("retentionRuns/coverageCursors/savedPlayGames");
  await database.ref("/").update(updates);

  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(gameIds.length, 23);
  assert.equal(result.counts.savedPlayGames.enrolled, 23, JSON.stringify(result.counts.savedPlayGames));
  let queued = 0;
  for (const { ownerUid, gameId } of gameIds) {
    const stored = (await database.ref(`liveBoards/${ownerUid}/savedPlayGames/${gameId}`).get()).val();
    const entry = expiryQueueEntryFor("savedPlayGames", gameId, ownerUid, stored, { now });
    assert.ok(entry, `finished game ${gameId} remains a valid retention candidate`);
    const snapshot = await database.ref(`expiryQueue/${entry.key}`).get();
    if (snapshot.exists()) queued += 1;
    addCleanup(`expiryQueue/${entry.key}`);
    assert.ok(entry.value.expiresAt <= now, `finished game ${gameId} is already overdue`);
  }
  assert.equal(queued, 23, "all overdue finished games are indexed in the same bounded coverage pass");
});

testOrSkip("orphan finished-review queue entries are removed without creating a source or deletion fence", async () => {
  const now = Date.now();
  const ownerUid = uid("orphan_review");
  const gameId = `saved_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const completedAt = now - 72 * 60 * 60 * 1000;
  const source = stampSavedGameLifecycle({ uid: ownerUid, gameId, status: "finished", finished: true,
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    startedAt: completedAt - 60_000, completedAt, updatedAt: completedAt, moveHistory: [] }, completedAt);
  const entry = expiryQueueEntryFor("savedPlayGames", gameId, ownerUid, source, { now });
  assert.ok(entry);
  const queuePath = `expiryQueue/${entry.key}`;
  const sourcePath = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const fencePath = `retentionFences/savedPlayGames/${ownerUid}/${gameId}`;
  addCleanup(queuePath, sourcePath, fencePath);
  await database.ref(queuePath).set(entry.value);

  const result = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now,
    deleteEnabled: true, expectedGeneration: entry.value.generation });
  assert.equal(result.alreadyAbsent, true, JSON.stringify(result));
  assert.equal((await database.ref(queuePath).get()).exists(), false, "orphan queue entry is removed");
  assert.equal((await database.ref(sourcePath).get()).exists(), false, "source is not recreated");
  assert.equal((await database.ref(fencePath).get()).exists(), false, "no new fence is required for an absent source");
});

testOrSkip("actual lifecycle handlers index local games, saved games, retired room history and annotations", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const localGameId = `local_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const localPath = `users/${ownerUid}/playTraining/localGames/${localGameId}`;
  const local = stampLocalGameLifecycle({ uid: ownerUid, meta: { kind: "local", gameId: localGameId,
    status: "abandoned", lastActivityAt: now - 60_000 } });
  const localKey = expiryQueueEntryFor("localGames", localGameId, ownerUid, local).key;
  addCleanup(localPath, `expiryQueue/${localKey}`);
  await database.ref(localPath).set(local);
  await queueLocalGameLifecycle.run({ params: { uid: ownerUid, gameId: localGameId } });
  assert.equal((await database.ref(`expiryQueue/${localKey}`).get()).val()?.category, "localGames");

  const savedGameId = `saved_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const savedPath = `liveBoards/${ownerUid}/savedPlayGames/${savedGameId}`;
  const saved = stampSavedGameLifecycle({ gameId: savedGameId, status: "finished", finished: true,
    updatedAt: now - 60_000, completedAt: now - 60_000,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moveHistory: [] }, now - 60_000);
  const savedKey = expiryQueueEntryFor("savedPlayGames", savedGameId, ownerUid, saved).key;
  addCleanup(savedPath, `expiryQueue/${savedKey}`);
  await database.ref(savedPath).set(saved);
  await queueSavedGameLifecycle.run({ params: { studentUid: ownerUid, gameId: savedGameId } });
  assert.equal((await database.ref(`expiryQueue/${savedKey}`).get()).val()?.category, "savedPlayGames");

  const roomId = `room_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const retiredAt = now - 60_000;
  const marker = { schemaVersion: 1, roomId, status: "cancelled", retiredAt, retentionGeneration: `rg_${retiredAt}` };
  const annotation = { updatedBy: ownerUid, updatedAt: retiredAt, shapes: [] };
  const roomHistoryKey = expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt }).key;
  const roomAnnotationKey = expiryQueueEntryFor("roomAnnotations", roomId, null, annotation, { roomRetiredAt: retiredAt }).key;
  addCleanup(`rooms/${roomId}`, `retentionFences/roomHistory/${roomId}`, `boardAnnotations/rooms/${roomId}`,
    `expiryQueue/${roomHistoryKey}`, `expiryQueue/${roomAnnotationKey}`);
  await database.ref(`rooms/${roomId}/status`).set("cancelled");
  await database.ref(`boardAnnotations/rooms/${roomId}`).set(annotation);
  await database.ref(`retentionFences/roomHistory/${roomId}`).set(marker);
  await queueRoomRetirementLifecycle.run({ params: { roomId }, data: { after: { exists: () => true } } });
  assert.equal((await database.ref(`expiryQueue/${roomHistoryKey}`).get()).val()?.category, "roomHistory");
  assert.equal((await database.ref(`expiryQueue/${roomAnnotationKey}`).get()).val()?.category, "roomAnnotations");
});

testOrSkip("expired pending challenge completes its safe expiry transition", async () => {
  const now = Date.now();
  const targetUid = uid("target");
  const fromUid = uid("sender");
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const source = `challenges/${targetUid}/${fromUid}`;
  addCleanup(source, `retentionFences/challenges/${targetUid}/${fromUid}`, `managementGates/challenges/${targetUid}/${fromUid}`);
  await database.ref(source).set({ from: fromUid, fromEmail: null, roomId: null,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", createdAt: expiresAt - 60_000,
    status: "pending", expiresAt, generation: 1, retentionSchemaVersion: 1, retentionBytes: 500 });
  const transitions = [];
  const wrapped = captureTransactions(database, source, transitions);
  const result = await permanentlyDeleteClosedChallenge({ database: wrapped, targetUid, fromUid, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify({ result, transitions, source: (await database.ref(source).get()).val() }));
  assert.equal(transitions.some((row) => row?.next?.status === "expired" && row.next.expiredAt === expiresAt), true, JSON.stringify(transitions));
  assert.equal((await database.ref(source).get()).exists(), false);
});

testOrSkip("expired challenge is deleted while a still-pending room remains protected by its lifecycle", async () => {
  const now = Date.now();
  const targetUid = uid("target");
  const fromUid = uid("sender");
  const roomId = `p_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const source = `challenges/${targetUid}/${fromUid}`;
  const room = `rooms/${roomId}`;
  addCleanup(source, `${room}/status`, `${room}/roomType`, `${room}/meta/inviteExpiresAt`,
    `retentionFences/challenges/${targetUid}/${fromUid}`, `managementGates/challenges/${targetUid}/${fromUid}`);
  await database.ref(source).set({ from: fromUid, roomId, fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: expiresAt - 60_000, status: "pending", expiresAt, generation: 1, retentionSchemaVersion: 1, retentionBytes: 500 });
  await database.ref(`${room}/roomType`).set("playInvite");
  await database.ref(`${room}/status`).set("pending");
  await database.ref(`${room}/meta/inviteExpiresAt`).set(expiresAt);
  const result = await permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(`${source}/status`).get()).exists(), false);
  assert.equal((await database.ref(room).get()).val().status, "pending");
  assert.equal((await database.ref(source).get()).exists(), false);
  assert.equal((await database.ref(`retentionFences/challenges/${targetUid}/${fromUid}`).get()).exists(), true,
    "the generation fence remains until a replacement challenge explicitly clears it");
});

testOrSkip("concurrent terminal challenge cleanup is serialized and idempotent", async () => {
  const now = Date.now();
  const targetUid = uid("target");
  const fromUid = uid("sender");
  const closedAt = now - 49 * 60 * 60 * 1000;
  const source = `challenges/${targetUid}/${fromUid}`;
  addCleanup(source, `retentionFences/challenges/${targetUid}/${fromUid}`, `managementGates/challenges/${targetUid}/${fromUid}`);
  await database.ref(source).set({ from: fromUid, fromEmail: null, roomId: null,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", createdAt: closedAt - 60_000,
    status: "cancelled", cancelledAt: closedAt, generation: 1, retentionSchemaVersion: 1, retentionBytes: 500 });
  const results = await Promise.allSettled([
    permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true }),
    permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true })
  ]);
  assert.equal(results.some((result) => result.status === "fulfilled" && result.value.deleted), true, JSON.stringify(results));
  assert.equal((await database.ref(source).get()).exists(), false, JSON.stringify(results));
  assert.equal((await database.ref(`managementGates/challenges/${targetUid}/${fromUid}`).get()).exists(), false,
    "terminal challenge cleanup releases its per-record gate");
});

testOrSkip("saved-game expiry removes canonical data without a permanent archive dependency", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "play_retention_failure";
  const completedAt = now - 49 * 60 * 60 * 1000;
  const source = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const directory = `managementDirectory/savedPlayGames/${ownerUid}/${gameId}`;
  const fence = `retentionFences/savedPlayGames/${ownerUid}/${gameId}`;
  addCleanup(source, directory, fence, `studentLearningRecords/${ownerUid}`);
  await database.ref(source).set(stampSavedGameLifecycle({ gameId, status: "finished", finished: true, completedAt,
    updatedAt: completedAt, fen: "terminal-fen", scoresByPly: { 1: { turnKey: "turn_a", completedAt, winningAccuracyCpl: 21 } } }, completedAt));
  const storedGame = (await database.ref(source).get()).val();
  assert.equal(isBoundedSavedPlayGame(storedGame, gameId), true, JSON.stringify(storedGame));
  assert.equal(storedGame.retentionBytes, Buffer.byteLength(JSON.stringify(storedGame), "utf8"), JSON.stringify(storedGame));
  await database.ref(directory).set({ gameId, status: "finished", finished: true, updatedAt: completedAt });
  const result = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(source).get()).exists(), false);
  assert.equal((await database.ref(`studentLearningRecords/${ownerUid}`).get()).exists(), false);
});

testOrSkip("saved-game cleanup deletes the finished source without a permanent archive", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "play_retention_archive";
  const completedAt = now - 49 * 60 * 60 * 1000;
  const game = { kind: "local", gameId };
  const source = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const directory = `managementDirectory/savedPlayGames/${ownerUid}/${gameId}`;
  const archivePath = `studentLearningRecords/${ownerUid}/games/obsolete/scoresByPly`;
  addCleanup(source, directory, `retentionFences/savedPlayGames/${ownerUid}/${gameId}`, archivePath);
  await database.ref(source).set(stampSavedGameLifecycle({ gameId, status: "finished", finished: true, completedAt,
    updatedAt: completedAt, fen: "terminal-fen", scoresByPly: { 3: { turnKey: "turn_3", game, completedAt, winningAccuracyCpl: 0, qualityTag: "best" } } }, completedAt));
  const storedGame = (await database.ref(source).get()).val();
  assert.equal(isBoundedSavedPlayGame(storedGame, gameId), true, JSON.stringify(storedGame));
  assert.equal(storedGame.retentionBytes, Buffer.byteLength(JSON.stringify(storedGame), "utf8"), JSON.stringify(storedGame));
  await database.ref(directory).set({ gameId, status: "finished", finished: true, updatedAt: completedAt });
  const result = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(source).get()).exists(), false);
  const archived = (await database.ref(archivePath).get()).val();
  assert.equal(Object.keys(archived || {}).length, 0);
  assert.equal(archived, null);
  assert.equal((await database.ref(`retentionFences/savedPlayGames/${ownerUid}/${gameId}/archivedScoreCount`).get()).exists(), false);
});

testOrSkip("invalid-FEN historical saved games stay protected without score archival", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "historical:game-2020_01";
  const completedAt = now - 49 * 60 * 60 * 1000;
  const game = { kind: "local", gameId };
  const source = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const snapshot = `liveBoards/${ownerUid}/savedPlay`;
  const archivePath = `studentLearningRecords/${ownerUid}/games/obsolete/scoresByPly`;
  addCleanup(source, snapshot, `retentionFences/savedPlayGames/${ownerUid}/${gameId}`, archivePath);
  await database.ref(source).set({ gameId, status: "finished", finished: true, completedAt, updatedAt: completedAt,
    fen: "historically-invalid-fen", moveHistory: [], scoresByPly: {
      8: { turnKey: "canonical-turn", completedAt, winningAccuracyCpl: 17, qualityTag: "good" }
    } });
  await database.ref(snapshot).set({ gameId, status: "finished", finished: true, completedAt, updatedAt: completedAt,
    fen: "historically-invalid-fen", scoresByPly: {
      10: { turnKey: "snapshot-turn", completedAt, winningAccuracyCpl: 0, qualityTag: "best" }
    } });

  const result = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now,
    deleteEnabled: true, allowLegacyRecord: true });
  assert.equal(result.deleted, false, JSON.stringify(result));
  assert.equal(result.reason, "unverified-or-unbounded");
  assert.equal((await database.ref(source).get()).exists(), true);
  assert.equal((await database.ref(snapshot).get()).exists(), true);
  assert.equal((await database.ref(archivePath).get()).exists(), false);
});

testOrSkip("verified abandoned local games expire without a permanent training archive", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "legacy_local_2021";
  const lastActivityAt = now - 49 * 60 * 60 * 1000;
  const path = `users/${ownerUid}/playTraining/localGames/${gameId}`;
  const fencePath = `retentionFences/localGames/${ownerUid}/${gameId}`;
  const archivePath = `studentLearningRecords/${ownerUid}/games/obsolete`;
  addCleanup(path, fencePath, `users/${ownerUid}/playTraining/index`, archivePath);
  await database.ref(path).set(stampLocalGameLifecycle({ uid: ownerUid, meta: { kind: "local", gameId, status: "active",
    lastActivityAt, updatedAt: lastActivityAt },
    sync: { updatedAt: lastActivityAt - 1000 }, gameState: { moveHistory: [{ san: "e4" }] },
    training: { completedTurns: { turn_1: { turnKey: "turn_1", completedAt: lastActivityAt - 2000,
      decision: { winningAccuracyCpl: 12 } } }, summary: { completedTurns: 1, accuracy: 94 } } }));

  const result = await permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId, now,
    deleteEnabled: true, allowLegacyRecord: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(path).get()).exists(), false);
  assert.equal((await database.ref(archivePath).get()).exists(), false);
  const fence = (await database.ref(fencePath).get()).val();
  assert.equal(fence.verifiedAt, lastActivityAt);
  assert.equal(fence.lifecycle, "abandoned");
  assert.equal(Object.hasOwn(fence, "completedAt"), false, "abandonment must not fabricate a completion timestamp");
});

testOrSkip("stale local game with a live session marker remains protected", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "legacy_local_live_session";
  const lastActivityAt = now - 49 * 60 * 60 * 1000;
  const path = `users/${ownerUid}/playTraining/localGames/${gameId}`;
  addCleanup(path, `retentionFences/localGames/${ownerUid}/${gameId}`);
  await database.ref(path).set(stampLocalGameLifecycle({ uid: ownerUid,
    meta: { kind: "local", gameId, status: "active", lastActivityAt },
    sync: { gameOwnerSessionId: "session_1", trainingOwnerSessionId: "training_1" },
    activeSessions: { session_1: { schemaVersion: 1, gameOwnerSessionId: "session_1",
      trainingOwnerSessionId: "training_1", lastActiveAt: now } }, training: { completedTurns: {} } }));
  const result = await permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId, now,
    deleteEnabled: true, allowLegacyRecord: true });
  assert.equal(result.deleted, false);
  assert.equal(result.reason, "active-session-present");
  assert.equal((await database.ref(path).get()).exists(), true);
});

testOrSkip("concurrent abandoned-game cleanup deletes idempotently without preserving expired turns", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "legacy_local_concurrent";
  const lastActivityAt = now - 49 * 60 * 60 * 1000;
  const path = `users/${ownerUid}/playTraining/localGames/${gameId}`;
  const archiveTurns = `studentLearningRecords/${ownerUid}/games/obsolete/turns`;
  addCleanup(path, `retentionFences/localGames/${ownerUid}/${gameId}`,
    `users/${ownerUid}/playTraining/index`, `studentLearningRecords/${ownerUid}`);
  await database.ref(path).set(stampLocalGameLifecycle({ uid: ownerUid,
    meta: { kind: "local", gameId, status: "active", lastActivityAt },
    training: { completedTurns: { once: { turnKey: "single-turn", completedAt: lastActivityAt,
      decision: { winningAccuracyCpl: 0 } } } } }));
  const results = await Promise.all([
    permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true, allowLegacyRecord: true }),
    permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true, allowLegacyRecord: true })
  ]);
  assert.equal(results.every((result) => result.deleted), true, JSON.stringify(results));
  assert.equal((await database.ref(path).get()).exists(), false);
  assert.equal((await database.ref(archiveTurns).get()).exists(), false,
    "duplicate finalizers do not create permanent gameplay data");
});

testOrSkip("scheduler duplicate delivery on the emulator completes one fixed anchored slot", async () => {
  assert.deepEqual(cleanupRtdbRetentionScheduled.__endpoint.region, ["asia-southeast1"]);
  assert.equal(cleanupRtdbRetentionScheduled.__endpoint.scheduleTrigger.schedule, "0 8 * * *");
  assert.equal(cleanupRtdbRetentionScheduled.__endpoint.scheduleTrigger.timeZone, "Asia/Kolkata");
  assert.equal(databaseTriggerRegion(), "us-central1");
  assert.deepEqual(queueLocalGameLifecycle.__endpoint.region, ["us-central1"]);
  assert.equal(queueLocalGameLifecycle.__endpoint.eventTrigger.eventFilters.instance, NAMESPACE);
  assert.equal(databaseTriggerRegion({}), "asia-southeast1", "production database triggers remain in the RTDB region");
  const scheduledMs = RETENTION_ANCHOR_MS + (Math.floor((Date.now() - RETENTION_ANCHOR_MS) / (2 * 86_400_000)) + 2) * 2 * 86_400_000;
  const event = { scheduleTime: new Date(scheduledMs).toISOString() };
  const statePath = "retentionRuns/control";
  const prior = await database.ref(statePath).get();
  const priorValue = prior.val();
  try {
    const first = await cleanupRtdbRetentionScheduled.run(event);
    const stateAfterFirst = (await database.ref(statePath).get()).val();
    const duplicate = await cleanupRtdbRetentionScheduled.run(event);
    assert.equal(first.mode, "dry-run");
    assert.deepEqual(duplicate, { skipped: "already-completed-slot" }, JSON.stringify({ stateAfterFirst, duplicate }));
  } finally {
    if (priorValue === null) await database.ref(statePath).remove();
    else await database.ref(statePath).set(priorValue);
  }
});

testOrSkip("failed scheduled discovery defers the missed slot without retry drift", async () => {
  const period = 60 * 60 * 1000;
  const anchorStep = 2 * 86_400_000;
  const failedTime = RETENTION_ANCHOR_MS
    + (Math.floor((Date.now() - RETENTION_ANCHOR_MS) / anchorStep) + 1) * anchorStep;
  const baseSlot = Math.floor(failedTime / period);
  const nextTime = failedTime + anchorStep;
  const statePath = "retentionRuns/control";
  const prior = await database.ref(statePath).get();
  const priorValue = prior.val();
  const failingDatabase = { ref(path = "/") {
    const ref = database.ref(path);
    if (path !== "expiryQueue") return ref;
    let proxy;
    proxy = new Proxy(ref, { get(target, property) {
      if (property === "get") return async () => { throw new Error("injected bounded discovery read failure"); };
      if (["orderByChild", "startAt", "startAfter", "endAt", "limitToFirst"].includes(property)) {
        return (...args) => { target[property](...args); return proxy; };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    return proxy;
  } };
  try {
    await assert.rejects(runScheduledRetention({ event: { scheduleTime: new Date(failedTime).toISOString() },
      database: failingDatabase, now: failedTime + 1000 }));
    const failed = (await database.ref(statePath).get()).val();
    assert.equal(failed.lastFailedSlot, baseSlot);
    assert.equal(failed.lastCompletedSlot, priorValue?.lastCompletedSlot ?? -1);
    assert.deepEqual(await runScheduledRetention({ event: { scheduleTime: new Date(failedTime).toISOString() },
      database, now: failedTime + 2000 }), { skipped: "already-attempted-slot" });
    const next = await runScheduledRetention({ event: { scheduleTime: new Date(nextTime).toISOString() },
      database, now: nextTime + 1000 });
    assert.equal(next.mode, "dry-run");
    assert.equal((await database.ref(statePath).get()).val().lastCompletedSlot, baseSlot + 48);
  } finally {
    if (priorValue === null) await database.ref(statePath).remove();
    else await database.ref(statePath).set(priorValue);
  }
});

testOrSkip("wave3: old active local game deletes from activity despite a fresh migration stamp", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const gameId = "wave3_local_activity";
  const lastActivityAt = now - 72 * 60 * 60 * 1000;
  const path = `users/${ownerUid}/playTraining/localGames/${gameId}`;
  addCleanup(path, `retentionFences/localGames/${ownerUid}/${gameId}`, `users/${ownerUid}/playTraining/index`);
  await database.ref(path).set(stampLocalGameLifecycle({ uid: ownerUid, meta: { kind: "local", gameId, status: "active",
    lastActivityAt, updatedAt: lastActivityAt, retentionMigrationAt: now, retentionMigrationVersion: 1 },
    sync: { updatedAt: lastActivityAt - 1000 }, gameState: { moveHistory: [{ san: "e4" }] },
    training: { completedTurns: {} } }));
  const result = await permanentlyDeleteLocalGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(path).get()).exists(), false);
});

testOrSkip("wave3: accepted invite deletes when its cancelled room pruned participants", async () => {
  const now = Date.now();
  const senderUid = uid("sender");
  const targetUid = uid("target");
  const inviteId = `i_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
  const roomId = `p_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
  const createdAt = now - 72 * 60 * 60 * 1000;
  addCleanup(`playInvites/${inviteId}`, `rooms/${roomId}`, `playInvitationClaims/${inviteId}`, `retentionFences/playInvites/${inviteId}`);
  const invite = { inviteId, senderUid, senderEmail: null, targetUid, targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: senderUid, blackUid: targetUid, clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: senderUid, locked: true, configuredAt: createdAt },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "accepted",
    createdAt, expiresAt: createdAt + 300_000, acceptedBy: targetUid, roomId, acceptedAt: createdAt + 100_000,
    requestHash: "c".repeat(64) };
  await database.ref(`playInvites/${inviteId}`).set(invite);
  await database.ref(`rooms/${roomId}`).set({ status: "cancelled", participants: {},
    meta: { inviteId, createdAt: createdAt + 100_000 } });
  const result = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true, allowLegacyRecord: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal((await database.ref(`playInvites/${inviteId}`).get()).exists(), false);
  assert.equal((await database.ref(`rooms/${roomId}`).get()).exists(), true, "invite deletion never deletes the room");
});

testOrSkip("wave3: coverage fences an unfenced cancelled room and retention deletes room plus annotation", async () => {
  const now = Date.now();
  const ownerUid = uid("student");
  const roomId = `p_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const retiredAt = now - 72 * 60 * 60 * 1000;
  addCleanup(`rooms/${roomId}`, `retentionFences/roomHistory/${roomId}`,
    `boardAnnotations/rooms/${roomId}`, `retentionFences/boardAnnotations/rooms/${roomId}`);
  await database.ref(`rooms/${roomId}`).set({ status: "cancelled", meta: { createdAt: retiredAt - 500_000 },
    participants: {}, history: { move_1: { revision: 1, uci: "e2e4", san: "e4", ts: retiredAt } } });
  await database.ref(`boardAnnotations/rooms/${roomId}`).set({ updatedBy: ownerUid, updatedAt: retiredAt, shapes: [] });
  const coverage = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(coverage.counts.roomHistory.enrolled >= 1, true, JSON.stringify(coverage.counts.roomHistory));
  assert.equal((await database.ref(`retentionFences/roomHistory/${roomId}`).get()).val()?.status, "cancelled");
  const annotationFirst = await permanentlyDeleteClosedRoomAnnotation({ database, roomId, now, deleteEnabled: true });
  assert.equal(annotationFirst.deleted, true, JSON.stringify(annotationFirst));
  const deletion = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal((await database.ref(`rooms/${roomId}`).get()).exists(), false);
});

testOrSkip("wave3: stale live-board session fields clear while fresh-presence boards stay intact", async () => {
  const now = Date.now();
  const staleUid = uid("student");
  const liveUid = uid("student");
  const staleAt = now - 72 * 60 * 60 * 1000;
  addCleanup(`liveBoards/${staleUid}`, `liveBoards/${liveUid}`, `presence/${liveUid}`);
  await database.ref(`liveBoards/${staleUid}`).set({
    fen: "stale-fen", moveHistory: [{ san: "e4" }], playTraining: { adminScore: 1 }, state: { phase: "idle" },
    updatedAt: staleAt, savedPlayGames: { play_keep: { gameId: "play_keep", status: "active", finished: false } }
  });
  await database.ref(`liveBoards/${liveUid}`).set({ fen: "live-fen", moveHistory: [{ san: "d4" }], updatedAt: staleAt });
  await database.ref(`presence/${liveUid}/connections/c1`).set({ online: true, lastActive: now - 1000 });
  const result = await cleanupStaleLiveBoardState({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.cleared, 1, JSON.stringify(result));
  const cleared = (await database.ref(`liveBoards/${staleUid}`).get()).val();
  assert.equal(cleared?.fen, undefined);
  assert.equal(cleared?.moveHistory, undefined);
  assert.equal(cleared?.savedPlayGames?.play_keep?.status, "active", "canonical saved games untouched");
  assert.equal((await database.ref(`liveBoards/${liveUid}/fen`).get()).val(), "live-fen");
});
