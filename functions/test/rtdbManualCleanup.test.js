import test from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_CLEANUP_HOUR_OPTIONS,
  MANUAL_CLEANUP_DEFAULT_HOURS,
  MANUAL_CLEANUP_CATEGORIES,
  validateManualCleanupHours,
  computeManualCutoff,
  getTrustedServerTime,
  isManualCleanupDeleteEnabled,
  MANUAL_CLEANUP_DELETE_ENABLED_ENV,
} from "../src/rtdbManualCleanup.js";

test("manual cleanup hour options are exactly the six approved values", () => {
  assert.deepEqual([...MANUAL_CLEANUP_HOUR_OPTIONS], [1, 5, 12, 24, 48, 72]);
  assert.equal(MANUAL_CLEANUP_DEFAULT_HOURS, 48);
});

test("validateManualCleanupHours accepts all approved options and rejects others", () => {
  for (const h of MANUAL_CLEANUP_HOUR_OPTIONS) assert.equal(validateManualCleanupHours(h), h);
  for (const bad of [0, 2, 3, 6, 100, 1.5, "5", null, undefined]) {
    assert.throws(() => validateManualCleanupHours(bad));
  }
});

test("computeManualCutoff uses trusted server time and subtracts selected hours", () => {
  const now = 1_700_000_000_000;
  const { cutoff, now: returnedNow, selectedHours } = computeManualCutoff(now, 5);
  assert.equal(returnedNow, now);
  assert.equal(selectedHours, 5);
  assert.equal(cutoff, now - 5 * 60 * 60 * 1000);
});

test("computeManualCutoff rejects invalid hours", () => {
  assert.throws(() => computeManualCutoff(1_700_000_000_000, 3));
});

test("getTrustedServerTime returns a positive safe integer", () => {
  const t = getTrustedServerTime();
  assert.ok(Number.isSafeInteger(t) && t > 0);
});

test("manual cleanup category allowlist is explicit and contains no unknown root", () => {
  assert.ok(MANUAL_CLEANUP_CATEGORIES.includes("savedPlayGames"));
  assert.ok(MANUAL_CLEANUP_CATEGORIES.includes("tacticsReview"));
  assert.ok(!MANUAL_CLEANUP_CATEGORIES.includes("users"));
  assert.ok(!MANUAL_CLEANUP_CATEGORIES.includes("authorization"));
  assert.ok(!MANUAL_CLEANUP_CATEGORIES.includes("retentionFences"));
});


test("isManualCleanupDeleteEnabled honors override and emergency env kill switch", () => {
  const prev = process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV];
  try {
    delete process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV];
    assert.equal(isManualCleanupDeleteEnabled(), true);
    assert.equal(isManualCleanupDeleteEnabled(false), false);
    assert.equal(isManualCleanupDeleteEnabled(true), true);
    process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV] = "false";
    assert.equal(isManualCleanupDeleteEnabled(), false);
    assert.equal(isManualCleanupDeleteEnabled(true), true);
    process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV] = "0";
    assert.equal(isManualCleanupDeleteEnabled(), false);
    process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV] = "true";
    assert.equal(isManualCleanupDeleteEnabled(), true);
  } finally {
    if (prev === undefined) delete process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV];
    else process.env[MANUAL_CLEANUP_DELETE_ENABLED_ENV] = prev;
  }
});

test("manual cleanup category allowlist includes all 10 temporary categories and excludes protected roots", () => {
  const expected = [
    "playInvites", "challenges", "localGames", "savedPlayGames",
    "studentAnnotations", "roomAnnotations", "roomHistory", "roomLifecycle", "roomLinks", "tacticsReview",
  ];
  assert.deepEqual([...MANUAL_CLEANUP_CATEGORIES], expected);
  for (const forbidden of ["users", "authorization", "profiles", "serverSecrets", "retentionFences", "presence", "studentTeachingControl", "liveBoards"]) {
    assert.ok(!MANUAL_CLEANUP_CATEGORIES.includes(forbidden), `Forbidden root must not be allowlisted: ${forbidden}`);
  }
});

test("computeManualCutoff works accurately for all six approved thresholds", () => {
  const now = 1_800_000_000_000;
  for (const h of [1, 5, 12, 24, 48, 72]) {
    const res = computeManualCutoff(now, h);
    assert.equal(res.cutoff, now - h * 3600 * 1000);
    assert.equal(res.selectedHours, h);
  }
});
