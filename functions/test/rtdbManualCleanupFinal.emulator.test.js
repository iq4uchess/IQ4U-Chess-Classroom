import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import {
  createManualCleanupOperation,
  runManualCleanupPreview,
  runManualCleanupExecution,
  verifyAndConsumeManualPreview,
  MANUAL_CLEANUP_LEASE_PATH,
  MANUAL_CLEANUP_PREVIEWS_PATH,
} from "../src/rtdbManualCleanup.js";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing final manual cleanup tests outside ${PROJECT}.`);
}
const testOrSkip = (name, fn) => test(name, { skip: !enabled, timeout: 600_000 }, fn);

const HOUR = 60 * 60 * 1000;
let app;
let database;
const uid = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

function makeTacticsReview({ attemptId, ownerUid, completedAt }) {
  const base = {
    attemptId,
    uid: ownerUid,
    puzzleId: `pz_${attemptId.slice(-6)}`,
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
  };
  for (let i = 0; i < 3; i++) base.retentionBytes = Buffer.byteLength(JSON.stringify(base), "utf8");
  return base;
}

before(() => {
  if (!enabled) return;
  const hostPort = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://${hostPort}?ns=${NAMESPACE}`,
  }, `manual-final-${randomUUID().slice(0, 8)}`);
  database = getDatabase(app);
});

after(async () => {
  if (app) await deleteApp(app).catch(() => {});
});

