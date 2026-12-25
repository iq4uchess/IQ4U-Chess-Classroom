import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { createHash, randomUUID } from "node:crypto";
import { sha256 } from "../src/shared.js";
import {
  consumeManagementRateLimit,
  deleteRtdbManagementRecords,
  editRtdbManagementRecord,
  isBoundedPlayInvitation,
  isBoundedBoardAnnotation,
  isBoundedSavedPlayGame,
  isBoundedChallenge,
  isIndexablePlayInvitation,
  listRtdbManagementAudit,
  listRtdbManagementDirectory,
  listRtdbManagementRoots,
  readRtdbManagementRecord,
  verifyOperationLease,
  writeBoardAnnotation,
  RTDB_MANAGEMENT_LIMITS
} from "../src/rtdbManagement.js";
import { createPlayInvitation, writeChallenge } from "../src/rooms.js";
import { runManagementAuditRetention } from "../src/rtdbManagementAudit.js";
import { permanentlyDeleteInactiveStudentAnnotation } from "../src/rtdbRetentionCleanup.js";

const PROJECT = "demo-iq4u-admin";
const DATABASE_NAMESPACE = `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing RTDB management Emulator tests outside explicit project ${PROJECT}.`);
}

let app;
let auth;
let database;
let sequence = 0;
const users = [];
const seededPaths = new Set();
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  });
  auth = getAuth(app);
  database = getDatabase(app);
});

after(async () => {
  if (!enabled) return;
  await Promise.all([...seededPaths].map((path) => database.ref(path).remove().catch(() => {})));
  await Promise.all(users.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

async function createActor(label, roles) {
  const uid = `${label}_${Date.now()}_${++sequence}_${randomUUID().slice(0, 8)}`;
  const email = `${uid}@example.test`;
  await auth.createUser({ uid, email, password: "synthetic-only-123" });
  users.push(uid);
  await database.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    revokedAfterAuthTimeSeconds: 0,
    roles
  });
  seededPaths.add(`authorization/users/${uid}`);
  seededPaths.add(`managementRateLimits/${createHash("sha256").update(uid).digest("hex")}`);
  seededPaths.add(`activePlayInvites/${uid}`);
  seededPaths.add(`playInviteAccounts/${uid}`);
  seededPaths.add(`authorization/roomOperations/${uid}`);
  return { uid, email };
}

async function trackOperation(actor, operationId) {
  if (!enabled) return;
  const key = sha256(`${actor.uid}:${operationId}`);
  const statePath = `managementAudit/operationState/${key}`;
  const state = (await database.ref(statePath).get()).val();
  seededPaths.add(statePath);
  seededPaths.add(`managementAudit/operations/${key}`);
  if (state?.startedAt) seededPaths.add(`managementAudit/recent/${String(state.startedAt).padStart(13, "0")}_${key}`);
}

function request(actor, data = {}, authTime = Math.floor(Date.now() / 1000)) {
  return {
    auth: actor ? { uid: actor.uid, token: { auth_time: authTime } } : null,
    data
  };
}

async function makeUncachedLeaseRef(key) {
  const isolatedApp = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `lease-${key}-${randomUUID()}`);
  return { app: isolatedApp, ref: getDatabase(isolatedApp).ref(`managementAudit/operationState/${key}`) };
}

function leaseState(overrides = {}) {
  return {
    callerUid: "lease_test_admin",
    operationId: "lease_operation_123456",
    requestHash: "a".repeat(64),
    opType: "delete",
    path: "playInvites/*",
    status: "started",
    leaseOwner: "lease-owner-a",
    leaseGeneration: 7,
    leaseExpiresAt: Date.now() + 60_000,
    startedAt: Date.now(),
    eventSeq: 1,
    progress: {},
    ...overrides
  };
}

