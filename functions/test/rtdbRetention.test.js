import test from "node:test";
import assert from "node:assert/strict";
import { permanentlyDeleteClosedInvitation, permanentlyDeleteClosedChallenge, permanentlyDeleteClosedRoomAnnotation,
  permanentlyDeleteSavedGame, permanentlyDeleteLocalGame, permanentlyDeleteRetiredRoomHistory,
  permanentlyDeleteExpiredRoomActivity, permanentlyDeleteExpiredRoomLink,
  permanentlyDeleteExpiredVoiceCall } from "../src/rtdbRetentionCleanup.js";
import { databaseInstanceId, firebaseAdminInitializationOptions, RETENTION_MS } from "../src/shared.js";
import { enrollMissingRetentionCoverage, cleanupExpiredMutationLocks, cleanupDanglingLocalGameIndexPointers, cleanupStalePresenceConnections, cleanupStaleRoomReferences, cleanupStaleLiveBoardState, cleanupStaleAdminWatchStudents, abandonedSavedQueueEntry, shellSavedQueueEntry, isShellSavedRecord } from "../src/retentionCoverage.js";
import { RETENTION_ANCHOR_MS, RETENTION_PAGE_SIZE, RETENTION_MAX_PAGES, RETENTION_DELETE_BATCH_SIZE, RETENTION_CATEGORIES,
  eligibleAtFromVerifiedTimestamp, scheduledSlot, expiryQueueEntryFor, expiryQueueKey,
  refreshInvitationExpiryQueue, refreshChallengeExpiryQueue, retentionCursorAfterRun,
  listDryRunCandidates, runScheduledRetention, removeExpiredRoomGameRequest, cleanupOrphanTeachingLocks, cleanupExpiredManagementGates, retentionDiscoveryHorizonMs, lifecycleGenerationFor, isAnchorEligibleScheduleTime, normalizeScheduleTimeToMinute, isRetentionEmergencyDisabled } from "../src/rtdbRetention.js";

function stampSavedGameLifecycle(record, completedAt) {
  const next = pruneEmptyRtdbObjects({ ...record, retentionLifecycleAt: completedAt, retentionSchemaVersion: 1, retentionBytes: 0 });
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
  next.meta.retentionGeneration = "generation_local_1";
  next.meta.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.meta.retentionBytes === size) break;
    next.meta.retentionBytes = size;
  }
  return next;
}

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

test("hourly slots are monotonic epoch hours anchored to the documented IST start", () => {
  const slotAt = (iso) => Math.floor(Date.parse(iso) / (60 * 60 * 1000));
  assert.equal(scheduledSlot("2026-12-06T02:30:00.000Z"), slotAt("2026-12-06T02:30:00.000Z"));
  assert.equal(scheduledSlot("2026-12-06T03:30:00.000Z"), slotAt("2026-12-06T02:30:00.000Z") + 1);
  assert.equal(scheduledSlot("2026-12-07T02:30:00.000Z"), slotAt("2026-12-07T02:30:00.000Z"));
  assert.equal(scheduledSlot("2026-12-04T02:30:00.000Z"), null);
  assert.equal(new Date(RETENTION_ANCHOR_MS).toISOString(), "2026-12-06T02:30:00.000Z");
});

test("Functions emulator trigger instance uses the same explicit RTDB namespace as the tests", () => {
  const keys = ["FIREBASE_DATABASE_EMULATOR_HOST", "GCLOUD_PROJECT", "RTDB_EMULATOR_NAMESPACE", "FIREBASE_CONFIG"];
  const prior = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
    process.env.GCLOUD_PROJECT = "demo-iq4u-admin";
    process.env.RTDB_EMULATOR_NAMESPACE = "demo-iq4u-admin-default-rtdb";
    assert.equal(databaseInstanceId(), "demo-iq4u-admin-default-rtdb");
    assert.equal(firebaseAdminInitializationOptions({
      FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000",
      GCLOUD_PROJECT: "demo-iq4u-admin",
      RTDB_EMULATOR_NAMESPACE: "demo-iq4u-admin-default-rtdb",
      FIREBASE_CONFIG: JSON.stringify({ projectId: "demo-iq4u-admin", databaseURL: "https://demo-iq4u-admin.firebaseio.com" })
    }).databaseURL, "http://127.0.0.1:9000?ns=demo-iq4u-admin-default-rtdb",
    "emulator configuration must use the explicit demo namespace");
    assert.deepEqual(firebaseAdminInitializationOptions({
      FIREBASE_CONFIG: JSON.stringify({ projectId: "iq-4u-chess-classroom", databaseURL: "https://iq-4u-chess-classroom-default-rtdb.firebaseio.com" })
    }), {
      projectId: "iq-4u-chess-classroom",
      databaseURL: "https://iq-4u-chess-classroom-default-rtdb.firebaseio.com"
    }, "production Admin initialization continues using Firebase-provided configuration");
  } finally {
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});

test("discovery horizon bridges legacy 48-hour queue entries under temporary retention", () => {
  assert.equal(retentionDiscoveryHorizonMs(), Math.max(0, 48 * 60 * 60 * 1000 - RETENTION_MS));
  assert.equal(retentionDiscoveryHorizonMs(48 * 60 * 60 * 1000), 0);
  assert.equal(retentionDiscoveryHorizonMs(72 * 60 * 60 * 1000), 0);
});

test("eligibleAt adds the configured retention exactly once and rejects unknown time", () => {
  assert.equal(eligibleAtFromVerifiedTimestamp(1_000), 1_000 + RETENTION_MS);
  assert.equal(eligibleAtFromVerifiedTimestamp("bad"), null);
  assert.equal(eligibleAtFromVerifiedTimestamp(0), null);
  assert.notEqual(expiryQueueKey("challenges", "sender_1", "created:1", "target_1"),
    expiryQueueKey("challenges", "sender_1", "created:1", "target_2"),
  "challenge queue keys include the canonical target and cannot collide across owners");
});

test("retention discovery covers gameplay lifecycle categories with bounded pages and batches", () => {
  assert.deepEqual(RETENTION_CATEGORIES, ["playInvites", "challenges", "localGames", "savedPlayGames",
    "studentAnnotations", "roomAnnotations", "roomHistory", "roomLifecycle", "roomLinks", "tacticsReview"]);
  assert.equal(RETENTION_PAGE_SIZE, 100);
  assert.equal(RETENTION_MAX_PAGES, 100);
  assert.equal(RETENTION_DELETE_BATCH_SIZE, 10_000);
});

test("an unstarted bounded cleanup batch retains its input cursor instead of skipping due rows", () => {
  const startCursor = { expiresAt: 1_800_000_000_000, key: "q_prior" };
  const discoveryCursor = { expiresAt: 1_800_000_000_100, key: "q_last_discovered" };
  assert.deepEqual(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 100,
    processingCursor: null, discoveryCursor, startCursor }), startCursor);
  assert.deepEqual(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 100,
    processingCursor: { expiresAt: 1_800_000_000_050, key: "q_processed" }, discoveryCursor, startCursor }),
  { expiresAt: 1_800_000_000_050, key: "q_processed" });
  assert.deepEqual(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 0,
    processingCursor: null, discoveryCursor: null, startCursor }), null);
});

test("dry-run discovery applies the database limit before reading and performs no writes", async () => {
  const limits = [];
  let writes = 0;
  const database = { ref(path) {
    assert.equal(path, "expiryQueue");
    const query = {
      orderByChild(field) { assert.equal(field, "expiresAt"); return this; },
      startAt() { return this; }, endAt() { return this; }, startAfter() { return this; },
      limitToFirst(count) { limits.push(count); return this; },
      async get() { return { forEach() {} }; },
      set() { writes += 1; }, remove() { writes += 1; }
    };
    return query;
  } };
  const result = await listDryRunCandidates({ database, now: Date.now(), maxPages: 1 });
  assert.equal(result.candidateCount, 0);
  assert.deepEqual(limits, [RETENTION_PAGE_SIZE]);
  assert.equal(writes, 0);
});

test("bounded queue discovery paginates equal expiry values and rotates past retained rows", async () => {
  const now = Date.now();
  const children = Object.fromEntries(Array.from({ length: 230 }, (_, index) => {
    const key = `q_${String(index).padStart(40, "0")}`;
    const generation = `generation_${index}`;
    return [expiryQueueKey("playInvites", `invite_${index}`, generation), { schemaVersion: 1,
      category: "playInvites", identity: `invite_${index}`, expiresAt: now - 1, generation, phase: "retention" }];
  }));
  const database = { ref(path) {
    assert.equal(path, "expiryQueue");
    return {
      orderByChild(field) { assert.equal(field, "expiresAt"); return this; }, startAt() { return this; }, endAt() { return this; },
      startAfter(expiresAt, key) { this.cursor = { expiresAt, key }; return this; },
      limitToFirst(count) { this.bound = count; return this; },
      async get() {
        const sorted = Object.entries(children).filter(([, value]) => value.expiresAt <= now)
          .sort(([aKey, a], [bKey, b]) => a.expiresAt - b.expiresAt || aKey.localeCompare(bKey));
        const after = this.cursor ? sorted.filter(([key, value]) => value.expiresAt > this.cursor.expiresAt
          || (value.expiresAt === this.cursor.expiresAt && key > this.cursor.key)) : sorted;
        const page = after.slice(0, this.bound);
        return { forEach(callback) { for (const [key, value] of page) callback({ key, val: () => value }); } };
      }
    };
  } };
  const first = await listDryRunCandidates({ database, now, maxPages: 1 });
  const second = await listDryRunCandidates({ database, now, maxPages: 1, cursor: first.nextCursor });
  const third = await listDryRunCandidates({ database, now, maxPages: 1, cursor: second.nextCursor });
  const seen = new Set([...first.candidates, ...second.candidates, ...third.candidates].map((row) => row.key));
  assert.equal(first.candidateCount, 100);
  assert.equal(second.candidateCount, 100);
  assert.equal(seen.size, 230, "equal expiresAt timestamps are paged by child key without starvation");
});

test("queue entries separate pending operational deadlines from the 48-hour retention window", () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const baseInvite = { inviteId, senderUid: "sender_1", senderEmail: null, targetUid: "target_1", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_1", blackUid: "target_1", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_1", locked: true, configuredAt: now - 300_000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "pending",
    createdAt: now - 300_000, expiresAt: now, requestHash: "a".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const pending = expiryQueueEntryFor("playInvites", inviteId, null, baseInvite);
  assert.equal(pending.value.phase, "pending-expiry");
  assert.equal(pending.value.expiresAt, now, "acceptance deadline is processed without adding a retention TTL");
  const cancelled = { ...baseInvite, status: "cancelled", cancelledAt: now };
  delete cancelled.expiresAt;
  cancelled.expiresAt = baseInvite.expiresAt;
  cancelled.cancelBy = "sender_1";
  const closed = expiryQueueEntryFor("playInvites", inviteId, null, cancelled);
  assert.equal(closed.value.phase, "retention");
  assert.equal(closed.value.expiresAt, now, "terminal invitations have no retained history window");
  assert.equal(expiryQueueEntryFor("playInvites", inviteId, null, { ...baseInvite, status: "accepting" }), null);
  assert.equal(expiryQueueEntryFor("challenges", "sender_1", "target_1", { from: "sender_1", createdAt: now,
    expiresAt: now, status: "accepted", acceptedAt: now, generation: 1, roomId: "p_room" }), null);
});

test("gameplay categories use trusted lifecycle timestamps and reject unverifiable completions", () => {
  const now = 2_000_000_000_000;
  const local = stampLocalGameLifecycle({ uid: "student_ttl", meta: { kind: "local", gameId: "local_ttl",
    status: "abandoned", lastActivityAt: now - 1 }, training: { completedTurns: {} } });
  const localEntry = expiryQueueEntryFor("localGames", "local_ttl", "student_ttl", local);
  assert.equal(localEntry.value.expiresAt, now - 1 + RETENTION_MS);
  assert.equal(expiryQueueEntryFor("localGames", "local_ttl", "student_ttl", {
    ...local, meta: { ...local.meta, status: "ended", retentionCompletedAt: undefined }
  }), null, "an ended game without server completion evidence remains protected");

  const saved = stampSavedGameLifecycle({ gameId: "play_ttl", status: "finished", finished: true,
    updatedAt: now - 10, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, now - 20);
  const savedEntry = expiryQueueEntryFor("savedPlayGames", "play_ttl", "student_ttl", saved);
  assert.equal(savedEntry.value.expiresAt, now - 20 + RETENTION_MS);
  assert.equal(expiryQueueEntryFor("savedPlayGames", "play_ttl", "student_ttl", {
    ...saved, retentionLifecycleAt: "1999999999980"
  }), null, "client-shaped timestamp strings are not trusted lifecycle values");
});

test("queue refresh is idempotent and removes candidates when a record becomes protected", async () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const invite = { inviteId, senderUid: "sender_1", senderEmail: null, targetUid: "target_1", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_1", blackUid: "target_1", clockMode: "unlimited", minutes: null,
      ms: null, configuredBy: "sender_1", locked: true, configuredAt: now },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "pending",
    createdAt: now, expiresAt: now + 300_000, requestHash: "d".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const { database, values } = memoryDatabase({ [`playInvites/${inviteId}`]: invite });
  const queueKey = expiryQueueEntryFor("playInvites", inviteId, null, invite).key;
  await refreshInvitationExpiryQueue(inviteId, database);
  const first = structuredClone(values.get(`expiryQueue/${queueKey}`));
  await refreshInvitationExpiryQueue(inviteId, database);
  assert.deepEqual(values.get(`expiryQueue/${queueKey}`), first, "duplicate lifecycle events write the same deterministic entry");
  await database.ref(`playInvites/${inviteId}`).set({ ...invite, status: "accepted", acceptedAt: now,
    acceptedBy: "target_1", roomId: "p_012345678901234567890123456789" });
  await refreshInvitationExpiryQueue(inviteId, database);
  assert.equal(values.has(`expiryQueue/${queueKey}`), false, "accepted room-linked invitations leave the supported cleanup queue");

  const challengeId = "sender_1";
  const targetUid = "target_1";
  const challenge = { from: challengeId, fromEmail: null, roomId: null, fen: "startpos", createdAt: now,
    status: "pending", expiresAt: now + 60_000, generation: 1, retentionSchemaVersion: 1, retentionBytes: 500 };
  const challengePath = `challenges/${targetUid}/${challengeId}`;
  await database.ref(challengePath).set(challenge);
  const challengeKey = expiryQueueEntryFor("challenges", challengeId, targetUid, challenge).key;
  await refreshChallengeExpiryQueue(targetUid, challengeId, database);
  assert.equal(values.has(`expiryQueue/${challengeKey}`), true);
  await database.ref(challengePath).set({ ...challenge, roomId: "p_012345678901234567890123456789" });
  await refreshChallengeExpiryQueue(targetUid, challengeId, database);
  assert.equal(values.has(`expiryQueue/${challengeKey}`), true,
    "a pending challenge remains subject to its five-minute expiry even when linked to a room");
});

