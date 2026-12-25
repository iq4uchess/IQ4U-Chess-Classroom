import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { isBoundedSavedPlayGame, isShellSavedRecord } from "../src/retentionSchemas.js";
import { permanentlyDeleteSavedGame, permanentlyDeleteLocalGame } from "../src/rtdbRetentionCleanup.js";
import { shellSavedQueueEntry, cleanupStaleAdminWatchStudents } from "../src/retentionCoverage.js";
import { refreshSavedGameExpiryQueue, refreshRoomHistoryExpiryQueue, lifecycleGenerationFor, expiryQueueEntryFor } from "../src/rtdbRetention.js";
import { stampSavedGameStartedAt } from "../src/teacherViews.js";
import { claimLocalGameSession, saveLocalGameSnapshot, endLocalGameSession } from "../src/localGameSessions.js";
import { RETENTION_MS } from "../src/shared.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
const retentionTestPattern = process.env.RETENTION_TEST_PATTERN ? new RegExp(process.env.RETENTION_TEST_PATTERN) : null;
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) throw new Error(`Refusing RTDB retention tests outside ${PROJECT}.`);
const testOrSkip = (name, fn) => test(name, { skip: !enabled || (!!retentionTestPattern && !retentionTestPattern.test(name)) }, fn);
let app;
let database;
const cleanupPaths = [];
const addCleanup = (...paths) => cleanupPaths.push(...paths);
const uid = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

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
function exactBytes(record) {
  const next = pruneEmptyRtdbObjects({ ...record, retentionBytes: 0 });
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.retentionBytes === size) break;
    next.retentionBytes = size;
  }
  return next;
}
const byteLen = (v) => Buffer.byteLength(JSON.stringify(v), "utf8");