testOrSkip("lease renewal safely handles initially uncached state and rejects missing or stale ownership", {}, async () => {
  const key = randomUUID().replaceAll("-", "");
  const path = `managementAudit/operationState/${key}`;
  seededPaths.add(path);
  await database.ref(path).set(leaseState());

  // The isolated app has no local cache for this record. Its first transaction
  // updater invocation sees null; the null sentinel must force a server retry.
  const uncached = await makeUncachedLeaseRef(key);
  try {
    const claim = { key, stateRef: uncached.ref, owner: "lease-owner-a", generation: 7, state: null };
    await verifyOperationLease(claim);
    assert.equal(claim.state.leaseOwner, "lease-owner-a");
    assert.equal(claim.state.leaseGeneration, 7);
    assert.ok(claim.state.leaseExpiresAt > Date.now());
  } finally {
    await deleteApp(uncached.app);
  }

  const missingKey = randomUUID().replaceAll("-", "");
  seededPaths.add(`managementAudit/operationState/${missingKey}`);
  const missing = await makeUncachedLeaseRef(missingKey);
  try {
    await assert.rejects(verifyOperationLease({
      key: missingKey, stateRef: missing.ref, owner: "lease-owner-a", generation: 7, state: null
    }), (error) => error.code === "aborted");
    assert.equal((await missing.ref.get()).exists(), false, "renewal must not recreate a missing lease");
  } finally {
    await deleteApp(missing.app);
  }

  const staleCases = [
    { name: "expired", stored: leaseState({ leaseExpiresAt: Date.now() - 1 }), owner: "lease-owner-a", generation: 7 },
    { name: "changed owner", stored: leaseState({ leaseOwner: "lease-owner-b" }), owner: "lease-owner-a", generation: 7 },
    { name: "changed generation", stored: leaseState({ leaseGeneration: 8 }), owner: "lease-owner-a", generation: 7 }
  ];
  for (const stale of staleCases) {
    const staleKey = randomUUID().replaceAll("-", "");
    const stalePath = `managementAudit/operationState/${staleKey}`;
    seededPaths.add(stalePath);
    await database.ref(stalePath).set(stale.stored);
    const isolated = await makeUncachedLeaseRef(staleKey);
    try {
      await assert.rejects(verifyOperationLease({
        key: staleKey, stateRef: isolated.ref, owner: stale.owner, generation: stale.generation, state: null
      }), (error) => error.code === "aborted", stale.name);
      const after = (await database.ref(stalePath).get()).val();
      assert.equal(after.leaseOwner, stale.stored.leaseOwner, `${stale.name} owner remains unchanged`);
      assert.equal(after.leaseGeneration, stale.stored.leaseGeneration, `${stale.name} generation remains unchanged`);
      assert.equal(after.leaseExpiresAt, stale.stored.leaseExpiresAt, `${stale.name} expiry remains unchanged`);
    } finally {
      await deleteApp(isolated.app);
    }
  }

  const concurrentKey = randomUUID().replaceAll("-", "");
  const concurrentPath = `managementAudit/operationState/${concurrentKey}`;
  seededPaths.add(concurrentPath);
  await database.ref(concurrentPath).set(leaseState());
  const workerA = await makeUncachedLeaseRef(concurrentKey);
  const workerB = await makeUncachedLeaseRef(concurrentKey);
  try {
    const claims = [workerA, workerB].map(({ ref }) => ({
      key: concurrentKey, stateRef: ref, owner: "lease-owner-a", generation: 7, state: null
    }));
    await Promise.all(claims.map(verifyOperationLease));
    assert.ok(claims.every((claim) => claim.state.leaseOwner === "lease-owner-a" && claim.state.leaseGeneration === 7));
  } finally {
    await Promise.all([deleteApp(workerA.app), deleteApp(workerB.app)]);
  }

  const staleGeneration = await makeUncachedLeaseRef(key);
  try {
    await database.ref(path).update({ leaseOwner: "lease-owner-b", leaseGeneration: 8 });
    await assert.rejects(verifyOperationLease({
      key, stateRef: staleGeneration.ref, owner: "lease-owner-a", generation: 7, state: null
    }), (error) => error.code === "aborted", "a stale execution cannot renew after ownership fencing changes");
  } finally {
    await deleteApp(staleGeneration.app);
  }
});

function inviteId(number) {
  return `i_${Number(number).toString(16).padStart(30, "0")}`;
}

function randomInviteId() {
  return `i_${randomUUID().replaceAll("-", "").slice(0, 30)}`;
}

function makeInvite(id, sender, target, status = "pending", now = Date.now()) {
  const inviterColor = "white";
  const invite = {
    inviteId: id,
    senderUid: sender.uid,
    senderEmail: sender.email,
    targetUid: target.uid,
    targetEmail: target.email,
    inviterColor,
    gameConfig: {
      whiteUid: sender.uid,
      blackUid: target.uid,
      clockMode: "minutes",
      minutes: 10,
      ms: 600_000,
      configuredBy: sender.uid,
      locked: true,
      configuredAt: now
    },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    status,
    createdAt: now,
    expiresAt: now + 5 * 60 * 1000,
    requestHash: "a".repeat(64)
  };
  if (status === "accepting") Object.assign(invite, {
    acceptedBy: target.uid,
    acceptingOperationId: "operation_id_123456",
    roomId: `p_${"b".repeat(30)}`,
    acceptingAt: now + 1
  });
  if (status === "accepted") Object.assign(invite, {
    acceptedBy: target.uid,
    roomId: `p_${"b".repeat(30)}`,
    acceptedAt: now + 2
  });
  if (status === "cancelled") Object.assign(invite, { cancelledAt: now + 1, cancelBy: sender.uid });
  if (status === "declined") Object.assign(invite, { declinedAt: now + 1, declineBy: target.uid });
  if (status === "expired") Object.assign(invite, { expiredAt: now + 1 });
  return invite;
}

test("bounded schema accepts every invitation lifecycle shape written by current Functions", () => {
  const sender = { uid: "sender_uid", email: "sender@example.test" };
  const target = { uid: "target_uid", email: "target@example.test" };
  const statuses = ["pending", "accepting", "accepted", "cancelled", "declined", "expired"];
  for (let index = 0; index < statuses.length; index += 1) {
    assert.equal(isBoundedPlayInvitation(makeInvite(inviteId(900 + index), sender, target, statuses[index])), true);
  }
  assert.equal(isIndexablePlayInvitation(makeInvite(inviteId(909), sender, target)), true);
  const expiredByCancel = makeInvite(inviteId(910), sender, target, "expired");
  expiredByCancel.cancelBy = sender.uid;
  assert.equal(isBoundedPlayInvitation(expiredByCancel), true);
  const expiredByDecline = makeInvite(inviteId(911), sender, target, "expired");
  expiredByDecline.declineBy = target.uid;
  assert.equal(isBoundedPlayInvitation(expiredByDecline), true);
});