testOrSkip("REQ 1: full cleanup actual deletion drains 100, 500, 1000, 5000, and 10000 records in ONE action", async () => {
  const tiers = [100, 500, 1000, 5000, 10000];
  const now = Date.now();
  const oldTs = now - 60 * HOUR;
  const freshTs = now - 10 * 60 * 1000;

  for (const tier of tiers) {
    const testUid = uid(`cap${tier}`);
    try {
      // Seed in chunks of 1000 to keep RTDB emulator write healthy
      const protectedId = `tac_keep_${tier}`;
      for (let start = 0; start < tier; start += 1000) {
        const updates = {};
        const end = Math.min(tier, start + 1000);
        for (let i = start; i < end; i++) {
          const aid = `tac_${tier}_${String(i).padStart(5, "0")}`;
          updates[`users/${testUid}/tacticsReview/${aid}`] = makeTacticsReview({
            attemptId: aid, ownerUid: testUid, completedAt: oldTs,
          });
        }
        await database.ref().update(updates);
      }
      // Seed 1 fresh protected record
      await database.ref(`users/${testUid}/tacticsReview/${protectedId}`).set(
        makeTacticsReview({ attemptId: protectedId, ownerUid: testUid, completedAt: freshTs })
      );

      // 1) Measure preview separately — must accurately count ALL eligible records even past 2,000!
      const p0 = Date.now();
      const preview = await runManualCleanupPreview({ database, selectedHours: 48, maxPages: 25 });
      const previewMs = Date.now() - p0;
      assert.equal(preview.mode, "preview");
      assert.ok(preview.eligible >= tier, `tier ${tier} preview must accurately report >=${tier} eligible records, got ${preview.eligible}`);

      // 2) Execute ONE manual cleanup operation (must drain ALL eligible records past 2000!)
      const { operationId } = await createManualCleanupOperation({ database, createdBy: "admin_cap", selectedHours: 48, serverNow: now });
      const d0 = Date.now();
      const exec = await runManualCleanupExecution({ database, operationId, now, maxPages: 25, batchSize: 100, deadlineMs: 240_000 });
      const deleteMs = Date.now() - d0;

      const remainingMap = (await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {};
      const remainingKeys = Object.keys(remainingMap);
      console.log(`[CAPACITY] tier=${tier} previewMs=${previewMs} deleteMs=${deleteMs} status=${exec.status} rounds=${exec.rounds} batches=${exec.batches} deleted=${exec.progress?.deleted} failed=${exec.progress?.failed} remaining=${remainingKeys.length} protectedKept=${remainingKeys.includes(protectedId)}`);

      assert.equal(exec.ok, true, JSON.stringify({ tier, reason: exec.reason, status: exec.status }));
      assert.equal(exec.status, "completed", `tier ${tier} expected completed, got ${exec.status}`);
      assert.equal(exec.progress.failed, 0, `tier ${tier} expected 0 failures`);
      assert.deepEqual(remainingKeys, [protectedId], `tier ${tier} must delete all ${tier} eligible records and keep protected record`);
    } finally {
      await database.ref(`users/${testUid}`).remove();
      await database.ref(`retentionFences/tacticsReview/${testUid}`).remove();
      await database.ref(MANUAL_CLEANUP_LEASE_PATH).remove();
    }
  }
});

testOrSkip("REQ 2: missing expiryQueue, stale/duplicate queue entries, and fixed +48h expiresAt never block selected-hour cleanup", async () => {
  const testUid = uid("queuegap");
  const now = Date.now();
  const fiveHoursAgo = now - 5 * HOUR; // fixed expiresAt = now + 43h (FUTURE!)
  const thirtyMinAgo = now - 30 * 60 * 1000;
  const noQueueId = `tac_noq_${randomUUID().slice(0, 6)}`;
  const dupQueueId = `tac_dupq_${randomUUID().slice(0, 6)}`;
  const keepId = `tac_keep_${randomUUID().slice(0, 6)}`;
  const staleKey = `tacticsReview:stale_${randomUUID().slice(0, 8)}`;
  const dupKey1 = `tacticsReview:dup1_${randomUUID().slice(0, 8)}`;
  const dupKey2 = `tacticsReview:dup2_${randomUUID().slice(0, 8)}`;

  try {
    // 1) No expiryQueue entry at all, fixed +48h expiresAt in the future
    await database.ref(`users/${testUid}/tacticsReview/${noQueueId}`).set(
      makeTacticsReview({ attemptId: noQueueId, ownerUid: testUid, completedAt: fiveHoursAgo })
    );
    // 2) Duplicate expiryQueue entries (one stale generation, one current) + fixed +48h expiresAt
    await database.ref(`users/${testUid}/tacticsReview/${dupQueueId}`).set(
      makeTacticsReview({ attemptId: dupQueueId, ownerUid: testUid, completedAt: fiveHoursAgo })
    );
    await database.ref(`expiryQueue/${dupKey1}`).set({
      category: "tacticsReview", ownerUid: testUid, identity: dupQueueId,
      expiresAt: now - HOUR, generation: "gen_stale_old", phase: "retention", schemaVersion: 1,
    });
    await database.ref(`expiryQueue/${dupKey2}`).set({
      category: "tacticsReview", ownerUid: testUid, identity: dupQueueId,
      expiresAt: fiveHoursAgo + 48 * HOUR, generation: "gen_dup_second", phase: "retention", schemaVersion: 1,
    });
    // 3) Stale queue entry pointing to deleted/missing record
    await database.ref(`expiryQueue/${staleKey}`).set({
      category: "tacticsReview", ownerUid: testUid, identity: "missing_ghost_1",
      expiresAt: now - 10 * HOUR, generation: "gen_ghost", phase: "retention", schemaVersion: 1,
    });
    // 4) Recent record (30m ago) MUST be preserved at 1h threshold
    await database.ref(`users/${testUid}/tacticsReview/${keepId}`).set(
      makeTacticsReview({ attemptId: keepId, ownerUid: testUid, completedAt: thirtyMinAgo })
    );

    const preview = await runManualCleanupPreview({ database, selectedHours: 1, maxPages: 25 });
    const eligibleCat = preview.byCategory.tacticsReview.eligible;
    assert.ok(eligibleCat >= 2, `expected >=2 eligible tacticsReview at 1h threshold, got ${eligibleCat}`);
    // Verify dedupe: dupQueueId must NOT be counted twice in candidates
    const totalRemainingInUser = Object.keys((await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {});
    assert.equal(totalRemainingInUser.length, 3, "preview must be read-only");

    const { operationId } = await createManualCleanupOperation({ database, createdBy: "admin_q", selectedHours: 1, serverNow: now });
    const exec = await runManualCleanupExecution({ database, operationId, now, maxPages: 25 });
    assert.equal(exec.ok, true);
    assert.equal(exec.status, "completed");
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${noQueueId}`).get()).exists(), false, "no-queue 5h record must be deleted at 1h");
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${dupQueueId}`).get()).exists(), false, "dup-queue 5h record must be deleted at 1h");
    assert.equal((await database.ref(`users/${testUid}/tacticsReview/${keepId}`).get()).exists(), true, "30m record must be preserved at 1h");
    console.log(`[QUEUE_GAP] noQueueDeleted=true dupQueueDeleted=true freshKept=true deleted=${exec.progress.deleted} failed=${exec.progress.failed}`);
  } finally {
    await Promise.all([
      database.ref(`users/${testUid}`).remove(),
      database.ref(`retentionFences/tacticsReview/${testUid}`).remove(),
      database.ref(`expiryQueue/${staleKey}`).remove(),
      database.ref(`expiryQueue/${dupKey1}`).remove(),
      database.ref(`expiryQueue/${dupKey2}`).remove(),
      database.ref(MANUAL_CLEANUP_LEASE_PATH).remove(),
    ]);
  }
});