test("overlapping runs and duplicate deliveries do not shift or repeat a completed fixed slot", async () => {
  const now = RETENTION_ANCHOR_MS + 1000;
  const event = { scheduleTime: new Date(RETENTION_ANCHOR_MS).toISOString() };
  const busy = memoryDatabase({ "retentionRuns/control": { owner: "active", leaseUntil: now + 60_000, lastCompletedSlot: -1 } });
  assert.deepEqual(await runScheduledRetention({ event, database: busy.database, now }), { skipped: "already-running" });

  const idle = memoryDatabase();
  const first = await runScheduledRetention({ event, database: idle.database, now });
  assert.equal(first.mode, "dry-run");
  const duplicate = await runScheduledRetention({ event, database: idle.database, now });
  assert.deepEqual(duplicate, { skipped: "already-completed-slot" });
});

test("closed-invitation deletion remains disabled unless explicitly enabled", async () => {
  let reads = 0;
  const database = { ref() { reads += 1; throw new Error("must not read or mutate while deletion is disabled"); } };
  assert.deepEqual(await permanentlyDeleteClosedInvitation({ database, inviteId: "i_012345678901234567890123456789", now: 1_000 }),
    { deleted: false, reason: "deletion-disabled" });
  assert.equal(reads, 0);
});

test("emergency retention switch is read from RTDB and prevents scheduled deletion", async () => {
  const now = Date.parse("2026-12-16T02:30:05.000Z");
  const gameId = "play_emergency_gate";
  const ownerUid = "student_emergency_gate";
  const generation = `${gameId}:emergency`;
  const queueKey = expiryQueueKey("savedPlayGames", gameId, generation, ownerUid);
  const queueValue = { schemaVersion: 1, category: "savedPlayGames", identity: gameId, ownerUid,
    expiresAt: now - 1, generation, phase: "retention" };
  const { database, values } = memoryDatabase({
    "retentionConfig/emergencyDisableDeletion": true,
    [`expiryQueue/${queueKey}`]: queueValue,
    [`liveBoards/${ownerUid}/savedPlayGames/${gameId}`]: { gameId, status: "finished", finished: true }
  });
  assert.equal(await isRetentionEmergencyDisabled({ database }), true);

  const previous = process.env.RTDB_RETENTION_DELETE_ENABLED;
  process.env.RTDB_RETENTION_DELETE_ENABLED = "true";
  try {
    const retention = await import(`../src/rtdbRetention.js?emergency-test=${Date.now()}`);
    const result = await retention.runScheduledRetention({
      event: { scheduleTime: "2026-12-16T02:30:00.000Z" }, database, now
    });
    assert.equal(result.mode, "dry-run");
    assert.equal(result.deletionEnabled, false);
    assert.equal(result.cleanup, null);
    assert.equal(values.has(`liveBoards/${ownerUid}/savedPlayGames/${gameId}`), true,
      "the emergency switch preserves an overdue canonical review");
    assert.deepEqual(values.get(`expiryQueue/${queueKey}`), queueValue,
      "the emergency switch leaves the due queue entry available for later retry");
    assert.equal(values.has(`retentionFences/savedPlayGames/${ownerUid}/${gameId}`), false,
      "the emergency switch must not write a deletion fence");
  } finally {
    if (previous === undefined) delete process.env.RTDB_RETENTION_DELETE_ENABLED;
    else process.env.RTDB_RETENTION_DELETE_ENABLED = previous;
  }
});

function memoryDatabase(initial = {}) {
  const values = new Map();
  const reads = [];
  const queryLimits = [];
  const multiPathUpdates = [];
  const transactionHooks = new Map();
  const pathValue = (path) => values.get(path) ?? null;
  const aggregateAt = (path) => {
    const direct = pathValue(path);
    const prefix = path ? `${path}/` : "";
    const childNames = new Set([...values.keys()].filter((key) => key.startsWith(prefix) && key !== path)
      .map((key) => key.slice(prefix.length).split("/")[0]));
    if (!childNames.size) return direct && typeof direct === "object" && !Array.isArray(direct)
      ? null : direct === null ? null : structuredClone(direct);
    return Object.fromEntries([...childNames].flatMap((child) => {
      const value = aggregateAt(path ? `${path}/${child}` : child);
      return value === null ? [] : [[child, value]];
    }));
  };
  const removePath = (path) => {
    for (const key of [...values.keys()]) if (key === path || key.startsWith(`${path}/`)) values.delete(key);
  };
  const writePath = (path, value) => {
    removePath(path);
    const normalized = pruneEmptyRtdbObjects(value);
    if (normalized === null || normalized === undefined
      || normalized && typeof normalized === "object" && !Array.isArray(normalized) && !Object.keys(normalized).length) return;
    values.set(path, structuredClone(normalized));
    if (normalized && typeof normalized === "object" && !Array.isArray(normalized)) {
      for (const [key, child] of Object.entries(normalized)) writePath(`${path}/${key}`, child);
    }
  };
  for (const [path, value] of Object.entries(initial)) writePath(path, value);
  const database = { ref(path = "") {
    if (path === "/") path = "";
    const ref = {
      path,
      async get() {
        reads.push(path);
        return snapshot(path.split("/").at(-1) || null, aggregateAt(path));
      },
      async set(value) { writePath(path, value); },
      async remove() { removePath(path); },
      async update(updates) {
        multiPathUpdates.push({ path, updates: structuredClone(updates) });
        for (const [childPath, value] of Object.entries(updates)) writePath(path ? `${path}/${childPath}` : childPath, value);
      },
      async transaction(update) {
        const hook = transactionHooks.get(path);
        if (hook) { transactionHooks.delete(path); await hook(); }
        const current = aggregateAt(path);
        const next = update(current === null ? null : structuredClone(current));
        if (next !== undefined) writePath(path, next);
        return { committed: next !== undefined, snapshot: snapshot(path.split("/").at(-1) || null, pathValue(path)) };
      },
      orderByKey() { return this; },
      orderByChild() { return this; },
      equalTo() { return this; },
      startAt() { return this; }, endAt() { return this; }, startAfter() { return this; },
      limitToFirst(limit) { queryLimits.push({ path, limit }); return this; }
    };
    return ref;
  } };
  return { database, values, reads, queryLimits, transactionHooks, multiPathUpdates };
}

function snapshot(key, value) {
  return {
    key, val: () => value === null ? null : structuredClone(value),
    exists: () => value !== null && !(value && typeof value === "object" && Object.keys(value).length === 0),
    forEach(callback) { for (const [childKey, child] of Object.entries(value || {})) if (callback(snapshot(childKey, child))) break; }
  };
}