test("bounded schema rejects unknown fields, oversized identity fields, and inconsistent lifecycle data", () => {
  const sender = { uid: "sender_uid", email: "sender@example.test" };
  const target = { uid: "target_uid", email: "target@example.test" };
  const base = makeInvite(inviteId(920), sender, target);
  assert.equal(isBoundedPlayInvitation({ ...base, unexpected: true }), false);
  assert.equal(isBoundedPlayInvitation({ ...base, senderEmail: "x".repeat(321) }), false);
  assert.equal(isBoundedPlayInvitation({ ...base, expiresAt: base.expiresAt + 1 }), false);
  assert.equal(isBoundedPlayInvitation(base, inviteId(921)), false);
  const badAcceptance = { ...makeInvite(inviteId(922), sender, target, "accepted"), acceptedBy: sender.uid };
  assert.equal(isBoundedPlayInvitation(badAcceptance), false);
});

test("bounded annotation, challenge, and saved-game schemas admit only supported shapes", () => {
  const now = 1_800_000_000_000;
  const annotation = { shapes: [], updatedBy: "admin_uid", updatedAt: now };
  const challenge = {
    from: "sender_uid", fromEmail: null, roomId: null,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: now, status: "pending", expiresAt: now + 5 * 60_000
  };
  const game = {
    gameId: "play_test_game", status: "finished", finished: true,
    fen: challenge.fen, moveHistory: [], updatedAt: now
  };
  assert.equal(isBoundedBoardAnnotation(annotation, "room", "p_test"), true);
  assert.equal(isBoundedBoardAnnotation({ ...annotation, secret: true }, "room", "p_test"), false);
  assert.equal(isBoundedChallenge(challenge, "sender_uid"), true);
  assert.equal(isBoundedChallenge({ ...challenge, oversized: "x" }, "sender_uid"), false);
  assert.equal(isBoundedSavedPlayGame(game, "play_test_game"), true);
  assert.equal(isBoundedSavedPlayGame({ ...game, retentionLifecycleAt: now }, "play_test_game"), true,
    "the trusted TTL lifecycle marker remains compatible with the canonical management reader");
  assert.equal(isBoundedSavedPlayGame({ ...game, retentionLifecycleAt: "client-time" }, "play_test_game"), false);
  assert.equal(isBoundedSavedPlayGame({ ...game, status: "active" }, "play_test_game"), false);
});

test("read boundary limits are explicit and stable", () => {
  assert.deepEqual(RTDB_MANAGEMENT_LIMITS, {
    maxRequestBytes: 24 * 1024,
    maxResponseBytes: 64 * 1024,
    maxPageSize: 50,
    defaultPageSize: 25,
    maxDirectoryEntryBytes: 256,
    maxPlayInviteBytes: 4 * 1024,
    maxAnnotationBytes: 16 * 1024,
    maxPresenceBytes: 2 * 1024,
    maxProfileBytes: 8 * 1024,
    maxUserRoomBytes: 512,
    maxSavedGameBytes: 512 * 1024,
    maxBulkItems: 20,
    maxRoomHistoryEntryBytes: 4 * 1024,
    maxActiveAnnotationGateMs: 5 * 60 * 1000,
    operationLeaseMs: 2 * 60 * 1000
  });
});

async function seedDirectoryInvite(invite) {
  await database.ref(`playInvites/${invite.inviteId}`).set(invite);
  await database.ref(`managementDirectory/playInvites/${invite.inviteId}`).set({
    inviteId: invite.inviteId,
    createdAt: invite.createdAt
  });
  seededPaths.add(`playInvites/${invite.inviteId}`);
  seededPaths.add(`managementDirectory/playInvites/${invite.inviteId}`);
}

testOrSkip("server registry exposes only the authoritative schema-specific capabilities", {}, async () => {
  const admin = await createActor("registry_admin", { platformAdmin: true });
  const result = await listRtdbManagementRoots(request(admin));

  const inviteRoot = result.roots.find((root) => root.id === "playInvites");
  assert.deepEqual(inviteRoot.capabilities, ["browse", "inspect", "edit", "delete", "cleanup"]);
  assert.equal(result.roots.some((root) => root.id === "authorization" || root.id === "serverSecrets"), false);
  assert.equal(result.pageLimit, 50);
  assert.deepEqual(result.roots.find((root) => root.id === "savedPlayGames").capabilities, ["browse", "inspect", "delete", "cleanup"]);
});

testOrSkip("read callables require an active stored platformAdmin and fresh auth time", {}, async () => {
  const teacher = await createActor("reader_teacher", { teacher: true });
  await assert.rejects(listRtdbManagementRoots(request(teacher)), (error) => error.code === "permission-denied");
  await assert.rejects(listRtdbManagementRoots(request(null)), (error) => error.code === "unauthenticated");

  const spoofed = await createActor("spoofed_admin", { teacher: true });
  await assert.rejects(
    listRtdbManagementRoots({ auth: { uid: spoofed.uid, token: { auth_time: 999, platformAdmin: true } }, data: {} }),
    (error) => error.code === "permission-denied"
  );

  const revoked = await createActor("revoked_admin", { platformAdmin: true });
  await database.ref(`authorization/users/${revoked.uid}/revokedAfterAuthTimeSeconds`).set(200);
  await assert.rejects(listRtdbManagementRoots(request(revoked, {}, 200)), (error) => error.code === "permission-denied");

  const disabled = await createActor("disabled_admin", { platformAdmin: true });
  await database.ref(`authorization/users/${disabled.uid}/accountStatus`).set("disabled");
  await assert.rejects(listRtdbManagementRoots(request(disabled)), (error) => error.code === "permission-denied");
});