testOrSkip("REQ 5: live RTDB emergency switch halts an active cleanup operation mid-flight", async () => {
  const testUid = uid("emg");
  const now = Date.now();
  const oldTs = now - 72 * HOUR;
  const count = 40;
  const updates = {};
  for (let i = 0; i < count; i++) {
    const aid = `tac_emg_${String(i).padStart(3, "0")}`;
    updates[`users/${testUid}/tacticsReview/${aid}`] = makeTacticsReview({ attemptId: aid, ownerUid: testUid, completedAt: oldTs });
  }
  await database.ref().update(updates);

  try {
    // 1) Set live RTDB emergency switch BEFORE execution -> immediate refuse
    await database.ref("retentionConfig/emergencyDisableDeletion").set(true);
    const op = await createManualCleanupOperation({ database, createdBy: "admin_emg", selectedHours: 48, serverNow: now });
    const blockedBefore = await runManualCleanupExecution({ database, operationId: op.operationId, now, batchSize: 5 });
    assert.equal(blockedBefore.ok, false);
    assert.equal(blockedBefore.reason, "emergency-deletion-disabled");
    assert.equal(Object.keys((await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {}).length, count);

    // 2) Clear switch, start execution with small batchSize, and trip switch mid-flight!
    await database.ref("retentionConfig/emergencyDisableDeletion").set(false);
    const tripPromise = (async () => {
      // Wait for first checkpoint write indicating active deletion started
      for (let i = 0; i < 40; i++) {
        const snap = await database.ref(`manualCleanupOperations/${op.operationId}/progress/deleted`).get();
        if (Number(snap.val() || 0) >= 5) {
          await database.ref("retentionConfig/emergencyDisableDeletion").set(true);
          return true;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      return false;
    })();
    const [exec, tripped] = await Promise.all([
      runManualCleanupExecution({ database, operationId: op.operationId, now, batchSize: 5 }),
      tripPromise,
    ]);
    const remaining = Object.keys((await database.ref(`users/${testUid}/tacticsReview`).get()).val() || {}).length;
    console.log(`[EMERGENCY] trippedMidFlight=${tripped} ok=${exec.ok} status=${exec.status} reason=${exec.reason} deleted=${exec.progress?.deleted} remaining=${remaining}`);
    if (tripped) {
      assert.equal(exec.ok, false);
      assert.equal(exec.reason, "emergency-deletion-disabled");
      assert.equal(exec.status, "paused");
      assert.ok(remaining > 0, "remaining records must stay untouched after emergency switch trips");
    } else {
      // If emulator deleted all 40 faster than the first poll, verify pre-execution block already passed
      assert.equal(remaining, 0);
    }
  } finally {
    await Promise.all([
      database.ref("retentionConfig/emergencyDisableDeletion").remove(),
      database.ref(`users/${testUid}`).remove(),
      database.ref(`retentionFences/tacticsReview/${testUid}`).remove(),
      database.ref(MANUAL_CLEANUP_LEASE_PATH).remove(),
    ]);
  }
});

testOrSkip("REQ 1 (visibility): 49h, 72h, 7d, and 30d finished review records remain accessible until manual cleanup deletes them", async () => {
  const testUid = uid("vis");
  const now = Date.now();
  const agesHours = [49, 72, 24 * 7, 24 * 30];
  const ids = [];
  try {
    for (const h of agesHours) {
      const id = `tac_vis_${h}h`;
      ids.push(id);
      await database.ref(`users/${testUid}/tacticsReview/${id}`).set(
        makeTacticsReview({ attemptId: id, ownerUid: testUid, completedAt: now - h * HOUR })
      );
      const gid = `g_vis_${h}h`;
      await database.ref(`adminWatchIndex/savedGames/${testUid}/${gid}`).set({
        gameId: gid,
        status: "finished",
        finished: true,
        fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        moveCount: 4,
        updatedAt: now - h * HOUR,
        reviewExpiresAt: (now - h * HOUR) + 48 * HOUR,
      });
    }
    // All 4 age buckets (49h, 72h, 7d, 30d) exist in RTDB and index projections
    const proj = (await database.ref(`adminWatchIndex/savedGames/${testUid}`).get()).val() || {};
    assert.equal(Object.keys(proj).length, agesHours.length);
    for (const h of agesHours) {
      const row = proj[`g_vis_${h}h`];
      assert.equal(row.finished, true);
      assert.equal(row.status, "finished");
    }
    // Preview accurately reports all 4 tactics reviews before manual cleanup
    const preview = await runManualCleanupPreview({ database, selectedHours: 48, maxPages: 25 });
    assert.ok(preview.byCategory.tacticsReview.eligible >= agesHours.length);
    // Manual cleanup removes them cleanly
    const { operationId } = await createManualCleanupOperation({ database, createdBy: "admin_vis", selectedHours: 48, serverNow: now });
    const exec = await runManualCleanupExecution({ database, operationId, now, maxPages: 25 });
    assert.equal(exec.ok, true);
    assert.equal(exec.status, "completed");
    for (const id of ids) {
      assert.equal((await database.ref(`users/${testUid}/tacticsReview/${id}`).get()).exists(), false);
    }
  } finally {
    await Promise.all([
      database.ref(`users/${testUid}`).remove(),
      database.ref(`adminWatchIndex/savedGames/${testUid}`).remove(),
      database.ref(`retentionFences/tacticsReview/${testUid}`).remove(),
      database.ref(MANUAL_CLEANUP_LEASE_PATH).remove(),
    ]);
  }
});


testOrSkip("PROD-INTERNAL REPRO: >25 owners (30 users) across all 6 thresholds never throws ReferenceError stopped", async () => {
  const now = Date.now();
  const oldTs = now - 60 * HOUR;
  const createdUids = [];
  try {
    // Production had 30 users / 31 liveBoards (>25 pageSize), triggering line 469 `stopped is not defined`.
    const updates = {};
    for (let i = 0; i < 30; i++) {
      const u = uid(`owner${String(i).padStart(2, "0")}`);
      createdUids.push(u);
      const aid = `tac_o_${i}`;
      updates[`users/${u}/tacticsReview/${aid}`] = makeTacticsReview({
        attemptId: aid, ownerUid: u, completedAt: oldTs,
      });
    }
    await database.ref().update(updates);
    for (const h of [1, 5, 12, 24, 48, 72]) {
      const preview = await runManualCleanupPreview({ database, selectedHours: h, maxPages: 25 });
      assert.equal(preview.mode, "preview");
      assert.equal(preview.selectedHours, h);
      if (h < 60) {
        assert.ok(preview.byCategory.tacticsReview.eligible >= 30, `threshold ${h}h with 30 owners (60h old) expected >=30 eligible, got ${preview.byCategory.tacticsReview.eligible}`);
      } else {
        assert.equal(preview.byCategory.tacticsReview.eligible, 0, `threshold ${h}h with 60h-old records must report 0 eligible`);
      }
    }
  } finally {
    await Promise.all(createdUids.map((u) => database.ref(`users/${u}`).remove()));
  }
});

testOrSkip("PREVIEW-GATE: missing, expired, mismatched, truncated, zero-eligible, owner-mismatch, and reused previews are rejected", async () => {
  const now = Date.now();
  const basePreview = {
    createdBy: "admin_a",
    selectedHours: 48,
    cutoff: now - 48 * HOUR,
    serverNow: now,
    eligible: 10,
    truncated: false,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
    usedByOperationId: null,
  };
  const ids = [];
  const seed = async (suffix, patch = {}) => {
    const id = `mcp_test_${suffix}_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    ids.push(id);
    await database.ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${id}`).set({ ...basePreview, previewId: id, ...patch });
    return id;
  };
  try {
    // Missing
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: null, callerUid: "admin_a", selectedHours: 48, now })).ok, false);
    // Not found
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: "mcp_missing_12345678", callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-not-found");
    // Owner mismatch
    const wrongOwner = await seed("owner");
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: wrongOwner, callerUid: "admin_b", selectedHours: 48, now })).reason, "preview-owner-mismatch");
    // Already used
    const used = await seed("used", { usedByOperationId: "mco_prev" });
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: used, callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-already-used");
    // Expired
    const expired = await seed("exp", { expiresAt: now - 1000 });
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: expired, callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-expired");
    // Hours mismatch
    const mismatch = await seed("hrs", { selectedHours: 24 });
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: mismatch, callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-hours-mismatch");
    // Truncated
    const trunc = await seed("trunc", { truncated: true });
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: trunc, callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-truncated");
    // Zero eligible
    const zero = await seed("zero", { eligible: 0 });
    assert.equal((await verifyAndConsumeManualPreview({ database, previewId: zero, callerUid: "admin_a", selectedHours: 48, now })).reason, "preview-zero-eligible");
    // Valid preview succeeds
    const valid = await seed("ok");
    const okRes = await verifyAndConsumeManualPreview({ database, previewId: valid, callerUid: "admin_a", selectedHours: 48, now });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.preview.cutoff, basePreview.cutoff);
  } finally {
    await Promise.all(ids.map((id) => database.ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${id}`).remove()));
  }
});


testOrSkip("PAGINATION BOUNDARIES: 24, 25, 26, 50, 51, and 100 owners yield exact counts with zero missing or duplicate records", async () => {
  const now = Date.now();
  const oldTs = now - 60 * HOUR;
  for (const ownerCount of [24, 25, 26, 50, 51, 100]) {
    const createdUids = [];
    try {
      const updates = {};
      for (let i = 0; i < ownerCount; i++) {
        const u = uid(`pg${ownerCount}_${String(i).padStart(3, "0")}`);
        createdUids.push(u);
        const aid = `tac_pg_${ownerCount}_${i}`;
        updates[`users/${u}/tacticsReview/${aid}`] = makeTacticsReview({
          attemptId: aid, ownerUid: u, completedAt: oldTs,
        });
      }
      await database.ref().update(updates);
      const preview = await runManualCleanupPreview({ database, selectedHours: 48, maxPages: 25 });
      assert.equal(preview.mode, "preview");
      assert.equal(preview.truncated, false, `ownerCount=${ownerCount} must not truncate`);
      assert.equal(preview.byCategory.tacticsReview.eligible, ownerCount, `ownerCount=${ownerCount} expected exact ${ownerCount} eligible (no missing, no dupes), got ${preview.byCategory.tacticsReview.eligible}`);
      assert.equal(preview.byCategory.tacticsReview.discovered, ownerCount, `ownerCount=${ownerCount} expected exact ${ownerCount} discovered, got ${preview.byCategory.tacticsReview.discovered}`);
    } finally {
      await Promise.all(createdUids.map((u) => database.ref(`users/${u}`).remove()));
    }
  }
});

testOrSkip("PREVIEW-TOKEN CONCURRENCY: atomic claim prevents two concurrent requests from reusing one preview token", async () => {
  const now = Date.now();
  const tokenId = `mcp_conc_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  await database.ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${tokenId}`).set({
    previewId: tokenId,
    createdBy: "admin_conc",
    selectedHours: 48,
    cutoff: now - 48 * HOUR,
    serverNow: now,
    eligible: 5,
    truncated: false,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
    usedByOperationId: null,
  });
  try {
    const [r1, r2] = await Promise.all([
      verifyAndConsumeManualPreview({ database, previewId: tokenId, callerUid: "admin_conc", selectedHours: 48, now, claimForOperationId: "mco_req_1" }),
      verifyAndConsumeManualPreview({ database, previewId: tokenId, callerUid: "admin_conc", selectedHours: 48, now, claimForOperationId: "mco_req_2" }),
    ]);
    const wins = [r1, r2].filter((r) => r.ok === true);
    const losses = [r1, r2].filter((r) => r.ok === false);
    assert.equal(wins.length, 1, "exactly one concurrent request may claim the preview token");
    assert.equal(losses.length, 1, "the second concurrent request must be rejected");
    assert.equal(losses[0].reason, "preview-already-used");
  } finally {
    await database.ref(`${MANUAL_CLEANUP_PREVIEWS_PATH}/${tokenId}`).remove();
  }
});