test("saved-game cleanup deletes the complete finished record without archival copies", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 49 * 60 * 60 * 1000;
  const gamePath = "liveBoards/student_1/savedPlayGames/play_game_1";
  const savedGame = stampSavedGameLifecycle({ gameId: "play_game_1", status: "finished", finished: true,
    completedAt, updatedAt: completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, completedAt);
  const { database, values, reads } = memoryDatabase({ [gamePath]: savedGame,
    "managementDirectory/savedPlayGames/student_1/play_game_1": { gameId: "play_game_1", status: "finished", finished: true, updatedAt: completedAt } });
  const result = await permanentlyDeleteSavedGame({ database, uid: "student_1", gameId: "play_game_1", now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(gamePath), false);
  assert.equal(values.has("retentionFences/savedPlayGames/student_1/play_game_1"), true);
  assert.equal([...values.keys()].some((key) => key.startsWith("studentLearningRecords/student_1/games/") && /\/scoresByPly\/[a-f0-9]{48}$/.test(key)), false);
  assert.ok(reads.includes(`${gamePath}/retentionBytes`), "the trusted size marker is checked before the bounded source read");
});

test("saved-game expiry deletes its scores without creating permanent copies", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 49 * 60 * 60 * 1000;
  const path = "liveBoards/student_3/savedPlayGames/play_scored";
  const { database, values } = memoryDatabase({ [path]: stampSavedGameLifecycle({ gameId: "play_scored", status: "finished", finished: true, updatedAt: completedAt,
    completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: { 1: { turnKey: "turn_1", completedAt, winningAccuracyCpl: 0 } } }, completedAt),
    "managementDirectory/savedPlayGames/student_3/play_scored": { gameId: "play_scored", status: "finished", finished: true, updatedAt: completedAt } });
  const result = await permanentlyDeleteSavedGame({ database, uid: "student_3", gameId: "play_scored", now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(result.deleted, true);
  assert.equal(values.has(path), false);
  const archived = [...values.entries()].filter(([key]) => key.startsWith("studentLearningRecords/student_3/games/") && /\/scoresByPly\/[a-f0-9]{48}$/.test(key));
  assert.equal(archived.length, 0);
});

test("saved-game cleanup aborts its conditional delete when a writer changes the source", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 49 * 60 * 60 * 1000;
  const path = "liveBoards/student_race/savedPlayGames/play_race";
  const game = stampSavedGameLifecycle({ gameId: "play_race", status: "finished", finished: true,
    completedAt, updatedAt: completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, completedAt);
  const { database, values, transactionHooks } = memoryDatabase({ [path]: game });
  transactionHooks.set(path, async () => database.ref(path).set({ ...game, updatedAt: completedAt + 1 }));
  const result = await permanentlyDeleteSavedGame({ database, uid: "student_race", gameId: "play_race", now, deleteEnabled: true });
  assert.deepEqual(result, { deleted: false, reason: "source-changed-at-delete" });
  assert.equal(values.has(path), true);
});

test("finished saved-game cleanup removes only its verified matching snapshot", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 49 * 60 * 60 * 1000;
  const ownerUid = "student_snapshot";
  const gameId = "play_snapshot";
  const canonicalPath = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const snapshotPath = `liveBoards/${ownerUid}/savedPlay`;
  const canonical = stampSavedGameLifecycle({ gameId, status: "finished", finished: true,
    completedAt, updatedAt: completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, completedAt);
  const snapshot = stampSavedGameLifecycle({ gameId, status: "finished", finished: true,
    completedAt, updatedAt: completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, completedAt);
  const { database, values } = memoryDatabase({ [canonicalPath]: canonical, [snapshotPath]: snapshot });
  const result = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(canonicalPath), false);
  assert.equal(values.has(snapshotPath), false);
});

test("migration grace expiry removes only matching canonical and singleton copies", async () => {
  const migrationAt = 2_000_000_000_000;
  const gameId = "play_migration_grace";
  const uid = "student_migration_grace";
  const stamp = () => {
    const value = { gameId, status: "finished", finished: true, updatedAt: migrationAt,
      fen: "terminal-fen", moveHistory: [], retentionMigrationAt: migrationAt,
      retentionMigrationVersion: 1, retentionSchemaVersion: 1, retentionBytes: 0 };
    for (let index = 0; index < 4; index += 1) {
      const size = Buffer.byteLength(JSON.stringify(value), "utf8");
      if (value.retentionBytes === size) break;
      value.retentionBytes = size;
    }
    return value;
  };
  const canonicalPath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const snapshotPath = `liveBoards/${uid}/savedPlay`;
  const { database, values } = memoryDatabase({ [canonicalPath]: stamp(), [snapshotPath]: stamp() });
  const beforeExpiry = await permanentlyDeleteSavedGame({ database, uid, gameId,
    now: migrationAt + RETENTION_MS - 1, deleteEnabled: true });
  assert.equal(beforeExpiry.reason, "not-eligible");
  assert.equal(values.has(canonicalPath), true);
  assert.equal(values.has(snapshotPath), true);
  const afterExpiry = await permanentlyDeleteSavedGame({ database, uid, gameId,
    now: migrationAt + RETENTION_MS, deleteEnabled: true });
  assert.equal(afterExpiry.deleted, true, JSON.stringify(afterExpiry));
  assert.equal(values.has(canonicalPath), false);
  assert.equal(values.has(snapshotPath), false);
});

test("unverified saved-game snapshots and orphan snapshots remain protected", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 49 * 60 * 60 * 1000;
  const ownerUid = "student_snapshot_guard";
  const gameId = "play_snapshot_guard";
  const canonicalPath = `liveBoards/${ownerUid}/savedPlayGames/${gameId}`;
  const snapshotPath = `liveBoards/${ownerUid}/savedPlay`;
  const canonical = stampSavedGameLifecycle({ gameId, status: "finished", finished: true,
    completedAt, updatedAt: completedAt, fen: "terminal-fen", moveHistory: [], scoresByPly: {} }, completedAt);
  const unfinishedSnapshot = { gameId, status: "active", finished: false, updatedAt: completedAt,
    fen: "resume-fen", moveHistory: [] };
  const { database, values } = memoryDatabase({ [canonicalPath]: canonical, [snapshotPath]: unfinishedSnapshot });
  const protectedResult = await permanentlyDeleteSavedGame({ database, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(protectedResult.reason, "matching-savedPlay-snapshot-not-finished");
  assert.equal(values.has(canonicalPath), true);
  assert.equal(values.has(snapshotPath), true);

  const { database: orphanDb, values: orphanValues } = memoryDatabase({ [snapshotPath]: unfinishedSnapshot });
  const orphanResult = await permanentlyDeleteSavedGame({ database: orphanDb, uid: ownerUid, gameId, now, deleteEnabled: true });
  assert.equal(orphanResult.reason, "saved-game-already-absent");
  assert.equal(orphanValues.has(snapshotPath), true);
});

test("local-game expiry removes turns and summaries without permanent copies", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 50 * 60 * 60 * 1000;
  const path = "users/student_2/playTraining/localGames/local_1";
  const game = stampLocalGameLifecycle({ uid: "student_2", meta: { kind: "local", gameId: "local_1", status: "ended",
    completedAt, retentionCompletedAt: completedAt, lastActivityAt: completedAt }, training: {
    completedTurns: { [encodeURIComponent("turn_a")]: { turnKey: "turn_a", completedAt, decision: { winningAccuracyCpl: 30 } } },
    summary: { winningAccuracy: 95, decisionMakingQuality: 90 }
  } });
  const { database, values, reads } = memoryDatabase({ [path]: game,
    "users/student_2/playTraining/index": { currentLocalGameId: "local_1" } });
  const result = await permanentlyDeleteLocalGame({ database, uid: "student_2", gameId: "local_1", now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(path), false);
  assert.equal(values.has("retentionFences/localGames/student_2/local_1"), true);
  assert.equal(values.has("users/student_2/playTraining/index/currentLocalGameId"), false);
  assert.equal([...values.keys()].some((key) => key.includes("studentLearningRecords/student_2/games/")), false);
  assert.ok(reads.includes(`${path}/meta/retentionBytes`), "the trusted size marker is checked before the bounded source read");
});

test("abandoned local-game expiry removes its matching unfinished offline review record", async () => {
  const now = 2_000_000_000_000;
  const lastActivityAt = now - 50 * 60 * 60 * 1000;
  const uid = "student_abandoned_review";
  const gameId = "local_abandoned_review";
  const localPath = `users/${uid}/playTraining/localGames/${gameId}`;
  const reviewPath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const game = stampLocalGameLifecycle({ uid, meta: { kind: "local", gameId, status: "active", lastActivityAt },
    gameState: { fen: "offline-fen", moveHistory: [] }, training: { completedTurns: {} }, sync: {} });
  const review = { gameId, status: "left", finished: false, fen: "offline-fen", updatedAt: lastActivityAt,
    moveHistory: [{ from: "e2", to: "e4" }] };
  const { database, values } = memoryDatabase({ [localPath]: game, [reviewPath]: review,
    [`adminWatchIndex/savedGames/${uid}/${gameId}`]: { gameId },
    [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: { gameId } });
  const result = await permanentlyDeleteLocalGame({ database, uid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(localPath), false);
  assert.equal(values.has(reviewPath), false);
  assert.equal(values.has(`adminWatchIndex/savedGames/${uid}/${gameId}`), false);
  assert.equal(values.has(`managementDirectory/savedPlayGames/${uid}/${gameId}`), false);
});

test("historical active local games remain protected while a current session marker exists", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 50 * 60 * 60 * 1000;
  const path = "users/student_legacy/playTraining/localGames/legacy_active";
  const game = stampLocalGameLifecycle({ uid: "student_legacy", sync: {
    gameOwnerSessionId: "live_session_123", trainingOwnerSessionId: "training_session_123"
  }, activeSessions: { live_session_123: { schemaVersion: 1,
    gameOwnerSessionId: "live_session_123", trainingOwnerSessionId: "training_session_123", lastActiveAt: now } },
  meta: { kind: "local", gameId: "legacy_active", status: "active", updatedAt, lastActivityAt: updatedAt },
  training: { completedTurns: {} } });
  const { database, values } = memoryDatabase({ [path]: game });
  const result = await permanentlyDeleteLocalGame({ database, uid: "student_legacy", gameId: "legacy_active", now, deleteEnabled: true });
  assert.equal(result.deleted, false, JSON.stringify(result));
  assert.equal(result.reason, "active-session-present");
  assert.equal(values.has(path), true, "an active game session stays protected regardless of age");
});

test("local-game cleanup aborts its conditional delete when a session marker appears", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 50 * 60 * 60 * 1000;
  const path = "users/student_session_race/playTraining/localGames/local_session_race";
  const game = stampLocalGameLifecycle({ uid: "student_session_race", meta: { kind: "local", gameId: "local_session_race", status: "ended",
    completedAt, retentionCompletedAt: completedAt, lastActivityAt: completedAt }, training: { completedTurns: {} } });
  const { database, values, transactionHooks } = memoryDatabase({ [path]: game });
  transactionHooks.set(path, async () => database.ref(path).set({ ...game, activeSessions: {
    session_race: { schemaVersion: 1, gameOwnerSessionId: "session_race", lastActiveAt: now }
  } }));
  const result = await permanentlyDeleteLocalGame({ database, uid: "student_session_race", gameId: "local_session_race", now, deleteEnabled: true });
  assert.deepEqual(result, { deleted: false, reason: "source-changed-at-delete" });
  assert.equal(values.has(path), true);
});

test("pending invitations transition at expiry and are deleted immediately after safe processing", async () => {
  const now = 2_000_000_000_000;
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const invite = { inviteId, senderUid: "sender_1", senderEmail: null, targetUid: "target_1", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_1", blackUid: "target_1", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_1", locked: true, configuredAt: expiresAt - 300_000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "pending",
    createdAt: expiresAt - 300_000, expiresAt, requestHash: "a".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const { database, values } = memoryDatabase({
    [`playInvites/${inviteId}`]: invite,
    [`playInviteAccounts/sender_1/${inviteId}`]: { inviteId },
    [`playInviteAccounts/target_1/${inviteId}`]: { inviteId },
    [`managementDirectory/playInvites/${inviteId}`]: { inviteId }
  });
  const result = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true });
  assert.equal(result.deleted, true);
  assert.equal(values.has(`playInvites/${inviteId}`), false);
  assert.equal(values.has(`playInviteAccounts/sender_1/${inviteId}`), false);
  assert.equal(values.has(`playInviteAccounts/target_1/${inviteId}`), false);
  assert.equal(values.has(`retentionFences/playInvites/${inviteId}`), true);
});

test("accepted invitations are removed once successful room creation is verified", async () => {
  const now = 2_000_000_000_000;
  const createdAt = now - 62 * 60 * 60 * 1000;
  const acceptedAt = now - 60 * 60 * 60 * 1000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const senderUid = "sender_5";
  const targetUid = "target_5";
  const roomId = "p_012345678901234567890123456789";
  const invite = { inviteId, senderUid, senderEmail: null, targetUid, targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: senderUid, blackUid: targetUid, clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: senderUid, locked: true, configuredAt: createdAt },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "accepted",
    createdAt, expiresAt: createdAt + 300_000, acceptedAt, acceptedBy: targetUid, roomId,
    requestHash: "b".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const path = `playInvites/${inviteId}`;
  const { database, values } = memoryDatabase({ [path]: invite, [`rooms/${roomId}`]: {
    status: "active", participants: { [targetUid]: { joinedAt: acceptedAt } }, meta: { inviteId }
  } });
  const active = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true });
  assert.equal(active.deleted, true, JSON.stringify(active));
  assert.equal(values.has(path), false);
  assert.equal(values.has(`rooms/${roomId}`), true, "invitation cleanup does not delete its live room");
  assert.equal(values.has(path), false);
  assert.equal(values.has(`rooms/${roomId}/status`), true, "cleanup leaves the room itself intact");
});

test("pending challenges transition at expiry and are deleted immediately after safe processing", async () => {
  const now = 2_000_000_000_000;
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const targetUid = "target_2";
  const fromUid = "sender_2";
  const challenge = { from: fromUid, fromEmail: null, roomId: null,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: expiresAt - 300_000, status: "pending", expiresAt, generation: 1,
    retentionSchemaVersion: 1, retentionBytes: 500 };
  const path = `challenges/${targetUid}/${fromUid}`;
  const { database, values } = memoryDatabase({ [path]: challenge });
  const result = await permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true });
  assert.equal(result.deleted, true);
  assert.equal(values.has(path), false);
  assert.equal(values.get(`retentionFences/challenges/${targetUid}/${fromUid}`).generation, 1);
});

test("terminal challenge history is removed immediately without touching an active room", async () => {
  const now = 2_000_000_000_000;
  const closedAt = now - 49 * 60 * 60 * 1000;
  const targetUid = "target_3";
  const fromUid = "sender_3";
  const roomId = "p_012345678901234567890123456789";
  const path = `challenges/${targetUid}/${fromUid}`;
  const challenge = { from: fromUid, fromEmail: null, roomId,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: closedAt - 600_000, status: "cancelled", cancelledAt: closedAt, generation: 1,
    retentionSchemaVersion: 1, retentionBytes: 500 };
  const { database, values } = memoryDatabase({ [path]: challenge, [`rooms/${roomId}/roomType`]: "playInvite",
    [`rooms/${roomId}/status`]: "active" });
  const result = await permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true });
  assert.equal(result.deleted, true);
  assert.equal(values.has(path), false);
  assert.equal(values.has(`retentionFences/challenges/${targetUid}/${fromUid}`), true);
});

test("expired room-linked challenge is removed without deleting or closing its room", async () => {
  const now = 2_000_000_000_000;
  const expiresAt = now - 49 * 60 * 60 * 1000;
  const targetUid = "target_4";
  const fromUid = "sender_4";
  const roomId = "p_112345678901234567890123456789";
  const path = `challenges/${targetUid}/${fromUid}`;
  const challenge = { from: fromUid, fromEmail: null, roomId,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    createdAt: expiresAt - 300_000, status: "pending", expiresAt, generation: 1,
    retentionSchemaVersion: 1, retentionBytes: 500 };
  const { database, values } = memoryDatabase({ [path]: challenge, [`rooms/${roomId}/roomType`]: "playInvite",
    [`rooms/${roomId}/status`]: "pending", [`rooms/${roomId}/meta/inviteExpiresAt`]: expiresAt });
  const result = await permanentlyDeleteClosedChallenge({ database, targetUid, fromUid, now, deleteEnabled: true });
  assert.equal(result.deleted, true);
  assert.equal(values.has(path), false);
  assert.equal(values.get(`rooms/${roomId}/status`), "pending", "cleanup never deletes or silently closes a pending room");
  assert.equal(values.has(`retentionFences/challenges/${targetUid}/${fromUid}`), true);
});

test("closed room annotations are deleted only after verified closure and leave a writer-blocking fence", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 50 * 60 * 60 * 1000;
  const roomId = "p_012345678901234567890123456789";
  const annotationPath = `boardAnnotations/rooms/${roomId}`;
  const { database, values } = memoryDatabase({
    [annotationPath]: { updatedBy: "teacher_1", updatedAt, shapes: [{ orig: "a1", dest: "a8", brush: "green", modifier: null, brushColor: null, destColor: null }] },
    [`rooms/${roomId}/status`]: "cancelled",
    [`rooms/${roomId}/meta/closedAt`]: updatedAt,
    [`retentionFences/roomHistory/${roomId}`]: { schemaVersion: 1, roomId, status: "cancelled",
      retiredAt: updatedAt, retentionGeneration: "room_cancelled_generation" },
    [`managementDirectory/boardAnnotations/room_${roomId}`]: { scope: "room", id: roomId, updatedAt, shapeCount: 1 }
  });
  const result = await permanentlyDeleteClosedRoomAnnotation({ database, roomId, now, deleteEnabled: true });
  assert.deepEqual(result, { deleted: true, reason: "closed-room-annotation" });
  assert.equal(values.has(annotationPath), false);
  assert.equal(values.has(`retentionFences/boardAnnotations/rooms/${roomId}`), true);
  assert.equal(values.has(`managementDirectory/boardAnnotations/room_${roomId}`), false);
});

test("active or unverifiable room annotations remain protected", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 60 * 60 * 60 * 1000;
  const roomId = "p_987654321098765432109876543210";
  const annotationPath = `boardAnnotations/rooms/${roomId}`;
  const { database, values } = memoryDatabase({
    [annotationPath]: { updatedBy: "student_1", updatedAt, shapes: [] },
    [`rooms/${roomId}/status`]: "active"
  });
  const result = await permanentlyDeleteClosedRoomAnnotation({ database, roomId, now, deleteEnabled: true });
  assert.equal(result.deleted, false);
  assert.equal(values.has(annotationPath), true);
  assert.equal(values.has(`retentionFences/boardAnnotations/rooms/${roomId}`), false);
});

test("finished room annotations remain protected because rematch reuses the room ID", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 60 * 60 * 60 * 1000;
  const roomId = "p_887654321098765432109876543210";
  const annotationPath = `boardAnnotations/rooms/${roomId}`;
  const { database, values } = memoryDatabase({
    [annotationPath]: { updatedBy: "student_2", updatedAt, shapes: [] },
    [`rooms/${roomId}/status`]: "ended",
    [`rooms/${roomId}/meta/closedAt`]: updatedAt
  });
  const result = await permanentlyDeleteClosedRoomAnnotation({ database, roomId, now, deleteEnabled: true });
  assert.equal(result.deleted, false);
  assert.equal(result.reason, "room-still-live-or-unverified");
  assert.equal(values.has(annotationPath), true);
  assert.equal(values.has(`retentionFences/boardAnnotations/rooms/${roomId}`), false);
});