testOrSkip("directory pagination is bounded, stable, and ignores unindexed canonical data", {}, async () => {
  const admin = await createActor("page_admin", { platformAdmin: true });
  const sender = await createActor("page_sender", { student: true });
  const target = await createActor("page_target", { student: true });
  const updates = {};
  for (let index = 1; index <= 53; index += 1) {
    const id = randomInviteId();
    const invite = makeInvite(id, sender, target, "pending", 1_700_000_000_000 + index);
    updates[`playInvites/${id}`] = invite;
    updates[`managementDirectory/playInvites/${id}`] = { inviteId: id, createdAt: invite.createdAt };
    seededPaths.add(`playInvites/${id}`);
    seededPaths.add(`managementDirectory/playInvites/${id}`);
  }
  const unindexedId = randomInviteId();
  updates[`playInvites/${unindexedId}`] = { payload: "x".repeat(200_000) };
  seededPaths.add(`playInvites/${unindexedId}`);
  await database.ref().update(updates);

  const first = await listRtdbManagementDirectory(request(admin, { rootId: "playInvites", limit: 50 }));
  const second = await listRtdbManagementDirectory(request(admin, { rootId: "playInvites", cursor: first.nextCursor, limit: 50 }));
  assert.equal(first.entries.length, 50);
  assert.equal(first.hasMore, true);
  assert.equal(second.entries.length, 3);
  assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.entries, ...second.entries].map((entry) => entry.inviteId)).size, 53);
  assert.equal(Buffer.byteLength(JSON.stringify(first), "utf8") < RTDB_MANAGEMENT_LIMITS.maxResponseBytes, true);
  assert.equal([...first.entries, ...second.entries].some((entry) => entry.inviteId === unindexedId), false);
});

testOrSkip("unknown roots, malformed cursors, invalid page limits, and oversized requests are denied", {}, async () => {
  const admin = await createActor("validation_admin", { platformAdmin: true });
  const knownRoomRequired = await listRtdbManagementDirectory(request(admin, { rootId: "rooms" }));
  assert.equal(knownRoomRequired.requiresKnownId, true);
  await assert.rejects(
    listRtdbManagementDirectory(request(admin, { rootId: "playInvites", cursor: "../rooms" })),
    (error) => error.code === "invalid-argument"
  );
  await assert.rejects(
    listRtdbManagementDirectory(request(admin, { rootId: "playInvites", limit: 51 })),
    (error) => error.code === "invalid-argument"
  );
  await assert.rejects(
    readRtdbManagementRecord(request(admin, { rootId: "serverSecrets", id: inviteId(1) })),
    (error) => error.code === "permission-denied"
  );
  await assert.rejects(
    listRtdbManagementRoots(request(admin, { unexpected: "x".repeat(25 * 1024) })),
    (error) => error.code === "invalid-argument"
  );
});

testOrSkip("record reader accepts current invitation lifecycle shapes and rejects malformed or unindexed records", {}, async () => {
  const admin = await createActor("record_admin", { platformAdmin: true });
  const sender = await createActor("record_sender", { student: true });
  const target = await createActor("record_target", { student: true });
  const statuses = ["pending", "accepting", "accepted", "cancelled", "declined", "expired"];

  for (let index = 0; index < statuses.length; index += 1) {
    const invite = makeInvite(inviteId(100 + index), sender, target, statuses[index]);
    assert.equal(isBoundedPlayInvitation(invite), true, `expected ${statuses[index]} invitation to be in the read schema`);
    await seedDirectoryInvite(invite);
    const result = await readRtdbManagementRecord(request(admin, { rootId: "playInvites", id: invite.inviteId }));
    assert.deepEqual(result.record, invite);
  }

  const unindexed = makeInvite(inviteId(200), sender, target);
  await database.ref(`playInvites/${unindexed.inviteId}`).set(unindexed);
  seededPaths.add(`playInvites/${unindexed.inviteId}`);
  await assert.rejects(
    readRtdbManagementRecord(request(admin, { rootId: "playInvites", id: unindexed.inviteId })),
    (error) => error.code === "not-found"
  );

  const oversized = makeInvite(inviteId(202), sender, target);
  oversized.senderEmail = "x".repeat(321);
  await database.ref(`playInvites/${oversized.inviteId}`).set(oversized);
  await database.ref(`managementDirectory/playInvites/${oversized.inviteId}`).set({ inviteId: oversized.inviteId, createdAt: oversized.createdAt });
  seededPaths.add(`playInvites/${oversized.inviteId}`);
  seededPaths.add(`managementDirectory/playInvites/${oversized.inviteId}`);
  await assert.rejects(
    readRtdbManagementRecord(request(admin, { rootId: "playInvites", id: oversized.inviteId })),
    (error) => error.code === "failed-precondition"
  );

  const malformed = makeInvite(inviteId(201), sender, target);
  malformed.unexpectedField = "not in the allowlist";
  await database.ref(`playInvites/${malformed.inviteId}`).set(malformed);
  await database.ref(`managementDirectory/playInvites/${malformed.inviteId}`).set({ inviteId: malformed.inviteId, createdAt: malformed.createdAt });
  seededPaths.add(`playInvites/${malformed.inviteId}`);
  seededPaths.add(`managementDirectory/playInvites/${malformed.inviteId}`);
  await assert.rejects(
    readRtdbManagementRecord(request(admin, { rootId: "playInvites", id: malformed.inviteId })),
    (error) => error.code === "failed-precondition"
  );
});