async function seedAndRestamp(path, record) {
  await database.ref(path).set(record);
  const read1 = (await database.ref(path).get()).val();
  const stamped = exactBytes(read1);
  await database.ref(path).set(stamped);
  const read2 = (await database.ref(path).get()).val();
  assert.equal(read2.retentionBytes, byteLen(read2), `seeded record at ${path} must carry exact bytes`);
  return read2;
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

testOrSkip("wave4: newly created active saved game gets startedAt + immediate queue entry and expires from last activity", async () => {
  const studentUid = uid("student");
  const gameId = `play_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const path = `liveBoards/${studentUid}/savedPlayGames/${gameId}`;
  addCleanup(path, `liveBoards/${studentUid}`, `adminWatchIndex/savedGames/${studentUid}`, `retentionFences/savedPlayGames/${studentUid}`, "expiryQueue");
  const T = Date.now() - 10 * 60 * 1000;
  const created = await seedAndRestamp(path, {
    gameId, startingFen: START_FEN, status: "active", finished: false, fen: START_FEN,
    moveHistory: [{ san: "e4", from: "e2", to: "e4" }], updatedAt: T + 4000,
    retentionSchemaVersion: 1, retentionBytes: 0
  });
  assert.equal(isBoundedSavedPlayGame(created, gameId), true);
  const { stamped, record } = await stampSavedGameStartedAt({ database, uid: studentUid, gameId, now: T });
  assert.equal(stamped, true, "creation stamp must apply to a fresh active record");
  assert.equal(record.startedAt, T, "server creation stamp applied");
  const stored = (await database.ref(path).get()).val();
  assert.equal(stored.retentionBytes, byteLen(stored), "stamp keeps retentionBytes exact");
  assert.equal(isBoundedSavedPlayGame(stored, gameId), true, "startedAt is schema-allowed");
  await database.ref(`adminWatchIndex/savedGames/${studentUid}/${gameId}`).set({ gameId, status: "active", updatedAt: T + 4000 });
  await refreshSavedGameExpiryQueue(studentUid, gameId, stored, database);
  const queue = (await database.ref("expiryQueue").get()).val() || {};
  const entry = Object.values(queue).find((e) => e.category === "savedPlayGames" && e.identity === gameId);
  const firstDue = T + 4000 + RETENTION_MS;
  assert.ok(entry, "unfinished game must have automatic expiry coverage immediately");
  assert.equal(entry.generation, `${gameId}:started:${T}`);
  assert.equal(entry.expiresAt, firstDue, `expiry = last activity + RETENTION_MS (${RETENTION_MS})`);
  const early = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: firstDue - 1, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  assert.equal((await database.ref(path).get()).exists(), true, "not deleted before activity-based due time");
  // Genuine gameplay activity refreshes the inactivity expiry.
  const movedAt = T + 4000 + 60_000;
  const moved = await seedAndRestamp(path, { ...stored, fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    moveHistory: [{ san: "e4", from: "e2", to: "e4" }, { san: "e5", from: "e7", to: "e5" }], updatedAt: movedAt, startedAt: T });
  await refreshSavedGameExpiryQueue(studentUid, gameId, moved, database);
  const queue2 = (await database.ref("expiryQueue").get()).val() || {};
  const entry2 = Object.values(queue2).find((e) => e.category === "savedPlayGames" && e.identity === gameId);
  const refreshedDue = movedAt + RETENTION_MS;
  assert.equal(entry2.expiresAt, refreshedDue, "activity moved the expiry forward");
  const atOldDue = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: firstDue, deleteEnabled: true });
  assert.equal(atOldDue.deleted, false, "resumed/refreshed game must not expire at the stale due time");
  assert.equal((await database.ref(path).get()).exists(), true);
  const due = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: refreshedDue, deleteEnabled: true });
  assert.equal(due.deleted, true, JSON.stringify(due));
  assert.equal((await database.ref(path).get()).exists(), false, "abandoned game physically deleted at refreshed due time");
  const fence = (await database.ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).get()).val();
  assert.equal(fence?.status, "deleted", "anti-resurrection fence retained");
  assert.equal((await database.ref(`adminWatchIndex/savedGames/${studentUid}/${gameId}`).get()).exists(), false,
    "derived AdminWatch saved index removed with parent");
});

testOrSkip("wave4: scores shell created by mirror writes gets startedAt + shell expiry at creation", async () => {
  const studentUid = uid("student");
  const gameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const path = `liveBoards/${studentUid}/savedPlayGames/${gameId}`;
  addCleanup(path, `liveBoards/${studentUid}`, `retentionFences/savedPlayGames/${studentUid}`, "expiryQueue");
  const T = Date.now() - 5 * 60 * 1000;
  await database.ref(path).set({ scoresByPly: { "1": { accuracy: 91 } } });
  const { stamped, record } = await stampSavedGameStartedAt({ database, uid: studentUid, gameId, now: T });
  assert.equal(stamped, true, JSON.stringify(record));
  assert.equal(record.startedAt, T);
  assert.equal(isShellSavedRecord(record), true, "scores-only record is a shell after schema extension");
  const entry = shellSavedQueueEntry(studentUid, gameId, record);
  assert.ok(entry, "shell enrolls at creation");
  assert.equal(entry.value.generation, `${gameId}:started:${T}`);
  await database.ref(`expiryQueue/${entry.key}`).set(entry.value);
  const due = T + RETENTION_MS;
  const early = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: due - 1, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  const hit = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: due, deleteEnabled: true });
  assert.equal(hit.deleted, true, JSON.stringify(hit));
  assert.equal((await database.ref(path).get()).exists(), false, "orphan scores shell physically deleted");
});

testOrSkip("wave4: claim-created local game carries generation/activity stamps and immediate queue coverage", async () => {
  const studentUid = uid("student");
  const gameId = `ltg_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const gameSessionId = `gs_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const trainingSessionId = `ts_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const path = `users/${studentUid}/playTraining/localGames/${gameId}`;
  addCleanup(path, `users/${studentUid}`, `retentionFences/localGames/${studentUid}`, "expiryQueue");
  const T = Date.now() - 10 * 60 * 1000;
  const claim = await claimLocalGameSession({ database, uid: studentUid, gameId, gameSessionId, trainingSessionId,
    intent: "new-game", expectedPreviousGameId: null, now: T });
  assert.ok(claim.record?.meta?.retentionGeneration, "creation stamps lifecycle generation");
  assert.equal(claim.record.meta.lastActivityAt, T, "creation stamps trusted lastActivityAt");
  assert.equal(claim.record.meta.createdAt, T);
  const queueAfterClaim = (await database.ref("expiryQueue").get()).val() || {};
  const claimEntry = Object.values(queueAfterClaim).find((e) => e.category === "localGames" && e.identity === gameId);
  assert.ok(claimEntry, "unfinished local game has automatic expiry coverage from creation");
  assert.equal(claimEntry.expiresAt, T + RETENTION_MS);
  // Save a snapshot carrying training scores/history; activity refresh moves expiry.
  const savedAt = T + 120_000;
  const snapshot = {
    uid: studentUid,
    meta: { kind: "local", gameId, status: "active", createdAt: T, updatedAt: savedAt,
      lastActivityAt: savedAt, retentionSchemaVersion: 1, retentionBytes: 256 },
    gameState: { fen: "startpos", moveHistory: [{ san: "e4" }], sideToMove: "b" },
    training: { config: { enabled: true, level: 3 },
      session: { ownerSessionId: trainingSessionId, ownerUpdatedAt: savedAt, revision: 1 },
      state: { game: { kind: "local", gameId }, phase: "idle", updatedAt: savedAt, revision: 1 },
      completedTurns: { turn_1: { turnKey: "turn_1", completedAt: savedAt } }, summary: { count: 1 } },
    sync: { gameRevision: 1, trainingRevision: 1, gameOwnerSessionId: gameSessionId,
      trainingOwnerSessionId: trainingSessionId, gameOwnerUpdatedAt: savedAt, trainingOwnerUpdatedAt: savedAt, updatedAt: savedAt },
  };
  snapshot.meta.retentionBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  await saveLocalGameSnapshot({ database, uid: studentUid, gameId, gameSessionId, trainingSessionId, snapshot, now: savedAt });
  const queueAfterSave = (await database.ref("expiryQueue").get()).val() || {};
  const saveEntry = Object.values(queueAfterSave).find((e) => e.category === "localGames" && e.identity === gameId);
  const due = savedAt + RETENTION_MS;
  assert.equal(saveEntry.expiresAt, due, "save refreshes expiry from latest verified activity");
  // End the session through the real writer path (restamps retentionBytes
  // after removing the session marker) so only retention governs now.
  await endLocalGameSession({ database, uid: studentUid, gameId, gameSessionId, trainingSessionId, now: savedAt });
  assert.equal((await database.ref(`${path}/activeSessions`).get()).exists(), false, "session marker removed at end");
  const early = await permanentlyDeleteLocalGame({ database, uid: studentUid, gameId, now: due - 1, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  const hit = await permanentlyDeleteLocalGame({ database, uid: studentUid, gameId, now: due, deleteEnabled: true });
  assert.equal(hit.deleted, true, JSON.stringify(hit));
  assert.equal((await database.ref(path).get()).exists(), false,
    "parent deletion removes scores/history children with the game record");
});

testOrSkip("wave4: completed saved game expires from its lifecycle stamp under the configured retention", async () => {
  const studentUid = uid("student");
  const gameId = `play_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const path = `liveBoards/${studentUid}/savedPlayGames/${gameId}`;
  addCleanup(path, `liveBoards/${studentUid}`, `adminWatchIndex/savedGames/${studentUid}`, `retentionFences/savedPlayGames/${studentUid}`, "expiryQueue");
  const completedAt = Date.now() - 10 * 60 * 1000;
  const finished = await seedAndRestamp(path, {
    gameId, startingFen: START_FEN, status: "finished", finished: true, completedAt,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moveHistory: [{ san: "e4", from: "e2", to: "e4" }], updatedAt: completedAt,
    retentionLifecycleAt: completedAt, retentionSchemaVersion: 1, retentionBytes: 0
  });
  assert.equal(lifecycleGenerationFor("savedPlayGames", gameId, finished), `${gameId}:${completedAt}`);
  await refreshSavedGameExpiryQueue(studentUid, gameId, finished, database);
  const queue = (await database.ref("expiryQueue").get()).val() || {};
  const entry = Object.values(queue).find((e) => e.category === "savedPlayGames" && e.identity === gameId);
  assert.ok(entry, "completed game queued from lifecycle stamp");
  const due = completedAt + RETENTION_MS;
  assert.equal(entry.expiresAt, due, `completed expiry = completedAt + RETENTION_MS (${RETENTION_MS}ms config)`);
  const early = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: due - 1, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  const hit = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: due, deleteEnabled: true });
  assert.equal(hit.deleted, true, JSON.stringify(hit));
  assert.equal((await database.ref(path).get()).exists(), false, "completed game physically deleted at due time");
});

testOrSkip("wave4-deploy: queue entry for an already-deleted room is stale-removed, fence preserved", async () => {
  const roomId = `room_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  addCleanup(`retentionFences/roomHistory/${roomId}`, `rooms/${roomId}`, "expiryQueue");
  const retiredAt = Date.now() - 72 * 60 * 60 * 1000;
  const marker = { schemaVersion: 1, roomId, status: "cancelled", retiredAt, retentionGeneration: "retired_wave4_deploy" };
  await database.ref(`retentionFences/roomHistory/${roomId}`).set(marker);
  const room = { status: "cancelled", meta: { createdAt: retiredAt - 1000 }, history: {
    move_1: { revision: 1, san: "e4", ts: retiredAt - 500 } } };
  const entry = expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt, room });
  assert.ok(entry, "entry generated while room present");
  await database.ref(`expiryQueue/${entry.key}`).set(entry.value);
  // Room gone (deleted by lifecycle path earlier); scheduled refresh must
  // stale-remove the entry instead of the gate protecting it forever.
  await refreshRoomHistoryExpiryQueue(roomId, database);
  assert.equal((await database.ref(`expiryQueue/${entry.key}`).get()).exists(), false,
    "obsolete roomHistory entry removed");
  const fence = (await database.ref(`retentionFences/roomHistory/${roomId}`).get()).val();
  assert.equal(fence?.status, "cancelled", "anti-resurrection fence preserved");
  assert.equal(fence?.retentionGeneration, "retired_wave4_deploy");
});

testOrSkip("wave5: AdminWatch students sweep removes orphaned entries and protects active sessions", async () => {
  const now = Date.now();
  const staleAt = now - 72 * 60 * 60 * 1000;
  const orphanUid = uid("student");
  const activeUid = uid("student");
  const freshUid = uid("student");
  addCleanup(`adminWatchIndex/students/${orphanUid}`, `adminWatchIndex/students/${activeUid}`,
    `adminWatchIndex/students/${freshUid}`, `presence/${activeUid}`, "retentionRuns/coverageCursors");
  await database.ref(`adminWatchIndex/students/${orphanUid}`).set({ uid: orphanUid, fen: START_FEN, updatedAt: staleAt, source: "student" });
  await database.ref(`adminWatchIndex/students/${activeUid}`).set({ uid: activeUid, fen: START_FEN, updatedAt: staleAt, source: "student" });
  await database.ref(`presence/${activeUid}/connections/c1`).set({ online: true, lastActive: now - 1000 });
  await database.ref(`adminWatchIndex/students/${freshUid}`).set({ uid: freshUid, fen: START_FEN, updatedAt: now - 1000, source: "student" });
  const result = await cleanupStaleAdminWatchStudents({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.removedOrphaned, 1, JSON.stringify(result));
  assert.equal((await database.ref(`adminWatchIndex/students/${orphanUid}`).get()).exists(), false,
    "orphaned stale entry physically removed");
  assert.equal((await database.ref(`adminWatchIndex/students/${activeUid}`).get()).exists(), true,
    "fresh presence protects the entry");
  assert.equal((await database.ref(`adminWatchIndex/students/${freshUid}`).get()).exists(), true,
    "fresh entry kept");
});

testOrSkip("wave6: legacy one-hour queue metadata reconciles to the authoritative 48-hour expiry before deletion", async () => {
  const studentUid = uid("student");
  const gameId = `play_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const path = `liveBoards/${studentUid}/savedPlayGames/${gameId}`;
  addCleanup(path, `liveBoards/${studentUid}`, `retentionFences/savedPlayGames/${studentUid}`, "expiryQueue");
  const completedAt = Date.now() - 2 * 60 * 60 * 1000;
  const finished = await seedAndRestamp(path, {
    gameId, startingFen: START_FEN, status: "finished", finished: true, completedAt,
    fen: START_FEN, moveHistory: [{ san: "e4", from: "e2", to: "e4" }], updatedAt: completedAt,
    retentionLifecycleAt: completedAt, retentionSchemaVersion: 1, retentionBytes: 0
  });
  const entry = expiryQueueEntryFor("savedPlayGames", gameId, studentUid, finished, {});
  assert.ok(entry, "finished game queued from lifecycle stamp");
  const legacyEntry = { ...entry.value, expiresAt: completedAt + 3600000 };
  await database.ref(`expiryQueue/${entry.key}`).set(legacyEntry);
  const recomputed = expiryQueueEntryFor("savedPlayGames", gameId, studentUid, finished, {});
  assert.equal(recomputed.value.expiresAt, completedAt + RETENTION_MS,
    "recomputed expiry follows the authoritative lifecycle stamp under the active policy");
  const early = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: completedAt + 3600000, deleteEnabled: true });
  assert.equal(early.deleted, false, `legacy 1-hour expiry must not delete early: ${JSON.stringify(early)}`);
  assert.equal((await database.ref(path).get()).exists(), true, "record survives its legacy one-hour metadata expiry");
  const hit = await permanentlyDeleteSavedGame({ database, uid: studentUid, gameId, now: completedAt + RETENTION_MS, deleteEnabled: true });
  assert.equal(hit.deleted, true, JSON.stringify(hit));
  assert.equal((await database.ref(path).get()).exists(), false, "record physically deleted at authoritative expiry");
});
