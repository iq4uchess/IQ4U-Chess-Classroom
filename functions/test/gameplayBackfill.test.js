import test from "node:test";
import assert from "node:assert/strict";
import { applyGameplayBackfillPage, planGameplayBackfillPage } from "../src/gameplayBackfill.js";
import { RETENTION_MS } from "../src/shared.js";

test("bounded gameplay backfill indexes compact views without duplicating game records", () => {
  const saved = { gameId: "g1", status: "finished", finished: true, fen: "fen", moveHistory: [{ from: "e2", to: "e4" }],
    updatedAt: 1_700_000_000_000, retentionLifecycleAt: 1_700_000_000_000 };
  const users = { student1: { playTraining: { localGames: {
    active1: { uid: "student1", meta: { kind: "local", gameId: "active1", status: "active" }, activeSessions: { tab: {} } },
    ended1: { uid: "student1", meta: { kind: "local", gameId: "ended1", status: "ended",
      retentionGeneration: "lg_1700000000000_test", retentionCompletedAt: 1_700_000_000_000 }, gameState: { moveHistory: [] } }
  } } } };
  const liveBoards = { student1: { email: "student@example.test", savedPlayGames: { g1: saved } } };
  const result = planGameplayBackfillPage({ now: 1_700_000_000_100, migrationAt: 1_700_000_000_100, users, liveBoards });
  assert.equal(result.counts.scanned, 3);
  assert.equal(result.counts.activeProtected, 1);
  assert.equal(result.counts.queued, 2);
  assert.equal(result.counts.metadataUpdated, 2);
  assert.equal(result.updates["users/student1/playTraining/localGames/ended1/meta/retentionSchemaVersion"], 1);
  assert.equal(result.updates["liveBoards/student1/savedPlayGames/g1/retentionSchemaVersion"], 1);
  assert.ok(result.updates["adminWatchIndex/savedGames/student1/g1"] === undefined,
    "index contains compact game map at one path, not a second canonical record");
  assert.equal(result.updates["adminWatchIndex/savedGames/student1"].g1.moveCount, 1);
  assert.equal(Object.values(result.updates).some((value) => value?.moveHistory), false);
});

test("inactive legacy games receive a tagged rollout grace without changing historical timestamps", () => {
  const users = { student1: { playTraining: { localGames: { old: { uid: "student1", meta: {
    kind: "local", gameId: "old", status: "ended", lastActivityAt: 1_600_000_000_000
  }, gameState: { moveHistory: [] } } } } } };
  const liveBoards = { student1: { savedPlayGames: { oldSaved: { gameId: "oldSaved", status: "finished", finished: true,
    fen: "fen", completedAt: 1_600_000_000_000, moveHistory: [{ from: "e2", to: "e4" }] } } } };
  const result = planGameplayBackfillPage({ now: 2_000_000_000_000, migrationAt: 2_000_000_000_000, users, liveBoards });
  assert.equal(result.counts.unverifiedLifecycle, 0);
  assert.equal(result.counts.migrationStamped, 2);
  assert.equal(result.counts.queued, 2);
  assert.equal(result.updates["users/student1/playTraining/localGames/old/meta/retentionMigrationAt"], 2_000_000_000_000);
  assert.equal(result.updates["liveBoards/student1/savedPlayGames/oldSaved/retentionMigrationAt"], 2_000_000_000_000);
  assert.equal(result.updates["liveBoards/student1/savedPlayGames/oldSaved/retentionLifecycleAt"], undefined,
    "migration time is kept separate from historical completion time");
  assert.equal(Object.keys(result.updates).filter((path) => path.startsWith("expiryQueue/")).length, 2);
  const migrationQueue = Object.values(result.updates).filter((value) => value?.category === "localGames" || value?.category === "savedPlayGames");
  assert.equal(migrationQueue.every((entry) => entry.expiresAt === 2_000_000_000_000 + RETENTION_MS), true);

  const migratedUsers = structuredClone(users);
  const localMeta = migratedUsers.student1.playTraining.localGames.old.meta;
  localMeta.retentionMigrationAt = result.updates["users/student1/playTraining/localGames/old/meta/retentionMigrationAt"];
  localMeta.retentionMigrationVersion = 1;
  localMeta.retentionGeneration = result.updates["users/student1/playTraining/localGames/old/meta/retentionGeneration"];
  localMeta.retentionSchemaVersion = 1;
  localMeta.retentionBytes = result.updates["users/student1/playTraining/localGames/old/meta/retentionBytes"];
  const migratedBoards = structuredClone(liveBoards);
  const savedMeta = migratedBoards.student1.savedPlayGames.oldSaved;
  for (const field of ["retentionMigrationAt", "retentionMigrationVersion", "retentionSchemaVersion", "retentionBytes"]) {
    savedMeta[field] = result.updates[`liveBoards/student1/savedPlayGames/oldSaved/${field}`];
  }
  const repeated = planGameplayBackfillPage({ now: 2_000_000_000_001, migrationAt: 2_000_000_000_001,
    users: migratedUsers, liveBoards: migratedBoards });
  assert.equal(repeated.counts.migrationStamped, 0);
  assert.equal(Object.values(repeated.updates).filter((value) => value?.category === "localGames" || value?.category === "savedPlayGames")
    .every((entry) => entry.expiresAt === 2_000_000_000_000 + RETENTION_MS), true,
  "a repeated migration preserves its original grace start");
});

test("fresh presence and an active session marker protect legacy active games", () => {
  const record = (gameId) => ({ uid: "student1", meta: { kind: "local", gameId, status: "active" }, activeSessions: {} });
  const users = { student1: { playTraining: { localGames: {
    fresh: record("fresh"), session: { ...record("session"), activeSessions: { tab: { schemaVersion: 1 } } }
  } } } };
  const presence = { student1: { connections: { tab: { online: true, lastActive: 1_999_999_999_999 } } } };
  const result = planGameplayBackfillPage({ users, presence, migrationAt: 2_000_000_000_000, now: 2_000_000_000_000 });
  assert.equal(result.counts.activeProtected, 2);
  assert.equal(result.counts.migrationStamped, 0);
  assert.equal(Object.keys(result.updates).some((path) => path.startsWith("expiryQueue/")), false);
});

test("page bound rejects oversized requests", () => {
  assert.throws(() => planGameplayBackfillPage({ maxRecords: 1001 }), /between 1 and 1000/);
});

test("backfill apply is emulator-only and idempotent", async () => {
  const values = new Map();
  let writes = 0;
  const database = { ref: () => ({ update: async (updates) => {
    writes += 1;
    for (const [path, value] of Object.entries(updates)) values.set(path, structuredClone(value));
  } }) };
  const plan = { updates: { "expiryQueue/q1": { category: "savedPlayGames" } } };
  await assert.rejects(applyGameplayBackfillPage({ database, plan, env: {} }), /restricted to an RTDB emulator/);
  await assert.rejects(applyGameplayBackfillPage({ database, plan, env: { FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000" } }), /current snapshot/);
  const first = await applyGameplayBackfillPage({ database, plan, current: {}, env: { FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000" } });
  const second = await applyGameplayBackfillPage({ database, plan, current: { expiryQueue: { q1: plan.updates["expiryQueue/q1"] } },
    env: { FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000" } });
  assert.deepEqual(first, { applied: 1, skipped: 0 });
  assert.deepEqual(second, { applied: 0, skipped: 1 });
  assert.equal(writes, 1);
  assert.deepEqual(values.get("expiryQueue/q1"), plan.updates["expiryQueue/q1"]);
});