testOrSkip("new canonical invitation and directory row are atomic and retries remain idempotent", {}, async () => {
  const sender = await createActor("create_sender", { student: true });
  const target = await createActor("create_target", { student: true });
  const admin = await createActor("create_admin", { platformAdmin: true });
  const operationId = `create_${randomUUID().replaceAll("-", "")}`;
  const data = { operationId, targetUid: target.uid, inviterColor: "white", clockMode: "minutes", minutes: 10 };

  const first = await createPlayInvitation(request(sender, data));
  const second = await createPlayInvitation(request(sender, data));
  assert.equal(first.inviteId, second.inviteId);
  const canonical = (await database.ref(`playInvites/${first.inviteId}`).get()).val();
  const directory = (await database.ref(`managementDirectory/playInvites/${first.inviteId}`).get()).val();
  assert.equal(isBoundedPlayInvitation(canonical, first.inviteId), true);
  assert.deepEqual(directory, { inviteId: first.inviteId, createdAt: canonical.createdAt });
  const directoryPage = await listRtdbManagementDirectory(request(admin, { rootId: "playInvites", limit: 50 }));
  let foundInvite = directoryPage.entries.some((entry) => entry.inviteId === first.inviteId);
  let cursor = directoryPage.nextCursor;
  while (!foundInvite && cursor) {
    const nextPage = await listRtdbManagementDirectory(request(admin, { rootId: "playInvites", limit: 50, cursor }));
    foundInvite = nextPage.entries.some((entry) => entry.inviteId === first.inviteId);
    cursor = nextPage.nextCursor;
  }
  assert.equal(foundInvite, true);
  seededPaths.add(`playInvites/${first.inviteId}`);
  seededPaths.add(`managementDirectory/playInvites/${first.inviteId}`);
});

testOrSkip("pending invitations support expected-version edits; terminal bulk deletion is permanent and idempotent", {}, async () => {
  const admin = await createActor("mutation_admin", { platformAdmin: true });
  const sender = await createActor("mutation_sender", { student: true });
  const target = await createActor("mutation_target", { student: true });
  const idA = inviteId(701);
  const idB = inviteId(702);
  const inviteA = makeInvite(idA, sender, target, "cancelled");
  const inviteB = makeInvite(idB, sender, target, "declined");
  await Promise.all([seedDirectoryInvite(inviteA), seedDirectoryInvite(inviteB)]);
  for (const uid of [sender.uid, target.uid]) {
    seededPaths.add(`playInviteAccounts/${uid}/${idA}`);
    seededPaths.add(`playInviteAccounts/${uid}/${idB}`);
    seededPaths.add(`activePlayInvites/${uid}`);
  }
  await database.ref(`playInviteAccounts/${sender.uid}/${idA}`).set({ inviteId: idA });
  await database.ref(`playInviteAccounts/${target.uid}/${idA}`).set({ inviteId: idA });
  await database.ref(`activePlayInvites/${sender.uid}`).set({ inviteId: idA });

  const operationId = `delete_${randomUUID().replaceAll("-", "")}`;
  const items = [
    { id: idA, expectedHash: sha256(inviteA) },
    { id: idB, expectedHash: sha256(inviteB) }
  ];
  const requestData = { rootId: "playInvites", items, confirmToken: "DELETE 2 PLAY INVITATIONS", operationId };
  const first = await deleteRtdbManagementRecords(request(admin, requestData));
  const retry = await deleteRtdbManagementRecords(request(admin, requestData));
  await trackOperation(admin, operationId);
  assert.equal(first.deleted, 2);
  assert.deepEqual(retry, first);
  assert.equal((await database.ref(`playInvites/${idA}`).get()).exists(), false);
  assert.equal((await database.ref(`playInvites/${idB}`).get()).exists(), false);
  assert.equal((await database.ref(`managementDirectory/playInvites/${idA}`).get()).exists(), false);
  assert.equal((await database.ref(`playInviteAccounts/${sender.uid}/${idA}`).get()).exists(), false);
  assert.equal((await database.ref(`activePlayInvites/${sender.uid}`).get()).exists(), false);
});