test("expired terminal room cleanup deletes the complete room", async () => {
  const now = 2_000_000_000_000;
  const retiredAt = now - 49 * 60 * 60 * 1000;
  const roomId = "room_history_1";
  const generation = "retired_room_generation";
  const { database, values, multiPathUpdates } = memoryDatabase({
    [`rooms/${roomId}/status`]: "cancelled",
    [`rooms/${roomId}/history/initial`]: { fen: "startpos", revision: 0, ts: retiredAt },
    [`rooms/${roomId}/history/move_1`]: { key: "move_1", fen: "nextpos", revision: 1, ts: retiredAt, san: "e4" },
    [`rooms/${roomId}/redoStack/redo_1`]: { key: "redo_1", fen: "startpos", revision: 0, ts: retiredAt, undone: true },
    [`retentionFences/roomHistory/${roomId}`]: { schemaVersion: 1, roomId, status: "cancelled", retiredAt,
      retentionGeneration: generation }
  });
  const result = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true,
    expectedGeneration: generation });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(result.reason, "expired-complete-room");
  assert.equal(values.has(`rooms/${roomId}`), false, "moves, result, room config, and clock expire together");
  assert.equal(values.has(`retentionFences/roomHistory/${roomId}`), true, "the room generation fence prevents resurrection");
});

test("cancelled room with gameplay retains its complete review for the retention period", async () => {
  const retiredAt = 1_999_900_000_000;
  const now = retiredAt + RETENTION_MS - 60_000;
  const roomId = "room_cancelled_with_moves";
  const generation = "retired_cancelled_gameplay";
  const room = { status: "cancelled", meta: { createdAt: retiredAt - 1_000 }, history: {
    move_1: { revision: 1, san: "e4", ts: retiredAt - 500 }
  } };
  const marker = { schemaVersion: 1, roomId, status: "cancelled", retiredAt, retentionGeneration: generation };
  const entry = expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt, room });
  assert.equal(entry.value.expiresAt, retiredAt + RETENTION_MS);
  const { database, values } = memoryDatabase({ [`rooms/${roomId}`]: room,
    [`retentionFences/roomHistory/${roomId}`]: marker });
  const result = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true,
    expectedGeneration: generation });
  assert.equal(result.deleted, false);
  assert.equal(values.has(`rooms/${roomId}`), true);
});

test("room-history queue reconciliation accepts the absent ownerUid leaf read back from a stored entry", async () => {
  const retiredAt = 1_999_900_000_000;
  const roomId = "room_history_ownerless";
  const room = { status: "cancelled", meta: { createdAt: retiredAt - 1_000 }, history: {
    move_1: { revision: 1, san: "e4", ts: retiredAt - 500 }
  } };
  const marker = { schemaVersion: 1, roomId, status: "cancelled", retiredAt, retentionGeneration: "retired_cancelled_ownerless" };
  const context = { roomRetiredAt: retiredAt, room };
  assert.deepEqual(expiryQueueEntryFor("roomHistory", roomId, undefined, marker, context),
    expiryQueueEntryFor("roomHistory", roomId, null, marker, context));
});

test("room cleanup handles history above the retired 500-row query limit", async () => {
  const now = 2_000_000_000_000;
  const retiredAt = now - 49 * 60 * 60 * 1000;
  const roomId = "room_history_over_bound";
  const generation = "retired_room_over_bound";
  const rows = Object.fromEntries(Array.from({ length: 501 }, (_, index) => [
    `rooms/${roomId}/history/move_${String(index).padStart(3, "0")}`,
    { fen: "position", revision: index, ts: retiredAt }
  ]));
  const { database, values, multiPathUpdates } = memoryDatabase({ ...rows,
    [`rooms/${roomId}/status`]: "cancelled",
    [`retentionFences/roomHistory/${roomId}`]: { schemaVersion: 1, roomId, status: "cancelled", retiredAt,
      retentionGeneration: generation }
  });
  const result = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true,
    expectedGeneration: generation });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(`rooms/${roomId}`), false);
  assert.equal(multiPathUpdates.length, 1, "only dependent reference cleanup uses a multi-path update");
  assert.equal(Object.hasOwn(multiPathUpdates[0].updates, `rooms/${roomId}`), false,
    "the room itself is removed by a conditional root transaction");
});

test("ended-room cleanup conditionally deletes the root so it cannot race with rematch", async () => {
  const now = 2_000_000_000_000;
  const retiredAt = now - 49 * 60 * 60 * 1000;
  const roomId = "room_history_ended";
  const generation = "retired_ended_generation";
  const { database, values } = memoryDatabase({
    [`rooms/${roomId}`]: { status: "ended", meta: { retentionEndedAt: retiredAt }, pendingEvent: null,
      history: { initial: { fen: "startpos", revision: 0, ts: retiredAt } }, redoStack: {} },
    [`retentionFences/roomHistory/${roomId}`]: { schemaVersion: 1, roomId, status: "ended", retiredAt,
      retentionGeneration: generation }
  });
  const result = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true,
    expectedGeneration: generation });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(`rooms/${roomId}`), false,
    "the room generation fence and conditional root transaction serialize cleanup");
});

test("unused Admin matches expire at 24 hours and joined unstarted rooms use the last activity", async () => {
  const now = 2_000_000_000_000;
  const unusedCreatedAt = now - 25 * 60 * 60 * 1000;
  const unusedId = "admin_unused_1";
  const unusedPath = `rooms/${unusedId}`;
  const unused = { roomId: unusedId, roomType: "adminMatch", ownerUid: "teacher_1", status: "pending",
    meta: { createdAt: unusedCreatedAt, expiresAt: unusedCreatedAt + 24 * 60 * 60 * 1000, matchSeats: {} },
    participants: {}, board: { updatedAt: unusedCreatedAt }, history: {} };
  const { database, values } = memoryDatabase({ [unusedPath]: unused,
    [`authorization/teacherRooms/teacher_1/${unusedId}`]: { roomId: unusedId },
    "userRooms/teacher_1": { roomId: unusedId }, "playRoomClaims/teacher_1": { roomId: unusedId } });
  const unusedResult = await permanentlyDeleteExpiredRoomActivity({ database, roomId: unusedId, now,
    deleteEnabled: true, expectedGeneration: `${unusedId}:${unusedCreatedAt}` });
  assert.equal(unusedResult.deleted, true, JSON.stringify(unusedResult));
  assert.equal(values.has(unusedPath), false);
  assert.equal(values.has(`authorization/teacherRooms/teacher_1/${unusedId}`), false);
  assert.equal(values.has("userRooms/teacher_1"), false);
  assert.equal(values.has("playRoomClaims/teacher_1"), false);

  const joinedCreatedAt = now - 100 * 60 * 60 * 1000;
  const joinedAt = now - 49 * 60 * 60 * 1000;
  const joinedId = "play_unstarted_1";
  const joinedPath = `rooms/${joinedId}`;
  const joined = { roomId: joinedId, roomType: "playInvite", ownerUid: "student_1", status: "pending",
    meta: { createdAt: joinedCreatedAt }, participants: { student_1: { joinedAt } },
    board: { updatedAt: joinedAt }, history: {} };
  const joinedDb = memoryDatabase({ [joinedPath]: joined });
  const joinedResult = await permanentlyDeleteExpiredRoomActivity({ database: joinedDb.database, roomId: joinedId,
    now, deleteEnabled: true, expectedGeneration: `${joinedId}:${joinedCreatedAt}` });
  assert.equal(joinedResult.deleted, true, JSON.stringify(joinedResult));
  assert.equal(joinedDb.values.has(joinedPath), false,
    "a joined but unstarted room expires 48 hours after its last verified participant activity");
});

test("an active room with a fresh participant connection is protected and rescheduled", async () => {
  const now = 2_000_000_000_000;
  const createdAt = now - 60 * 60 * 60 * 1000;
  const roomId = "active_presence_room";
  const path = `rooms/${roomId}`;
  const room = { roomId, roomType: "playInvite", status: "active", meta: { createdAt },
    participants: { student_1: { joinedAt: createdAt }, student_2: { joinedAt: createdAt } },
    board: { updatedAt: createdAt }, history: {} };
  const { database, values } = memoryDatabase({ [path]: room,
    "presence/student_1/connections/c_active": { online: true, lastActive: now - 30_000 } });
  const result = await permanentlyDeleteExpiredRoomActivity({ database, roomId, now, deleteEnabled: true,
    expectedGeneration: `${roomId}:${createdAt}` });
  assert.equal(result.deleted, false);
  assert.equal(result.reason, "active-participant-online");
  assert.equal(values.has(path), true);
  assert.equal(values.get(path).meta.retentionPresenceProtectedAt, now);
});

test("expired room links are removed at their deadline and replacement generations are preserved", async () => {
  const now = 2_000_000_000_000;
  const linkId = "-Npush_key-1";
  const { database, values } = memoryDatabase({ [`roomLinks/${linkId}`]: { roomId: "room_linked_1", expiresAt: now } });
  const removed = await permanentlyDeleteExpiredRoomLink({ database, linkId, now, deleteEnabled: true,
    expectedGeneration: `${linkId}:${now}:room_linked_1` });
  assert.equal(removed.deleted, true);
  assert.equal(values.has(`roomLinks/${linkId}`), false);

  const replacementId = "-Npush_key-2";
  const replacement = memoryDatabase({ [`roomLinks/${replacementId}`]: { roomId: "room_linked_2", expiresAt: now + 1 } });
  const protectedResult = await permanentlyDeleteExpiredRoomLink({ database: replacement.database, linkId: replacementId,
    now, deleteEnabled: true });
  assert.equal(protectedResult.deleted, false);
  assert.equal(replacement.values.has(`roomLinks/${replacementId}`), true);
});

test("unanswered voice calls expire at 60 seconds while answered calls remain intact", async () => {
  const createdAt = 2_000_000_000_000;
  const roomId = "voice_room_1";
  const path = `rooms/${roomId}/voiceCall`;
  const call = { active: true, callId: "call_1", callerUid: "student_1", createdAt, offer: { type: "offer" } };
  const databaseState = memoryDatabase({ [path]: call });
  const early = await permanentlyDeleteExpiredVoiceCall({ database: databaseState.database, roomId,
    now: createdAt + 59_999, deleteEnabled: true });
  assert.equal(early.deleted, false);
  const expired = await permanentlyDeleteExpiredVoiceCall({ database: databaseState.database, roomId,
    now: createdAt + 60_000, deleteEnabled: true, expectedGeneration: `${roomId}:call_1:${createdAt}` });
  assert.equal(expired.deleted, true);
  assert.equal(databaseState.values.has(path), false);

  const answered = memoryDatabase({ [path]: { ...call, answer: { type: "answer" } } });
  const protectedResult = await permanentlyDeleteExpiredVoiceCall({ database: answered.database, roomId,
    now: createdAt + 60_000, deleteEnabled: true });
  assert.equal(protectedResult.deleted, false);
  assert.equal(answered.values.has(path), true);
});

test("unanswered room requests expire after 60 seconds and restore a clock paused for undo", async () => {
  const requestAt = 2_000_000_000_000;
  const roomId = "request_room_1";
  const path = `rooms/${roomId}/requests/undo`;
  const { database, values } = memoryDatabase({ [path]: { by: "student_1", ts: requestAt, approvals: { student_1: true } },
    [`rooms/${roomId}/clockState`]: { status: "paused", pauseReason: "undo", revision: 4, whiteMs: 10_000 } });
  const tooEarly = await removeExpiredRoomGameRequest({ database, roomId, requestType: "undo", requestAt,
    requesterUid: "student_1", now: requestAt + 59_999, deleteEnabled: true });
  assert.equal(tooEarly.deleted, false);
  const expired = await removeExpiredRoomGameRequest({ database, roomId, requestType: "undo", requestAt,
    requesterUid: "student_1", now: requestAt + 60_000, deleteEnabled: true });
  assert.equal(expired.deleted, true);
  assert.equal(values.has(path), false);
  const resumedClock = (await database.ref(`rooms/${roomId}/clockState`).get()).val();
  assert.equal(resumedClock.status, "running");
  assert.equal(resumedClock.revision, 5);

  const processing = memoryDatabase({ [path]: { by: "student_1", ts: requestAt, processing: true } });
  const protectedRequest = await removeExpiredRoomGameRequest({ database: processing.database, roomId,
    requestType: "undo", requestAt, requesterUid: "student_1", now: requestAt + 60_000, deleteEnabled: true });
  assert.equal(protectedRequest.deleted, false);
assert.equal(processing.values.has(path), true, "unresolved processing work remains protected for recovery");
});

test("orphan teaching locks without active session: false locks removed, true locks preserved", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_orphan_1: true },
    answerLocks: { student_orphan_2: true },
    boardControlsLocks: { student_orphan_3: false },
    "studentTeachingControl/student_orphan_1": { status: "ended", generation: 1 },
    "studentTeachingControl/student_orphan_2": { status: "idle", generation: 0 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 3, "should scan 3 lock records");
  assert.equal(result.removed, 1, "should remove only the redundant false lock");
  assert.equal(result.kept, 2, "should keep both ambiguous true locks");
  assert.equal(values.has("undoLocks/student_orphan_1"), true, "ambiguous true lock preserved");
  assert.equal(values.has("answerLocks/student_orphan_2"), true, "ambiguous true lock preserved");
  assert.equal(values.has("boardControlsLocks/student_orphan_3"), false, "redundant false lock removed");
});

test("active-session teaching locks are protected from orphan cleanup", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_active_1: true, student_orphan_1: true },
    answerLocks: { student_active_2: true },
    boardControlsLocks: { student_active_3: false },
    "studentTeachingControl/student_active_1": { status: "active", generation: 5, activeSessionId: "sess_1" },
    "studentTeachingControl/student_active_2": { status: "active", generation: 3 },
    "studentTeachingControl/student_active_3": { status: "active", generation: 1 },
    "studentTeachingControl/student_orphan_1": { status: "ended", generation: 1 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 4, "should scan 4 lock records");
  assert.equal(result.removed, 1, "should remove only the redundant false lock");
  assert.equal(result.kept, 3, "should keep 3 true locks (2 active + 1 ambiguous orphan)");
  assert.equal(values.has("undoLocks/student_active_1"), true, "active true lock preserved");
  assert.equal(values.has("answerLocks/student_active_2"), true, "active true lock preserved");
  assert.equal(values.has("boardControlsLocks/student_active_3"), false, "redundant false lock removed even with active session");
  assert.equal(values.has("undoLocks/student_orphan_1"), true, "ambiguous orphan true lock preserved");
});

