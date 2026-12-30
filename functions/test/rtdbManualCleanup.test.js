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


test("timeout hierarchy: client (330s) > server (300s) > internal execution/preview budget (240s)", async () => {
  const { readFileSync } = await import("node:fs");
  const indexSrc = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const clientSrc = readFileSync(new URL("../../src/services/manualCleanupClient.js", import.meta.url), "utf8");
  const manualSrc = readFileSync(new URL("../src/rtdbManualCleanup.js", import.meta.url), "utf8");

  const serverTimeoutMatch = indexSrc.match(/const manualCleanupLongOptions\s*=\s*\{[\s\S]*?timeoutSeconds:\s*(\d+)/);
  assert.ok(serverTimeoutMatch, "manualCleanupLongOptions with timeoutSeconds must exist");
  const serverMs = Number(serverTimeoutMatch[1]) * 1000;
  assert.equal(serverMs, 300_000);

  for (const fn of ["manualCleanupPreviewCallable", "manualCleanupRunCallable", "manualCleanupResumeCallable"]) {
    assert.ok(
      indexSrc.includes(`export const ${fn} = onCall(manualCleanupLongOptions,`),
      `${fn} must use manualCleanupLongOptions`
    );
  }

  const clientTimeoutMatch = clientSrc.match(/MANUAL_CLEANUP_LONG_TIMEOUT_MS\s*=\s*([0-9_]+)/);
  assert.ok(clientTimeoutMatch, "MANUAL_CLEANUP_LONG_TIMEOUT_MS must exist");
  const clientMs = Number(clientTimeoutMatch[1].replaceAll("_", ""));
  assert.equal(clientMs, 330_000);

  const previewBudgetMatch = manualSrc.match(/MANUAL_PREVIEW_EXECUTION_BUDGET_MS\s*=\s*([0-9_]+)/);
  const execBudgetMatch = manualSrc.match(/MANUAL_CLEANUP_EXECUTION_BUDGET_MS\s*=\s*([0-9_]+)/);
  assert.ok(previewBudgetMatch && execBudgetMatch);
  const previewMs = Number(previewBudgetMatch[1].replaceAll("_", ""));
  const execMs = Number(execBudgetMatch[1].replaceAll("_", ""));
  assert.ok(clientMs > serverMs, `client timeout (${clientMs}) must exceed server timeout (${serverMs})`);
  assert.ok(serverMs > previewMs, `server timeout (${serverMs}) must exceed preview budget (${previewMs})`);
  assert.ok(serverMs > execMs, `server timeout (${serverMs}) must exceed execution budget (${execMs})`);
});