testOrSkip("record replacement after preview is retained and concurrent duplicate deletes cannot double-claim", {}, async () => {
  const admin = await createActor("conditional_delete_admin", { platformAdmin: true });
  const sender = await createActor("conditional_delete_sender", { student: true });
  const target = await createActor("conditional_delete_target", { student: true });
  const id = randomInviteId();
  const original = makeInvite(id, sender, target, "cancelled");
  await seedDirectoryInvite(original);
  const replacement = { ...original, cancelledAt: original.cancelledAt + 1 };
  await database.ref(`playInvites/${id}`).set(replacement);

  const staleResult = await deleteRtdbManagementRecords(request(admin, {
    rootId: "playInvites",
    items: [{ id, expectedHash: sha256(original) }],
    confirmToken: "DELETE 1 PLAY INVITATIONS",
    operationId: `replace_${randomUUID().replaceAll("-", "")}`
  }));
  assert.equal(staleResult.changed, 1);
  assert.deepEqual((await database.ref(`playInvites/${id}`).get()).val(), replacement);

  const duplicateAdmin = await createActor("duplicate_delete_admin", { platformAdmin: true });
  const duplicateId = randomInviteId();
  const duplicate = makeInvite(duplicateId, sender, target, "declined");
  await seedDirectoryInvite(duplicate);
  const operationId = `duplicate_${randomUUID().replaceAll("-", "")}`;
  const payload = {
    rootId: "playInvites",
    items: [{ id: duplicateId, expectedHash: sha256(duplicate) }],
    confirmToken: "DELETE 1 PLAY INVITATIONS",
    operationId
  };
  const outcomes = await Promise.allSettled([
    deleteRtdbManagementRecords(request(duplicateAdmin, payload)),
    deleteRtdbManagementRecords(request(duplicateAdmin, payload))
  ]);
  const completed = outcomes.filter((outcome) => outcome.status === "fulfilled");
  const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
  assert.ok(completed.length >= 1);
  assert.ok(rejected.every(({ reason }) => ["aborted", "already-exists"].includes(reason.code)),
    `duplicate claim returned unexpected errors: ${rejected.map(({ reason }) => reason.code).join(", ")}`);
  assert.equal((await database.ref(`playInvites/${duplicateId}`).get()).exists(), false);
  const state = (await database.ref(`managementAudit/operationState/${sha256(`${duplicateAdmin.uid}:${operationId}`)}`).get()).val();
  assert.equal(state.status, "completed");
  assert.equal(state.result.deleted, 1);
});

testOrSkip("audit-start failure prevents deletion and final-audit failure preserves a completed non-replayable result", {}, async () => {
  const admin = await createActor("audit_fault_admin", { platformAdmin: true });
  const sender = await createActor("audit_fault_sender", { student: true });
  const target = await createActor("audit_fault_target", { student: true });

  const startId = randomInviteId();
  const startInvite = makeInvite(startId, sender, target, "cancelled");
  await seedDirectoryInvite(startInvite);
  const startOperationId = `audit_start_${randomUUID().replaceAll("-", "")}`;
  const startKey = sha256(`${admin.uid}:${startOperationId}`);
  const conflictingStartPath = `managementAudit/operations/${startKey}/events/00000001`;
  await database.ref(conflictingStartPath).set({ operationId: "different-operation", eventType: "conflict", eventSeq: 1 });
  seededPaths.add(conflictingStartPath);
  await assert.rejects(deleteRtdbManagementRecords(request(admin, {
    rootId: "playInvites", items: [{ id: startId, expectedHash: sha256(startInvite) }],
    confirmToken: "DELETE 1 PLAY INVITATIONS", operationId: startOperationId
  })), (error) => error.code === "data-loss");
  assert.equal((await database.ref(`playInvites/${startId}`).get()).exists(), true);

  const finalId = randomInviteId();
  const finalInvite = makeInvite(finalId, sender, target, "declined");
  await seedDirectoryInvite(finalInvite);
  const finalOperationId = `audit_final_${randomUUID().replaceAll("-", "")}`;
  const finalKey = sha256(`${admin.uid}:${finalOperationId}`);
  const conflictingFinalPath = `managementAudit/operations/${finalKey}/events/00000003`;
  await database.ref(conflictingFinalPath).set({ operationId: "different-operation", eventType: "conflict", eventSeq: 3 });
  seededPaths.add(conflictingFinalPath);
  await assert.rejects(deleteRtdbManagementRecords(request(admin, {
    rootId: "playInvites", items: [{ id: finalId, expectedHash: sha256(finalInvite) }],
    confirmToken: "DELETE 1 PLAY INVITATIONS", operationId: finalOperationId
  })), (error) => error.code === "data-loss");
  assert.equal((await database.ref(`playInvites/${finalId}`).get()).exists(), false, "the application record is physically removed");
  const completedStatePath = `managementAudit/operationState/${finalKey}`;
  seededPaths.add(completedStatePath);
  const state = (await database.ref(completedStatePath).get()).val();
  assert.equal(state.status, "completed");
  assert.equal(state.result.deleted, 1);
  assert.equal((await database.ref(conflictingFinalPath).get()).val().eventType, "conflict",
    "unresolved immutable audit evidence is preserved for reconciliation");
});

testOrSkip("challenge deletion removes the record and a new gated challenge is a distinct fresh write", {}, async () => {
  const admin = await createActor("challenge_admin", { platformAdmin: true });
  const sender = await createActor("challenge_sender", { student: true });
  const target = await createActor("challenge_target", { student: true });
  const now = Date.now();
  const challenge = { from: sender.uid, fromEmail: sender.email, roomId: null,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: now - 1_000, status: "cancelled", expiresAt: now - 1, cancelledAt: now - 500 };
  const path = `challenges/${target.uid}/${sender.uid}`;
  await database.ref(path).set(challenge);
  seededPaths.add(path);

  const page = await listRtdbManagementDirectory(request(admin, { rootId: "challenges", targetUid: target.uid }));
  assert.equal(page.entries[0].canDelete, true);
  const operationId = `challenge_delete_${randomUUID().replaceAll("-", "")}`;
  const deleteRequest = { rootId: "challenges", items: [{ targetUid: target.uid, challengeId: sender.uid, expectedHash: page.entries[0].versionHash }], confirmToken: "DELETE 1 TERMINAL CHALLENGES", operationId };
  const result = await deleteRtdbManagementRecords(request(admin, deleteRequest));
  await trackOperation(admin, operationId);
  const markerPath = `managementDeletedChallenges/${target.uid}/${sender.uid}`;
  seededPaths.add(markerPath);
  assert.equal(result.deleted, 1);
  assert.equal((await database.ref(path).get()).exists(), false);
  assert.equal((await database.ref(markerPath).get()).val().status, "deleted");

  const freshOperation = `challenge_new_${randomUUID().replaceAll("-", "")}`;
  await writeChallenge(request(sender, { targetUid: target.uid, roomId: null, fen: challenge.fen, expiresAt: Date.now() + 5 * 60_000, operationId: freshOperation }));
  assert.equal((await database.ref(path).get()).val().status, "pending");
  assert.equal((await database.ref(markerPath).get()).exists(), false);
});