test("redundant false lock removed even with active session", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_active_false: false },
    answerLocks: { student_active_false2: false },
    "studentTeachingControl/student_active_false": { status: "active", generation: 1 },
    "studentTeachingControl/student_active_false2": { status: "active", generation: 2 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 2);
  assert.equal(result.removed, 2, "both false locks removed despite active sessions");
  assert.equal(result.kept, 0);
  assert.equal(values.has("undoLocks/student_active_false"), false);
  assert.equal(values.has("answerLocks/student_active_false2"), false);
});

test("race protection: lock kept when session is active at scan time", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_race: true },
    "studentTeachingControl/student_race": { status: "active", generation: 1 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 0, "lock not deleted when session is active");
  assert.equal(result.kept, 1);
  assert.equal(values.has("undoLocks/student_race"), true);
});

test("orphan true lock preserved when session stays inactive", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_clean_orphan: true },
    "studentTeachingControl/student_clean_orphan": { status: "ended", generation: 1 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 0, "ambiguous true lock preserved");
  assert.equal(result.kept, 1);
  assert.equal(values.has("undoLocks/student_clean_orphan"), true);
});

test("true lock preserved when no teaching control record exists", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_no_control: true },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 0, "ambiguous true lock preserved when no control record");
  assert.equal(result.kept, 1);
  assert.equal(values.has("undoLocks/student_no_control"), true);
});

test("true lock preserved when no teaching control record exists", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_no_control: true },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 0, "ambiguous true lock preserved when no control record");
  assert.equal(result.kept, 1);
  assert.equal(values.has("undoLocks/student_no_control"), true);
});

test("orphan cleanup does nothing when deletion is disabled", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_orphan_disabled: true },
    "studentTeachingControl/student_orphan_disabled": { status: "ended", generation: 1 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now });
  assert.equal(result.scanned, 0);
  assert.equal(result.removed, 0);
  assert.equal(values.has("undoLocks/student_orphan_disabled"), true, "lock preserved when deletion disabled");
});

test("orphan cleanup handles empty lock paths", async () => {
  const now = 2_000_000_000_000;
  const { database } = memoryDatabase({});
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 0);
  assert.equal(result.removed, 0);
  assert.equal(result.kept, 0);
  assert.equal(result.errors, 0);
});

test("orphan cleanup transaction safety preserves ambiguous true lock", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    undoLocks: { student_tx: true },
    "studentTeachingControl/student_tx": { status: "ended", generation: 1 },
  });
  const result = await cleanupOrphanTeachingLocks({ database, now, deleteEnabled: true });
  assert.equal(result.removed, 0, "ambiguous true lock not removed by transaction");
  const remaining = (await database.ref("undoLocks/student_tx").get()).val();
  assert.equal(remaining, true, "lock atomically preserved");
  assert.equal(values.has("undoLocks/student_tx"), true);
});

test("expired management gates are physically removed", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "managementGates/challenges/student_1/teacher_1": { owner: "abc", generation: 1, acquiredAt: now - 600_000, expiresAt: now - 10_000 },
    "managementGates/challenges/student_2/teacher_2": { owner: "def", generation: 2, acquiredAt: now - 300_000, expiresAt: now + 300_000 },
    "managementGates/boardAnnotations/student_3/ann_1": { owner: "ghi", generation: 1, acquiredAt: now - 600_000, expiresAt: now - 5_000 },
  });
  const result = await cleanupExpiredManagementGates({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 3, "should scan 3 gate records");
  assert.equal(result.removed, 2, "should remove 2 expired gates");
  assert.equal(result.kept, 1, "should keep 1 valid gate");
  assert.equal(values.has("managementGates/challenges/student_1/teacher_1"), false);
  assert.equal(values.has("managementGates/challenges/student_2/teacher_2"), true, "valid gate preserved");
  assert.equal(values.has("managementGates/boardAnnotations/student_3/ann_1"), false);
});

test("management gate with missing expiresAt is preserved", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "managementGates/challenges/student_1/teacher_1": { owner: "abc", generation: 1, acquiredAt: now - 600_000 },
  });
  const result = await cleanupExpiredManagementGates({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 1);
  assert.equal(result.removed, 0, "gate without expiresAt preserved");
  assert.equal(result.kept, 1);
  assert.equal(values.has("managementGates/challenges/student_1/teacher_1"), true);
});

test("management gate cleanup does nothing when deletion disabled", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "managementGates/challenges/student_1/teacher_1": { owner: "abc", generation: 1, acquiredAt: now - 600_000, expiresAt: now - 10_000 },
  });
  const result = await cleanupExpiredManagementGates({ database, now });
  assert.equal(result.scanned, 0);
  assert.equal(result.removed, 0);
  assert.equal(values.has("managementGates/challenges/student_1/teacher_1"), true, "gate preserved when deletion disabled");
});

test("management gate cleanup handles empty managementGates", async () => {
  const now = 2_000_000_000_000;
  const { database } = memoryDatabase({});
  const result = await cleanupExpiredManagementGates({ database, now, deleteEnabled: true });
  assert.equal(result.scanned, 0);
  assert.equal(result.removed, 0);
  assert.equal(result.kept, 0);
  assert.equal(result.errors, 0);
});

function stampAbandonedSaved(record, migrationAt) {
  const next = pruneEmptyRtdbObjects({ ...record, retentionMigrationAt: migrationAt,
    retentionMigrationVersion: 1, retentionSchemaVersion: 1, retentionBytes: 0 });
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.retentionBytes === size) break;
    next.retentionBytes = size;
  }
  return next;
}

function coverageQueueEntries(values) {
  const out = [];
  for (const key of values.keys()) {
    if (!key.startsWith("expiryQueue/") || key.split("/").length !== 2) continue;
    const value = values.get(key);
    if (value && typeof value === "object" && value.category) out.push(value);
  }
  return out;
}

test("coverage stamps a legacy finished saved game, its matching snapshot, and enrolls it once", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 72 * 60 * 60 * 1000;
  const uid = "student_cov";
  const gameId = "play_cov1";
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const record = { gameId, status: "finished", finished: true, fen: "cov-fen", updatedAt, moveHistory: [] };
  const snapshotRecord = { gameId, status: "finished", finished: true, fen: "cov-fen", updatedAt, moveHistory: [] };
  const { database, values } = memoryDatabase({ [path]: record, [`liveBoards/${uid}/savedPlay`]: snapshotRecord });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.savedPlayGames.enrolled, 1, JSON.stringify(result.counts));
  assert.ok(result.counts.savedPlayGames.stamped >= 1);
  const stored = values.get(path);
  assert.equal(stored.retentionMigrationVersion, 1);
  assert.equal(stored.retentionMigrationAt, now);
  assert.equal(stored.retentionSchemaVersion, 1);
  assert.equal(stored.retentionBytes, Buffer.byteLength(JSON.stringify(stored), "utf8"));
  const generation = lifecycleGenerationFor("savedPlayGames", gameId, stored);
  assert.equal(values.get(`expiryQueue/${expiryQueueKey("savedPlayGames", gameId, generation, uid)}`)?.expiresAt, now + RETENTION_MS);
  const storedSnapshot = values.get(`liveBoards/${uid}/savedPlay`);
  assert.equal(storedSnapshot.retentionMigrationAt, now, "matching finished snapshot is stamped with the same migration");
  const second = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(second.counts.savedPlayGames.alreadyQueued, 1, "re-running coverage does not duplicate the queue entry");
});

test("coverage enrolls an already-stamped finished saved game without restamping", async () => {
  const now = 2_000_000_000_000;
  const lifecycleAt = now - 72 * 60 * 60 * 1000;
  const uid = "student_cov2";
  const gameId = "play_cov2";
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const record = stampSavedGameLifecycle({ gameId, status: "finished", finished: true,
    fen: "cov2-fen", updatedAt: lifecycleAt, moveHistory: [] }, lifecycleAt);
  const { database, values } = memoryDatabase({ [path]: record });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.savedPlayGames.enrolled, 1);
  assert.equal(result.counts.savedPlayGames.stamped, 0);
  assert.equal(coverageQueueEntries(values).filter((entry) => entry.category === "savedPlayGames").length, 1);
});

test("coverage stamps a legacy active local game from verified activity and enrolls it due", async () => {
  const now = 2_000_000_000_000;
  const uid = "student_cov_local";
  const gameId = "local_cov";
  const lastActivityAt = now - 72 * 60 * 60 * 1000;
  const path = `users/${uid}/playTraining/localGames/${gameId}`;
  const record = { uid, meta: { kind: "local", gameId, status: "active",
    lastActivityAt, updatedAt: lastActivityAt },
    gameState: { fen: "local-cov-fen", moveHistory: [] }, training: {}, sync: {} };
  const { database, values } = memoryDatabase({ [path]: record });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.localGames.enrolled, 1, JSON.stringify(result.counts.localGames));
  assert.equal(result.counts.localGames.stamped, 1);
  const stored = values.get(path);
  assert.ok(String(stored.meta.retentionGeneration).startsWith("lg_"));
  assert.equal(stored.meta.retentionMigrationAt, undefined);
  assert.equal(stored.meta.retentionBytes, Buffer.byteLength(JSON.stringify(stored), "utf8"));
  const entry = coverageQueueEntries(values).find((row) => row.category === "localGames");
  assert.equal(entry.expiresAt, lastActivityAt + RETENTION_MS);
});

test("coverage enrolls terminal invites, student annotations, and retired room history", async () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const invite = { inviteId, senderUid: "sender_cov", senderEmail: null, targetUid: "target_cov", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_cov", blackUid: "target_cov", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_cov", locked: true, configuredAt: now - 600_000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "expired",
    createdAt: now - 600_000, expiresAt: now - 300_000, expiredAt: now - 300_000,
    requestHash: "e".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const roomId = "p_012345678901234567890123456789";
  const { database, values } = memoryDatabase({
    [`playInvites/${inviteId}`]: invite,
    "boardAnnotations/students/student_ann_cov": { updatedBy: "teacher_cov", updatedAt: now - 600_000,
      shapes: [{ orig: "a1", dest: "a8", brush: "green", modifier: null, brushColor: null, destColor: null }] },
    [`retentionFences/roomHistory/${roomId}`]: { schemaVersion: 1, roomId, status: "cancelled",
      retiredAt: now - 600_000, retentionGeneration: "rh_cov_generation" },
    [`rooms/${roomId}`]: { status: "cancelled", meta: { createdAt: now - 700_000 } }
  });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.playInvites.enrolled, 1, JSON.stringify(result.counts));
  assert.equal(result.counts.studentAnnotations.enrolled, 1);
  assert.equal(result.counts.roomHistory.enrolled, 1);
  assert.equal(coverageQueueEntries(values).length, 3);
});

test("mutation-lock sweep removes only leases already expired at the observed value", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "retentionLocks/localGames/student_lock/game_old": { owner: "a", leaseUntil: now - 1000 },
    "retentionLocks/localGames/student_lock/game_live": { owner: "b", leaseUntil: now + 60_000 }
  });
  const result = await cleanupExpiredMutationLocks({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.removed, 1, JSON.stringify(result));
  assert.equal(result.kept, 1);
  assert.equal(values.has("retentionLocks/localGames/student_lock/game_old"), false);
  assert.equal(values.has("retentionLocks/localGames/student_lock/game_live"), true);
  assert.equal(result.cursor, null, "an exhausted sweep wraps its cursor");
});