testOrSkip("room history cleanup is terminal-only, exact-key, and protects the initial sentinel", {}, async () => {
  const admin = await createActor("history_admin", { platformAdmin: true });
  const roomId = `p_${"c".repeat(30)}`;
  const roomPath = `rooms/${roomId}`;
  const now = Date.now();
  const history = { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ts: now - 100 };
  await database.ref(roomPath).set({ roomType: "playInvite", status: "expired", meta: { createdAt: now - 600_000, inviteExpiresAt: now - 1 }, history: { initial: { fen: history.fen, ts: now - 600_000 }, old_move: history } });
  seededPaths.add(roomPath);
  const page = await listRtdbManagementDirectory(request(admin, { rootId: "rooms", roomId, node: "history" }));
  assert.equal(page.terminal, true);
  assert.equal(page.entries.find((entry) => entry.id === "initial").canDelete, false);
  const item = page.entries.find((entry) => entry.id === "old_move");
  const operationId = `history_delete_${randomUUID().replaceAll("-", "")}`;
  const result = await deleteRtdbManagementRecords(request(admin, { rootId: "rooms", items: [{ roomId, node: "history", id: item.id, expectedHash: item.versionHash }], confirmToken: "DELETE 1 ROOM HISTORY RECORDS", operationId }));
  await trackOperation(admin, operationId);
  const markerPath = `managementDeletedRoomHistory/${roomId}/history/old_move`;
  seededPaths.add(markerPath);
  assert.equal(result.deleted, 1);
  assert.equal((await database.ref(`${roomPath}/history/old_move`).get()).exists(), false);
  assert.equal((await database.ref(markerPath).get()).val().status, "deleted");
  assert.equal((await database.ref(`${roomPath}/history/initial`).get()).exists(), true);
});

testOrSkip("finished saved-game deletion removes canonical and derived rows", {}, async () => {
  const admin = await createActor("archive_admin", { platformAdmin: true });
  const owner = await createActor("archive_owner", { student: true });
  const gameId = `play_${randomUUID().replaceAll("-", "")}`;
  const now = Date.now();
  const game = {
    gameId,
    status: "finished",
    finished: true,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moves: "",
    legalPlies: 0,
    retentionSchemaVersion: 2,
    retentionLifecycleAt: now,
    completedAt: now,
    expiresAt: now + 48 * 60 * 60 * 1000,
    scoresByPly: { 2: { turnKey: "turn_2", completedAt: now, winningAccuracyCpl: 0, qualityTag: "best" } },
    updatedAt: now
  };
  const canonical = `liveBoards/${owner.uid}/savedPlayGames/${gameId}`;
  const directory = `managementDirectory/savedPlayGames/${owner.uid}/${gameId}`;
  const derived = `adminWatchIndex/savedGames/${owner.uid}/${gameId}`;
  await database.ref(canonical).set(game);
  await database.ref(directory).set({ gameId, finished: true, status: "finished", updatedAt: now, moveCount: 0 });
  await database.ref(derived).set({ gameId, ownerUid: owner.uid, updatedAt: now });
  seededPaths.add(canonical); seededPaths.add(directory); seededPaths.add(derived);
  const page = await listRtdbManagementDirectory(request(admin, { rootId: "savedPlayGames", ownerUid: owner.uid }));
  const entry = page.entries[0];
  const operationId = `archive_delete_${randomUUID().replaceAll("-", "")}`;
  const result = await deleteRtdbManagementRecords(request(admin, { rootId: "savedPlayGames", items: [{ ownerUid: owner.uid, gameId, expectedHash: entry.versionHash }], confirmToken: "DELETE 1 FINISHED GAMES", operationId }));
  await trackOperation(admin, operationId);
  seededPaths.add(`managementDeletedPlayGames/${owner.uid}/${gameId}`);
  assert.equal(result.deleted, 1);
  assert.equal((await database.ref(canonical).get()).exists(), false);
  assert.equal((await database.ref(directory).get()).exists(), false);
  assert.equal((await database.ref(derived).get()).exists(), false);
  assert.equal((await database.ref(`managementDeletedPlayGames/${owner.uid}/${gameId}`).get()).val().status, "deleted");
  assert.equal((await database.ref(`studentLearningRecords/${owner.uid}`).get()).exists(), false,
    "manual gameplay deletion does not create an obsolete permanent archive");
});