test("stale local-game session markers are pruned and the abandoned game is deleted", async () => {
  const now = 2_000_000_000_000;
  const lastActivityAt = now - 50 * 60 * 60 * 1000;
  const uid = "student_stale_session";
  const path = `users/${uid}/playTraining/localGames/local_stale`;
  const game = stampLocalGameLifecycle({ uid, meta: { kind: "local", gameId: "local_stale", status: "active",
    lastActivityAt, updatedAt: lastActivityAt },
    sync: { gameOwnerSessionId: "sess_stale", trainingOwnerSessionId: "train_stale" },
    activeSessions: { sess_stale: { schemaVersion: 1, gameOwnerSessionId: "sess_stale",
      trainingOwnerSessionId: "train_stale", lastActiveAt: lastActivityAt } },
    training: { completedTurns: {} } });
  const { database, values } = memoryDatabase({ [path]: game });
  const result = await permanentlyDeleteLocalGame({ database, uid, gameId: "local_stale", now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(path), false);
});

test("abandoned saved games delete after migration eligibility when presence is stale", async () => {
  const now = 2_000_000_000_000;
  const migrationAt = now - 50 * 60 * 60 * 1000;
  const uid = "student_abandoned_saved";
  const gameId = "play_abandoned_1";
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const record = stampAbandonedSaved({ gameId, status: "left", finished: false,
    fen: "abandoned-fen", updatedAt: migrationAt - 1000, moveHistory: [] }, migrationAt);
  const { database, values } = memoryDatabase({ [path]: record,
    [`adminWatchIndex/savedGames/${uid}/${gameId}`]: { gameId },
    [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: { gameId } });
  const result = await permanentlyDeleteSavedGame({ database, uid, gameId, now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(result.reason, "abandoned-saved-game");
  assert.equal(values.has(path), false);
  assert.equal(values.has(`adminWatchIndex/savedGames/${uid}/${gameId}`), false);
  assert.equal(values.has(`managementDirectory/savedPlayGames/${uid}/${gameId}`), false);
  assert.equal(values.has(`retentionFences/savedPlayGames/${uid}/${gameId}`), true);
});

test("abandoned saved games stay protected with fresh presence or post-migration writes", async () => {
  const now = 2_000_000_000_000;
  const migrationAt = now - 50 * 60 * 60 * 1000;
  const uid = "student_abandoned_saved2";
  const gameId = "play_abandoned_2";
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const fresh = stampAbandonedSaved({ gameId, status: "active", finished: false,
    fen: "abandoned-fen", updatedAt: migrationAt - 1000, moveHistory: [] }, migrationAt);
  const freshDb = memoryDatabase({ [path]: fresh,
    [`presence/${uid}`]: { online: true, lastActive: now - 1000, connections: { c1: { online: true, lastActive: now - 1000 } } } });
  const protectedResult = await permanentlyDeleteSavedGame({ database: freshDb.database, uid, gameId, now, deleteEnabled: true });
  assert.equal(protectedResult.deleted, false, JSON.stringify(protectedResult));
  assert.equal(protectedResult.reason, "active-presence-present");
  assert.equal(freshDb.values.has(path), true);

  const rewritten = stampAbandonedSaved({ gameId, status: "left", finished: false,
    fen: "abandoned-fen", updatedAt: migrationAt + 1000, moveHistory: [] }, migrationAt);
  const rewrittenDb = memoryDatabase({ [path]: rewritten });
  const rewrittenResult = await permanentlyDeleteSavedGame({ database: rewrittenDb.database, uid, gameId, now, deleteEnabled: true });
  assert.equal(rewrittenResult.deleted, false, JSON.stringify(rewrittenResult));
  assert.equal(rewrittenDb.values.has(path), true, "a write after migration proves the record is not abandoned");
});

test("coverage restamps retentionBytes on a generated local game whose client stamp drifted", async () => {
  const now = 2_000_000_000_000;
  const uid = "student_drift";
  const gameId = "local_drift";
  const path = `users/${uid}/playTraining/localGames/${gameId}`;
  const record = { uid, meta: { kind: "local", gameId, status: "active",
    lastActivityAt: now - 50 * 60 * 60 * 1000, updatedAt: now - 50 * 60 * 60 * 1000,
    retentionSchemaVersion: 1, retentionGeneration: "lg_123_abc", retentionBytes: 12345 },
    gameState: { fen: "drift-fen", moveHistory: [] }, training: {}, sync: {} };
  const { database, values } = memoryDatabase({ [path]: record });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.localGames.stamped, 1, JSON.stringify(result.counts.localGames));
  const stored = values.get(path);
  assert.equal(stored.meta.retentionBytes, Buffer.byteLength(JSON.stringify(stored), "utf8"));
  const deletion = await permanentlyDeleteLocalGame({ database, uid, gameId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
});

test("coverage stamps trainingColor and status-less saved games and shell stubs, then deletion removes them", async () => {
  const now = 2_000_000_000_000;
  const uid = "student_saved_shapes";
  const base = { fen: "shape-fen", moveHistory: [], source: "play", page: "play", updatedAt: now - 72 * 60 * 60 * 1000 };
  const { database, values } = memoryDatabase({
    [`liveBoards/${uid}/savedPlayGames/play_tc_finished`]: { ...base, gameId: "play_tc_finished",
      status: "finished", finished: true, trainingColor: "white" },
    [`liveBoards/${uid}/savedPlayGames/play_statusless`]: { ...base, gameId: "play_statusless", trainingColor: "black" },
    [`liveBoards/${uid}/savedPlayGames/play_shell`]: { trainingColor: "white" }
  });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.savedPlayGames.enrolled, 3, JSON.stringify(result.counts.savedPlayGames));
  const statusless = values.get(`liveBoards/${uid}/savedPlayGames/play_statusless`);
  assert.equal(statusless.status, "left", "status-less full record is normalized to left");
  assert.equal(statusless.finished, false);
  assert.ok(abandonedSavedQueueEntry(uid, "play_statusless", statusless), "reconciler fallback entry exists for the normalized record");
  const shell = values.get(`liveBoards/${uid}/savedPlayGames/play_shell`);
  assert.equal(shell.gameId, "play_shell");
  assert.ok(shellSavedQueueEntry(uid, "play_shell", shell), "shell queue entry exists for the reconciler fallback");
  const later = now + 49 * 60 * 60 * 1000;
  for (const gameId of ["play_statusless", "play_shell"]) {
    const deletion = await permanentlyDeleteSavedGame({ database, uid, gameId, now: later, deleteEnabled: true });
    assert.equal(deletion.deleted, true, `${gameId}: ${JSON.stringify(deletion)}`);
    assert.equal(values.has(`liveBoards/${uid}/savedPlayGames/${gameId}`), false);
  }
});

test("coverage enrolls and deletes a legacy-TTL terminal invite without a schema stamp", async () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_0123456789abcdef0123456789abcd";
  const createdAt = now - 600_000;
  const invite = { inviteId, senderUid: "sender_legacy", senderEmail: null, targetUid: "target_legacy", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_legacy", blackUid: "target_legacy", clockMode: "minutes", minutes: 10, ms: 600_000,
      configuredBy: "sender_legacy", locked: true, configuredAt: createdAt },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "expired",
    createdAt, expiresAt: createdAt + 600_000, expiredAt: createdAt + 600_000,
    requestHash: "f".repeat(64) };
  const { database, values } = memoryDatabase({ [`playInvites/${inviteId}`]: invite });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.playInvites.enrolled, 1, JSON.stringify(result.counts.playInvites));
  const deletion = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true, allowLegacyRecord: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal(values.has(`playInvites/${inviteId}`), false);
});

test("accepted invite deletion accepts a verified room that later cancelled", async () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_1123456789abcdef0123456789abcd";
  const roomId = "p_112345678901234567890123456789";
  const invite = { inviteId, senderUid: "sender_acc", senderEmail: null, targetUid: "target_acc", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_acc", blackUid: "target_acc", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_acc", locked: true, configuredAt: now - 600_000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "accepted",
    createdAt: now - 600_000, expiresAt: now - 300_000, acceptedBy: "target_acc", roomId, acceptedAt: now - 500_000,
    requestHash: "a".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const { database, values } = memoryDatabase({
    [`playInvites/${inviteId}`]: invite,
    [`rooms/${roomId}`]: { status: "cancelled", participants: { target_acc: true, sender_acc: true },
      meta: { inviteId, createdAt: now - 500_000 } }
  });
  const deletion = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal(values.has(`playInvites/${inviteId}`), false);
  assert.equal(values.has(`rooms/${roomId}`), true, "invite deletion never deletes the room itself");
});

test("dangling local-game index pointers clear only when stale and the game is verified absent", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "users/student_dangling/playTraining/index": { currentLocalGameId: "missing_game", updatedAt: now - 72 * 60 * 60 * 1000 },
    "users/student_fresh/playTraining/index": { currentLocalGameId: "missing_fresh", updatedAt: now - 1000 },
    "users/student_existing/playTraining/index": { currentLocalGameId: "existing_game", updatedAt: now - 72 * 60 * 60 * 1000 },
    "users/student_existing/playTraining/localGames/existing_game": { uid: "student_existing",
      meta: { kind: "local", gameId: "existing_game", status: "active" } }
  });
  const result = await cleanupDanglingLocalGameIndexPointers({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.cleared, 1, JSON.stringify(result));
  assert.equal(result.kept, 2);
  assert.equal(values.get("users/student_dangling/playTraining/index")?.currentLocalGameId ?? null, null);
  assert.equal(values.get("users/student_fresh/playTraining/index").currentLocalGameId, "missing_fresh");
  assert.equal(values.get("users/student_existing/playTraining/index").currentLocalGameId, "existing_game");
});

test("accepted invite deletion accepts a terminal room whose participants were pruned", async () => {
  const now = 2_000_000_000_000;
  const inviteId = "i_2123456789abcdef0123456789abcd";
  const roomId = "p_212345678901234567890123456789";
  const invite = { inviteId, senderUid: "sender_pruned", senderEmail: null, targetUid: "target_pruned", targetEmail: null,
    inviterColor: "white", gameConfig: { whiteUid: "sender_pruned", blackUid: "target_pruned", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_pruned", locked: true, configuredAt: now - 600_000 },
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "accepted",
    createdAt: now - 600_000, expiresAt: now - 300_000, acceptedBy: "target_pruned", roomId, acceptedAt: now - 500_000,
    requestHash: "b".repeat(64), retentionSchemaVersion: 1, retentionBytes: 900 };
  const { database, values } = memoryDatabase({
    [`playInvites/${inviteId}`]: invite,
    [`rooms/${roomId}`]: { status: "cancelled", participants: {}, meta: { inviteId, createdAt: now - 500_000 } }
  });
  const deletion = await permanentlyDeleteClosedInvitation({ database, inviteId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal(values.has(`playInvites/${inviteId}`), false);
});

test("local queue entries expire active games from verified activity ahead of migration grace", () => {
  const now = 2_000_000_000_000;
  const migrationAt = now - 1000;
  const lastActivityAt = now - 72 * 60 * 60 * 1000;
  const base = { uid: "student_act", meta: { kind: "local", gameId: "local_act", retentionSchemaVersion: 1,
    retentionGeneration: "lg_activity_1", retentionMigrationAt: migrationAt, retentionMigrationVersion: 1,
    lastActivityAt } };
  const active = structuredClone(base); active.meta.status = "active"; active.meta.retentionBytes = 100;
  const activeFake = { ...active, gameState: { fen: "x".repeat(90) } };
  activeFake.meta.retentionBytes = Buffer.byteLength(JSON.stringify(activeFake), "utf8");
  const activeEntry = expiryQueueEntryFor("localGames", "local_act", "student_act", activeFake, {});
  assert.equal(activeEntry?.value.expiresAt, lastActivityAt + RETENTION_MS);
  const ended = structuredClone(activeFake); ended.meta.status = "ended"; ended.meta.retentionCompletedAt = lastActivityAt;
  const endedEntry = expiryQueueEntryFor("localGames", "local_act", "student_act", ended, {});
  assert.equal(endedEntry?.value.expiresAt, migrationAt + RETENTION_MS, "ended games keep migration/completion precedence");
});

test("abandoned saved queue entries expire from activity and delete despite a fresh migration stamp", async () => {
  const now = 2_000_000_000_000;
  const updatedAt = now - 72 * 60 * 60 * 1000;
  const uid = "student_act_saved";
  const gameId = "play_act_saved";
  const record = stampAbandonedSaved({ gameId, status: "active", finished: false,
    fen: "activity-fen", updatedAt, moveHistory: [] }, now);
  const entry = abandonedSavedQueueEntry(uid, gameId, record);
  assert.equal(entry?.value.expiresAt, updatedAt + RETENTION_MS);
  const { database, values } = memoryDatabase({ [`liveBoards/${uid}/savedPlayGames/${gameId}`]: record });
  const deletion = await permanentlyDeleteSavedGame({ database, uid, gameId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal(values.has(`liveBoards/${uid}/savedPlayGames/${gameId}`), false);
});

test("old active local games delete from verified activity ahead of a fresh migration stamp", async () => {
  const now = 2_000_000_000_000;
  const lastActivityAt = now - 72 * 60 * 60 * 1000;
  const uid = "student_act_local";
  const path = `users/${uid}/playTraining/localGames/local_act_del`;
  const game = stampLocalGameLifecycle({ uid, meta: { kind: "local", gameId: "local_act_del", status: "active",
    lastActivityAt, updatedAt: lastActivityAt, retentionMigrationAt: now, retentionMigrationVersion: 1 },
    training: { completedTurns: {} } });
  const { database, values } = memoryDatabase({ [path]: game });
  const result = await permanentlyDeleteLocalGame({ database, uid, gameId: "local_act_del", now, deleteEnabled: true });
  assert.equal(result.deleted, true, JSON.stringify(result));
  assert.equal(values.has(path), false);
});

test("coverage fences and enrolls an unfenced cancelled room with gameplay", async () => {
  const now = 2_000_000_000_000;
  const retiredAt = now - 72 * 60 * 60 * 1000;
  const roomId = "p_312345678901234567890123456789";
  const room = { status: "cancelled", meta: { createdAt: retiredAt - 500_000 },
    participants: {}, history: { move_1: { revision: 1, uci: "e2e4", san: "e4", ts: retiredAt } } };
  const { database, values } = memoryDatabase({
    [`rooms/${roomId}`]: room,
    [`boardAnnotations/rooms/${roomId}`]: { updatedBy: "student_fence", updatedAt: retiredAt, shapes: [] }
  });
  const result = await enrollMissingRetentionCoverage({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.counts.roomHistory.enrolled, 1, JSON.stringify(result.counts.roomHistory));
  assert.equal(values.get(`retentionFences/roomHistory/${roomId}`)?.status, "cancelled");
  const deletion = await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true });
  assert.equal(deletion.deleted, true, JSON.stringify(deletion));
  assert.equal(values.has(`rooms/${roomId}`), false);
  const annotation = await permanentlyDeleteClosedRoomAnnotation({ database, roomId, now, deleteEnabled: true });
  assert.equal(annotation.deleted, true, JSON.stringify(annotation));
  assert.equal(values.has(`boardAnnotations/rooms/${roomId}`), false);
});

test("stale presence connections sweep removes only connections beyond the stale threshold", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "presence/student_pres/connections/old_conn": { online: true, lastActive: now - 72 * 3600000 },
    "presence/student_pres/connections/mid_conn": { online: true, lastActive: now - 2 * 3600000 },
    "presence/student_pres/connections/fresh_conn": { online: true, lastActive: now - 1000 },
    "presence/student_pres2/connections/recent_conn": { online: false, lastActive: now - 60_000 }
  });
  const result = await cleanupStalePresenceConnections({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.removed, 1, JSON.stringify(result));
  assert.equal(values.has("presence/student_pres/connections/old_conn"), false);
  assert.equal(values.has("presence/student_pres/connections/mid_conn"), true, "two-hour connection survives under the restored 48-hour threshold");
  assert.equal(values.has("presence/student_pres/connections/fresh_conn"), true);
  assert.equal(values.has("presence/student_pres2/connections/recent_conn"), true);
});

test("stale room references sweep removes only derived views whose canonical record is absent", async () => {
  const now = 2_000_000_000_000;
  const { database, values } = memoryDatabase({
    "authorization/teacherRooms/teacher_a/m_gone": { roomId: "m_gone", status: "pending" },
    "authorization/teacherRooms/teacher_a/m_live": { roomId: "m_live", status: "active" },
    "rooms/m_live": { status: "active", meta: { createdAt: now - 1000 } },
    "adminWatchIndex/savedGames/student_ref/play_gone": { gameId: "play_gone" },
    "adminWatchIndex/savedGames/student_ref/play_live": { gameId: "play_live" },
    "liveBoards/student_ref/savedPlayGames/play_live": { gameId: "play_live", status: "active", finished: false },
    "managementDirectory/playInvites/i_gone": { inviteId: "i_gone", createdAt: now - 1000 }
  });
  const result = await cleanupStaleRoomReferences({ database, now, deadlineAt: now + 60_000, cursors: {} });
  assert.equal(result.removedTeacherRooms, 1, JSON.stringify(result));
  assert.equal(result.removedAdminWatchSavedGames, 1, JSON.stringify(result));
  assert.equal(result.removedManagementDirectory, 1, JSON.stringify(result));
  assert.equal(values.has("authorization/teacherRooms/teacher_a/m_gone"), false);
  assert.equal(values.has("authorization/teacherRooms/teacher_a/m_live"), true);
  assert.equal(values.has("adminWatchIndex/savedGames/student_ref/play_gone"), false);
  assert.equal(values.has("adminWatchIndex/savedGames/student_ref/play_live"), true);
  assert.equal(values.has("managementDirectory/playInvites/i_gone"), false);
});

test("stale live-board sweep clears session fields only when inactive beyond retention and presence is stale", async () => {
  const now = 2_000_000_000_000;
  const staleAt = now - 72 * 60 * 60 * 1000;
  const { database, values } = memoryDatabase({
    "liveBoards/student_staleboard": {
      fen: "stale-fen", moveHistory: [{ san: "e4" }], playTraining: { adminScore: 3 }, state: { phase: "idle" },
      updatedAt: staleAt, savedPlay: { gameId: "play_gone", fen: "snap-fen", updatedAt: staleAt - 1000 },
      savedPlayGames: { play_keep: { gameId: "play_keep", status: "active", finished: false } }
    },
    "retentionFences/savedPlayGames/student_staleboard/play_gone": { status: "deleted", deletedAt: staleAt },
    "liveBoards/student_liveboard": {
      fen: "live-fen", moveHistory: [{ san: "d4" }], updatedAt: staleAt, savedPlayGames: {}
    },
    "presence/student_liveboard/connections/c1": { online: true, lastActive: now - 1000 },
    "liveBoards/student_recentboard": { fen: "recent-fen", updatedAt: now - 1000 }
  });
  const result = await cleanupStaleLiveBoardState({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.cleared, 1, JSON.stringify(result));
  assert.equal(result.savedPlayRemoved, 1, JSON.stringify(result));
  const cleared = values.get("liveBoards/student_staleboard");
  assert.equal(cleared.fen, undefined);
  assert.equal(cleared.moveHistory, undefined);
  assert.equal(cleared.playTraining, undefined);
  assert.equal(cleared.updatedAt, undefined);
  assert.equal(cleared.savedPlay, undefined, "fence-proven orphan snapshot removed");
  assert.deepEqual(cleared.savedPlayGames, { play_keep: { gameId: "play_keep", status: "active", finished: false } },
    "canonical saved games are never touched by the live-board sweep");
  assert.equal(values.get("liveBoards/student_liveboard").fen, "live-fen", "fresh presence protects the board");
  assert.equal(values.get("liveBoards/student_recentboard").fen, "recent-fen", "recent activity protects the board");
});

test("wave4: fully processed run with exhausted discovery wraps the cursor immediately", () => {
  const startCursor = { expiresAt: 1_800_000_000_000, key: "q_prior" };
  const processingCursor = { expiresAt: 1_800_000_000_050, key: "q_processed" };
  assert.equal(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 2, processedCount: 2,
    processingCursor, discoveryCursor: null, startCursor }), null,
  "all candidates processed + window exhausted must wrap instead of parking mid-window");
  assert.deepEqual(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 5, processedCount: 2,
    processingCursor, discoveryCursor: null, startCursor }), processingCursor,
  "partial processing keeps fair-progress cursor");
  assert.deepEqual(retentionCursorAfterRun({ deletionEnabled: true, discoveredCount: 2, processedCount: 2,
    processingCursor, discoveryCursor: { expiresAt: 1_800_000_000_100, key: "q_more" }, startCursor }), processingCursor,
  "unscanned pages ahead keep the processing cursor");
});