testOrSkip("room annotation writes preserve authenticated board access and terminal edits are version-checked", {}, async () => {
  const admin = await createActor("annotation_admin", { platformAdmin: true });
  const roomId = `p_${"d".repeat(30)}`;
  const roomPath = `rooms/${roomId}`;
  const now = Date.now();
  await database.ref(roomPath).set({ roomType: "adminMatch", status: "active", ownerUid: admin.uid, participants: { [admin.uid]: true }, meta: { createdBy: admin.uid, createdAt: now - 1 } });
  seededPaths.add(roomPath);
  await writeBoardAnnotation(request(admin, { scope: "room", id: roomId, shapes: [] }));
  const annotationPath = `boardAnnotations/rooms/${roomId}`;
  const directoryPath = `managementDirectory/boardAnnotations/room_${roomId}`;
  seededPaths.add(annotationPath); seededPaths.add(directoryPath);
  const initial = (await database.ref(annotationPath).get()).val();
  const preTerminalEdit = editRtdbManagementRecord(request(admin, { rootId: "boardAnnotations", scope: "room", id: roomId, field: "shapes", value: [], expectedHash: sha256(initial), operationId: `annotation_active_${randomUUID().replaceAll("-", "")}` }));
  await assert.rejects(preTerminalEdit, (error) => error.code === "failed-precondition");
  const terminalAt = Date.now();
  await database.ref(roomPath).update({ status: "ended", requests: { gameResult: { type: "timeout", winnerColor: "white", by: admin.uid, ts: terminalAt } } });
  const editOperationId = `annotation_edit_${randomUUID().replaceAll("-", "")}`;
  const edit = await editRtdbManagementRecord(request(admin, { rootId: "boardAnnotations", scope: "room", id: roomId, field: "shapes", value: [{ orig: "a1", dest: "a2", brush: "green" }], expectedHash: sha256(initial), operationId: editOperationId }));
  await trackOperation(admin, editOperationId);
  assert.ok(edit.newVersionHash);

  const student = await createActor("annotation_student", { student: true });
  const studentAnnotationPath = `boardAnnotations/students/${student.uid}`;
  const studentDirectoryPath = `managementDirectory/boardAnnotations/student_${student.uid}`;
  const studentFencePath = `retentionFences/boardAnnotations/students/${student.uid}`;
  seededPaths.add(studentAnnotationPath); seededPaths.add(studentDirectoryPath); seededPaths.add(studentFencePath);
  seededPaths.add(`managementGates/boardAnnotations/student/${student.uid}`);
  await writeBoardAnnotation(request(student, { scope: "student", id: student.uid, shapes: [] }));
  const inactiveAt = Date.now() - 49 * 60 * 60 * 1000;
  await database.ref(studentAnnotationPath).update({ updatedAt: inactiveAt });
  const removed = await permanentlyDeleteInactiveStudentAnnotation({ database, uid: student.uid, now: Date.now(), deleteEnabled: true });
  assert.equal(removed.deleted, true);
  const deletedFence = (await database.ref(studentFencePath).get()).val();
  await assert.rejects(writeBoardAnnotation(request(student, { scope: "student", id: student.uid, shapes: [], clientAt: deletedFence.deletedAt - 1 })),
    (error) => error.code === "failed-precondition");
  const firstFreshEditAt = Date.now();
  await writeBoardAnnotation(request(student, { scope: "student", id: student.uid, shapes: [], clientAt: firstFreshEditAt }));
  const reopenedFence = (await database.ref(studentFencePath).get()).val();
  assert.equal(reopenedFence.status, "reopened", "a new authenticated student edit reopens the retired annotation path");
  assert.ok(reopenedFence.generation > deletedFence.generation, "reopening advances the writer generation");
  await writeBoardAnnotation(request(student, { scope: "student", id: student.uid, shapes: [{ orig: "a1", dest: "a2", brush: "green" }], clientAt: firstFreshEditAt + 1 }));
  await assert.rejects(writeBoardAnnotation(request(student, { scope: "student", id: student.uid, shapes: [], clientAt: firstFreshEditAt })),
    (error) => error.code === "failed-precondition");
  assert.equal((await database.ref(studentAnnotationPath).child("shapes").get()).val()?.[0]?.orig, "a1",
    "a replayed older callable request cannot replace a later annotation edit");
  await database.ref(studentAnnotationPath).update({ updatedAt: Date.now() - 49 * 60 * 60 * 1000 });
  const removedAgain = await permanentlyDeleteInactiveStudentAnnotation({ database, uid: student.uid, now: Date.now(), deleteEnabled: true });
  assert.equal(removedAgain.deleted, true, "the reopened annotation can be cleaned after its own inactivity interval");
  const secondDeletedFence = (await database.ref(studentFencePath).get()).val();
  assert.equal(secondDeletedFence.status, "permanent");
  assert.ok(secondDeletedFence.generation > reopenedFence.generation, "a later cleanup fences the new annotation generation");
});

testOrSkip("distributed directory token bucket rejects the 21st simultaneous request", {}, async () => {
  const admin = await createActor("rate_admin", { platformAdmin: true });
  const fixedNow = 1_800_000_000_000;
  const outcomes = await Promise.allSettled(Array.from({ length: 21 }, () =>
    consumeManagementRateLimit(admin.uid, "directory", fixedNow)));

  assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 20);
  assert.equal(outcomes.filter((result) => result.status === "rejected" && result.reason.code === "resource-exhausted").length, 1);
});