test("wave4: saved generation priority is lifecycle > migration > started", () => {
  const base = { gameId: "play_gen" };
  assert.equal(lifecycleGenerationFor("savedPlayGames", "play_gen",
    { ...base, startedAt: 1000 }), "play_gen:started:1000");
  assert.equal(lifecycleGenerationFor("savedPlayGames", "play_gen",
    { ...base, startedAt: 1000, retentionMigrationVersion: 1, retentionMigrationAt: 2000 }),
    "play_gen:migration:2000");
  assert.equal(lifecycleGenerationFor("savedPlayGames", "play_gen",
    { ...base, startedAt: 1000, retentionMigrationVersion: 1, retentionMigrationAt: 2000, retentionLifecycleAt: 3000 }),
    "play_gen:3000");
  assert.equal(lifecycleGenerationFor("savedPlayGames", "play_gen", base), null);
});

function exactBytesRecord(record) {
  const next = { ...record, retentionBytes: 0 };
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(next), "utf8");
    if (next.retentionBytes === size) break;
    next.retentionBytes = size;
  }
  return next;
}

test("wave4: unfinished saved games get a queue entry at creation from startedAt/activity", () => {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const startedAt = 1_800_000_000_000;
  const active = exactBytesRecord({ gameId: "play_wave4", startingFen: START, status: "active", finished: false,
    fen: START, moveHistory: [], updatedAt: startedAt + 4000, startedAt, retentionSchemaVersion: 1 });
  const entry = expiryQueueEntryFor("savedPlayGames", "play_wave4", "student_wave4", active, {});
  assert.ok(entry, "active started record must be queued at creation");
  assert.equal(entry.value.generation, `play_wave4:started:${startedAt}`);
  assert.equal(entry.value.expiresAt, startedAt + 4000 + RETENTION_MS, "expiry follows last activity");
  const refreshed = expiryQueueEntryFor("savedPlayGames", "play_wave4", "student_wave4",
    { ...active, updatedAt: startedAt + 999_000 }, {});
  assert.equal(refreshed.value.expiresAt, startedAt + 999_000 + RETENTION_MS, "activity refresh moves expiry");
  const { startedAt: _drop, ...noStarted } = exactBytesRecord(active);
  assert.equal(expiryQueueEntryFor("savedPlayGames", "play_wave4", "student_wave4", noStarted, {}), null,
    "active record without any lifecycle stamp stays to coverage fallback");
  const finishedUnstamped = exactBytesRecord({ ...active, status: "finished", finished: true, completedAt: startedAt + 5000 });
  const finishedEntry = expiryQueueEntryFor("savedPlayGames", "play_wave4", "student_wave4", finishedUnstamped, {});
  assert.ok(finishedEntry, "finished record with completedAt is queued immediately");
  assert.equal(finishedEntry.value.expiresAt, startedAt + 5000 + RETENTION_MS,
    "expiry follows completedAt (+48h) for finished games");
  assert.equal(finishedEntry.value.generation, `play_wave4:started:${startedAt}`,
    "generation remains started-based (no lifecycle/migration stamp)");
  const abandoned = abandonedSavedQueueEntry("student_wave4", "play_wave4", active);
  assert.equal(abandoned?.value.expiresAt, entry.value.expiresAt, "abandoned fallback agrees on started records");
});

test("wave4: scores-only shells are shells and enroll from startedAt", () => {
  assert.equal(isShellSavedRecord({ scoresByPly: { "1": { accuracy: 90 } } }), true);
  assert.equal(isShellSavedRecord({ scoresByPly: {}, fen: "x" }), false);
  const startedAt = 1_800_000_000_000;
  const shell = exactBytesRecord({ gameId: "play_shell", scoresByPly: { "1": { accuracy: 90 } },
    startedAt, retentionSchemaVersion: 1 });
  const entry = shellSavedQueueEntry("student_wave4", "play_shell", shell);
  assert.ok(entry, "started shell must enroll");
  assert.equal(entry.value.generation, `play_shell:started:${startedAt}`);
  assert.equal(entry.value.expiresAt, startedAt + RETENTION_MS);
});

test("wave4: stale live-board sweep removes the derived AdminWatch students entry only when not newer", async () => {
  const now = 2_000_000_000_000;
  const staleAt = now - 72 * 60 * 60 * 1000;
  const { database, values } = memoryDatabase({
    "liveBoards/student_idxgone": { fen: "stale-fen", updatedAt: staleAt },
    "adminWatchIndex/students/student_idxgone": { uid: "student_idxgone", fen: "stale-fen", updatedAt: staleAt },
    "liveBoards/student_idxfresh": { fen: "stale-fen-2", updatedAt: staleAt },
    "adminWatchIndex/students/student_idxfresh": { uid: "student_idxfresh", fen: "fresh-fen", updatedAt: now - 1000 }
  });
  const result = await cleanupStaleLiveBoardState({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.cleared, 2, JSON.stringify(result));
  assert.equal(result.studentsIndexRemoved, 1, JSON.stringify(result));
  assert.equal(values.has("adminWatchIndex/students/student_idxgone"), false, "derived entry at cleared stamp removed");
  assert.equal(values.has("adminWatchIndex/students/student_idxfresh"), true, "newer index entry kept");
});

test("wave4-deploy: roomHistory queue entry is obsolete once the room is deleted (no protected loop)", () => {
  const retiredAt = 1_999_900_000_000;
  const roomId = "room_already_deleted";
  const marker = { schemaVersion: 1, roomId, status: "cancelled", retiredAt, retentionGeneration: "retired_already_deleted" };
  assert.equal(expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt, room: null }), null,
    "absent room: entry must not regenerate (production looped 8 entries as protected every other hour)");
  const room = { status: "cancelled", meta: { createdAt: retiredAt - 1_000 }, history: {
    move_1: { revision: 1, san: "e4", ts: retiredAt - 500 } } };
  assert.ok(expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt, room }),
    "present room: entry still generated for scheduled deletion");
  assert.ok(expiryQueueEntryFor("roomHistory", roomId, null, marker, { roomRetiredAt: retiredAt }),
    "direct callers without room context keep legacy entry generation");
});

test("wave5: AdminWatch students sweep removes orphaned and stale-board entries, protects active/fresh/concurrent state", async () => {
  const now = 2_000_000_000_000;
  const staleAt = now - 72 * 60 * 60 * 1000;
  const entry = (uid, updatedAt) => ({ uid, fen: "mirror-fen", updatedAt });
  const { database, values } = memoryDatabase({
    "adminWatchIndex/students/student_orphan": entry("student_orphan", staleAt),
    "adminWatchIndex/students/student_container": entry("student_container", staleAt),
    "liveBoards/student_container": { savedPlayGames: { play_keep: { gameId: "play_keep", status: "active" } } },
    "adminWatchIndex/students/student_staleboard": entry("student_staleboard", staleAt),
    "liveBoards/student_staleboard": { fen: "stale-fen", updatedAt: staleAt },
    "adminWatchIndex/students/student_newerboard": entry("student_newerboard", staleAt),
    "liveBoards/student_newerboard": { fen: "new-fen", updatedAt: now - 1000 },
    "adminWatchIndex/students/student_freshorphan": entry("student_freshorphan", now - 1000),
    "adminWatchIndex/students/student_activeorphan": entry("student_activeorphan", staleAt),
    "presence/student_activeorphan/connections/c1": { online: true, lastActive: now - 1000 },
    "adminWatchIndex/students/student_mismatch": { uid: "someone_else", fen: "mirror-fen", updatedAt: staleAt },
    "adminWatchIndex/students/student_nostamp": { uid: "student_nostamp", fen: "mirror-fen" }
  });
  const result = await cleanupStaleAdminWatchStudents({ database, now, deadlineAt: now + 60_000, cursor: null });
  assert.equal(result.removed, 3, JSON.stringify(result));
  assert.equal(result.removedOrphaned, 2, JSON.stringify(result));
  assert.equal(result.removedStaleBoard, 1, JSON.stringify(result));
  assert.equal(values.has("adminWatchIndex/students/student_orphan"), false, "absent board: orphaned entry removed");
  assert.equal(values.has("adminWatchIndex/students/student_container"), false, "cleared board container: orphaned entry removed");
  assert.deepEqual(values.get("liveBoards/student_container"),
    { savedPlayGames: { play_keep: { gameId: "play_keep", status: "active" } } },
    "canonical board content is never touched by the students sweep");
  assert.equal(values.has("adminWatchIndex/students/student_staleboard"), false, "stale board at entry stamp: entry removed");
  assert.equal(values.get("liveBoards/student_staleboard").fen, "stale-fen", "board itself is left for the live-board sweep");
  assert.equal(values.has("adminWatchIndex/students/student_newerboard"), true, "board newer than entry: kept");
  assert.equal(values.has("adminWatchIndex/students/student_freshorphan"), true, "fresh entry: kept");
  assert.equal(values.has("adminWatchIndex/students/student_activeorphan"), true, "fresh presence protects orphaned entry");
  assert.equal(values.has("adminWatchIndex/students/student_mismatch"), true, "uid mismatch: kept");
  assert.equal(values.has("adminWatchIndex/students/student_nostamp"), true, "entry without stamp: kept");
});

test("wave6: retention defaults restored to 48 hours in shared policy and AdminWatch mirror", async () => {
  const savedEnv = process.env.RTDB_RETENTION_MS;
  delete process.env.RTDB_RETENTION_MS;
  try {
    const shared = await import("../src/shared.js?wave6-default");
    assert.equal(shared.RETENTION_MS, 172800000, "shared policy default is the original 48 hours");
    const mirror = await import("../src/adminWatchIndex.js?wave6-default");
    const completedAt = 1_800_000_000_000;
    const summary = mirror.summarizeAdminSavedGame("student_wave6", "play_wave6", {
      fen: "startpos", moveHistory: [{ san: "e4" }], status: "finished", finished: true,
      retentionLifecycleAt: completedAt, updatedAt: completedAt
    });
    assert.equal(summary.reviewExpiresAt, completedAt + 172800000, "AdminWatch mirror uses the restored 48-hour policy");
  } finally {
    if (savedEnv === undefined) delete process.env.RTDB_RETENTION_MS;
    else process.env.RTDB_RETENTION_MS = savedEnv;
  }
});

test("wave6: scheduled retention executes only on anchor-aligned 08:00 IST days", async () => {
  assert.equal(isAnchorEligibleScheduleTime("2026-12-06T02:30:00.000Z"), true);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-07T02:30:00.000Z"), false);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-08T02:30:00.000Z"), true);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-13T02:30:00.000Z"), false);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-14T02:30:00.000Z"), true);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-06T03:30:00.000Z"), false);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-04T02:30:00.000Z"), false);
  const offDay = memoryDatabase();
  assert.deepEqual(await runScheduledRetention({
    event: { scheduleTime: "2026-12-07T02:30:00.000Z" }, database: offDay.database, now: RETENTION_ANCHOR_MS + 86_400_000
  }), { skipped: "off-anchor-day" });
  const onDay = memoryDatabase();
  const ran = await runScheduledRetention({
    event: { scheduleTime: "2026-12-08T02:30:00.000Z" }, database: onDay.database, now: RETENTION_ANCHOR_MS + 2 * 86_400_000
  });
  assert.equal(ran.mode, "dry-run", "anchor-aligned day executes normally");
});

test("wave6: scheduler jitter within the scheduled minute remains anchor-eligible and keeps slot identity", async () => {
  assert.equal(normalizeScheduleTimeToMinute("2026-12-16T02:30:02.741Z"), Date.parse("2026-12-16T02:30:00.000Z"));
  assert.equal(normalizeScheduleTimeToMinute("2026-12-16T02:30:59.999Z"), Date.parse("2026-12-16T02:30:00.000Z"));
  assert.equal(normalizeScheduleTimeToMinute("not-a-time"), null);
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T02:30:00.000Z"), true, "exact eligible day");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T02:30:02.741Z"), true, "observed scheduler jitter stays eligible");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T02:30:59.999Z"), true, "sub-minute jitter stays eligible");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T08:00:03.500+05:30"), true, "IST representation with jitter stays eligible");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-18T02:30:41.250Z"), true, "next eligible day with jitter");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-17T02:30:00.000Z"), false, "exact off-anchor day rejected");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-17T02:30:02.741Z"), false, "jittered off-anchor day rejected");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T02:31:00.000Z"), false, "wrong minute rejected");
  assert.equal(isAnchorEligibleScheduleTime("2026-12-16T03:30:02.741Z"), false, "wrong hour with jitter rejected");
  assert.equal(scheduledSlot("2026-12-16T02:30:02.741Z"), scheduledSlot("2026-12-16T02:30:00.000Z"), "jitter does not change slot identity");

  const jittered = memoryDatabase();
  const jitteredNow = Date.parse("2026-12-16T02:30:05.000Z");
  const ranJittered = await runScheduledRetention({
    event: { scheduleTime: "2026-12-16T02:30:02.741Z" }, database: jittered.database, now: jitteredNow
  });
  assert.equal(ranJittered.mode, "dry-run", "jittered eligible invocation executes");
  assert.equal(jittered.values.get("retentionRuns/control").lastCompletedSlot,
    scheduledSlot("2026-12-16T02:30:00.000Z"), "jittered invocation completes the exact-time slot");

  const delayed = memoryDatabase();
  const delayedNow = Date.parse("2026-12-16T02:45:00.000Z");
  const ranDelayed = await runScheduledRetention({
    event: { scheduleTime: "2026-12-16T02:30:00.000Z" }, database: delayed.database, now: delayedNow
  });
  assert.equal(ranDelayed.mode, "dry-run", "delayed delivery of an eligible scheduleTime still executes once");
  assert.equal(delayed.values.get("retentionRuns/control").lastCompletedSlot,
    scheduledSlot("2026-12-16T02:30:00.000Z"), "delayed delivery completes the scheduled slot");
});

test("wave6: skipped scheduled runs emit structured logs with reason, scheduleTime, normalized time and slot", async () => {
  const captured = [];
  const originalInfo = console.info;
  console.info = (...args) => { captured.push(args); };
  try {
    const offDay = memoryDatabase();
    assert.deepEqual(await runScheduledRetention({
      event: { scheduleTime: "2026-12-17T02:30:02.741Z" }, database: offDay.database, now: Date.parse("2026-12-17T02:30:05.000Z")
    }), { skipped: "off-anchor-day" });

    const busyNow = Date.parse("2026-12-16T02:30:05.000Z");
    const busy = memoryDatabase({ "retentionRuns/control": { owner: "active", leaseUntil: busyNow + 60_000, lastCompletedSlot: -1 } });
    assert.deepEqual(await runScheduledRetention({
      event: { scheduleTime: "2026-12-16T02:30:02.741Z" }, database: busy.database, now: busyNow
    }), { skipped: "already-running" });

    const idle = memoryDatabase();
    const event = { scheduleTime: "2026-12-16T02:30:02.741Z" };
    await runScheduledRetention({ event, database: idle.database, now: busyNow });
    assert.deepEqual(await runScheduledRetention({ event, database: idle.database, now: busyNow }),
      { skipped: "already-completed-slot" }, "duplicate invocation remains blocked after completion");
  } finally {
    console.info = originalInfo;
  }
  const skips = captured.filter(([message]) => message === "[rtdb-retention] scheduled-run-skipped").map(([, payload]) => payload);
  assert.deepEqual(skips.map((entry) => entry.reason), ["off-anchor-day", "already-running", "already-completed-slot"]);
  assert.deepEqual(skips[0], {
    reason: "off-anchor-day",
    scheduleTime: "2026-12-17T02:30:02.741Z",
    normalizedScheduleTime: "2026-12-17T02:30:00.000Z",
    scheduledSlot: scheduledSlot("2026-12-17T02:30:00.000Z")
  });
  assert.equal(skips[1].scheduleTime, "2026-12-16T02:30:02.741Z");
  assert.equal(skips[1].normalizedScheduleTime, "2026-12-16T02:30:00.000Z");
  assert.equal(skips[1].scheduledSlot, scheduledSlot("2026-12-16T02:30:00.000Z"));
  assert.equal(skips[2].scheduledSlot, scheduledSlot("2026-12-16T02:30:00.000Z"));
});

test("wave6: stale one-hour expiry metadata cannot delete before the authoritative 48-hour expiry", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 2 * 60 * 60 * 1000;
  const record = stampSavedGameLifecycle({
    gameId: "play_wave6", startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", status: "finished", finished: true, completedAt,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moveHistory: [{ san: "e4" }], updatedAt: completedAt, retentionSchemaVersion: 1
  }, completedAt);
  const recomputed = expiryQueueEntryFor("savedPlayGames", "play_wave6", "student_wave6", record, {});
  assert.equal(recomputed.value.expiresAt, completedAt + 172800000,
    "recomputed expiry follows the authoritative lifecycle stamp under the restored policy");
  const { database, values } = memoryDatabase({
    "liveBoards/student_wave6/savedPlayGames/play_wave6": record
  });
  const early = await permanentlyDeleteSavedGame({ database, uid: "student_wave6", gameId: "play_wave6", now, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6"), true, "two-hour-old record survives");
  const due = await permanentlyDeleteSavedGame({
    database, uid: "student_wave6", gameId: "play_wave6", now: completedAt + 172800000, deleteEnabled: true
  });
  assert.equal(due.deleted, true, JSON.stringify(due));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6"), false, "record deleted at authoritative 48-hour expiry");
});

test("wave6: finished game with migration stamp but no lifecycle stamp uses completedAt for 48-hour retention", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 2 * 60 * 60 * 1000;
  const migrationAt = completedAt - 30 * 60 * 1000; // migration 30 min before completion
  const record = {
    gameId: "play_wave6_migration",
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    status: "finished",
    finished: true,
    completedAt,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moveHistory: [{ san: "e4" }],
    updatedAt: completedAt,
    retentionSchemaVersion: 1,
    retentionMigrationVersion: 1,
    retentionMigrationAt: migrationAt,
    // retentionLifecycleAt intentionally NOT set
    retentionBytes: 0
  };
  // Fix retentionBytes
  for (let i = 0; i < 4; i += 1) {
    const size = Buffer.byteLength(JSON.stringify(record), "utf8");
    if (record.retentionBytes === size) break;
    record.retentionBytes = size;
  }

  // Queue entry should use completedAt (authoritative completion timestamp), not migrationAt
  const entry = expiryQueueEntryFor("savedPlayGames", "play_wave6_migration", "student_wave6", record, {});
  assert.ok(entry, "finished game with completedAt must be queued");
  assert.equal(entry.value.expiresAt, completedAt + 172800000,
    "expiry follows completedAt (+48h), not migrationAt");
  assert.equal(entry.value.generation, `play_wave6_migration:migration:${migrationAt}`,
    "generation remains migration-based (existing queue key preserved)");

  // Deletion gate must also use completedAt for eligibility
  const snapshot = { ...record, gameId: "play_wave6_migration" };
  const { database, values } = memoryDatabase({
    "liveBoards/student_wave6/savedPlayGames/play_wave6_migration": record,
    "liveBoards/student_wave6/savedPlay": snapshot
  });
  const early = await permanentlyDeleteSavedGame({ database, uid: "student_wave6", gameId: "play_wave6_migration", now, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6_migration"), true, "record survives before 48h from completedAt");

  const due = await permanentlyDeleteSavedGame({
    database, uid: "student_wave6", gameId: "play_wave6_migration", now: completedAt + 172800000, deleteEnabled: true
  });
  assert.equal(due.deleted, true, JSON.stringify(due));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6_migration"), false, "record deleted at completedAt + 48h");

  // Verify it would NOT be deleted at migrationAt + 48h (which is earlier)
  const { database: db2, values: values2 } = memoryDatabase({
    "liveBoards/student_wave6/savedPlayGames/play_wave6_migration": record,
    "liveBoards/student_wave6/savedPlay": snapshot
  });
  const atMigrationExpiry = await permanentlyDeleteSavedGame({
    database: db2, uid: "student_wave6", gameId: "play_wave6_migration", now: migrationAt + 172800000, deleteEnabled: true
  });
  assert.equal(atMigrationExpiry.deleted, false, "record NOT deleted at migration-based expiry (earlier)");
  assert.equal(values2.has("liveBoards/student_wave6/savedPlayGames/play_wave6_migration"), true, "record protected until completedAt + 48h");
});

test("wave6: newer completedAt overrides older retentionLifecycleAt for 48-hour retention", async () => {
  const now = 2_000_000_000_000;
  const completedAt = now - 2 * 60 * 60 * 1000;
  const lifecycleAt = completedAt - 30 * 60 * 1000; // lifecycle 30 min before completion (older)
  const record = {
    gameId: "play_wave6_lifecycle_override",
    startingFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    status: "finished",
    finished: true,
    completedAt,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moveHistory: [{ san: "e4" }],
    updatedAt: completedAt,
    retentionSchemaVersion: 1,
    retentionLifecycleAt: lifecycleAt, // OLDER lifecycle stamp
    retentionBytes: 0
  };
  // Fix retentionBytes
  for (let i = 0; i < 4; i += 1) {
    const size = Buffer.byteLength(JSON.stringify(record), "utf8");
    if (record.retentionBytes === size) break;
    record.retentionBytes = size;
  }

  // Queue entry MUST use completedAt (newer authoritative completion timestamp), not older lifecycleAt
  const entry = expiryQueueEntryFor("savedPlayGames", "play_wave6_lifecycle_override", "student_wave6", record, {});
  assert.ok(entry, "finished game with both timestamps must be queued");
  assert.equal(entry.value.expiresAt, completedAt + 172800000,
    "expiry follows newer completedAt (+48h), not older lifecycleAt");
  assert.equal(entry.value.generation, `play_wave6_lifecycle_override:${lifecycleAt}`,
    "generation remains lifecycle-based (existing queue key preserved)");

  // Deletion gate must also use completedAt for eligibility (the newer timestamp)
  const snapshot = { ...record, gameId: "play_wave6_lifecycle_override" };
  const { database, values } = memoryDatabase({
    "liveBoards/student_wave6/savedPlayGames/play_wave6_lifecycle_override": record,
    "liveBoards/student_wave6/savedPlay": snapshot
  });
  const early = await permanentlyDeleteSavedGame({ database, uid: "student_wave6", gameId: "play_wave6_lifecycle_override", now, deleteEnabled: true });
  assert.equal(early.deleted, false, JSON.stringify(early));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6_lifecycle_override"), true, "record survives before 48h from completedAt");

  const due = await permanentlyDeleteSavedGame({
    database, uid: "student_wave6", gameId: "play_wave6_lifecycle_override", now: completedAt + 172800000, deleteEnabled: true
  });
  assert.equal(due.deleted, true, JSON.stringify(due));
  assert.equal(values.has("liveBoards/student_wave6/savedPlayGames/play_wave6_lifecycle_override"), false, "record deleted at completedAt + 48h");

  // Verify it would NOT be deleted at lifecycleAt + 48h (which is earlier)
  const { database: db2, values: values2 } = memoryDatabase({
    "liveBoards/student_wave6/savedPlayGames/play_wave6_lifecycle_override": record,
    "liveBoards/student_wave6/savedPlay": snapshot
  });
  const atLifecycleExpiry = await permanentlyDeleteSavedGame({
    database: db2, uid: "student_wave6", gameId: "play_wave6_lifecycle_override", now: lifecycleAt + 172800000, deleteEnabled: true
  });
  assert.equal(atLifecycleExpiry.deleted, false, "record NOT deleted at older lifecycle-based expiry (earlier)");
  assert.equal(values2.has("liveBoards/student_wave6/savedPlayGames/play_wave6_lifecycle_override"), true, "record protected until completedAt + 48h");
});



