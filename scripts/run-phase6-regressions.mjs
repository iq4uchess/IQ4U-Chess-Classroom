import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT = "demo-iq4u-admin";
const root = fileURLToPath(new URL("../", import.meta.url));
if (Number(process.versions.node.split(".")[0]) !== 22) {
  throw new Error(`Phase 6 regression runner requires Node.js 22; got ${process.versions.node}. Run: npm run test:regressions:phase6`);
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing Phase 6 emulator regression run with GCLOUD_PROJECT=${process.env.GCLOUD_PROJECT}.`);
}

const temporaryRoot = path.resolve(process.env.IQ4U_TEMP_ROOT || "F:/IQ4U-Temporary");
const runId = `phase6-${new Date().toISOString().replaceAll(":", "-")}-${process.pid}`;
const logDir = path.join(temporaryRoot, "runs", runId);
if (!logDir.startsWith(`${temporaryRoot}${path.sep}`)) throw new Error("Refusing a Phase 6 run path outside IQ4U_TEMP_ROOT.");
mkdirSync(logDir, { recursive: true });
const runtimeTemp = path.join(logDir, "runtime-temp");
mkdirSync(runtimeTemp, { recursive: true });
writeFileSync(path.join(logDir, "run.json"), `${JSON.stringify({
  runId,
  purpose: "Isolated Phase 6 regression suites and production build",
  ownerTask: process.env.IQ4U_TASK_ID || "unattributed",
  sourceRoot: root,
  sourceCommit: process.env.IQ4U_SOURCE_COMMIT || "unrecorded",
  startedAt: new Date().toISOString(),
  temporaryRoot,
  cleanupEligibility: "Task-owned run artifacts; eligible for later cleanup after the result is recorded and no process is using them. No automatic deletion."
}, null, 2)}\n`, "utf8");
const safeEnv = {
  ...process.env,
  TEMP: runtimeTemp,
  TMP: runtimeTemp,
  GCLOUD_PROJECT: PROJECT,
  RTDB_EMULATOR_NAMESPACE: `${PROJECT}-default-rtdb`
};
safeEnv.IQ4U_TEMP_ROOT = temporaryRoot;
safeEnv.IQ4U_RUN_DIR = logDir;
safeEnv.E2E_ARTIFACT_DIR = path.join(logDir, "playwright-artifacts");
safeEnv.RTDB_RETENTION_DELETE_ENABLED = "false";
safeEnv.RETENTION_EMULATORS = "auth,database,functions";
delete safeEnv.E2E_GREP;
delete safeEnv.E2E_TEST_FILES;
delete safeEnv.RETENTION_TEST_NAME_PATTERN;
delete safeEnv.GOOGLE_APPLICATION_CREDENTIALS;
delete safeEnv.GOOGLE_CLOUD_PROJECT;
delete safeEnv.FIREBASE_TOKEN;

const outcomes = new Map();
const totals = { pass: 0, fail: 0, skipped: 0 };
function run(name, command, args, { cwd = root, env = safeEnv, timeout = 900_000 } = {}) {
  console.log(`\n=== ${name} ===`);
  console.log(`COMMAND ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", windowsHide: true, timeout });
  const status = result.error || result.status !== 0 ? "FAIL" : "PASS";
  outcomes.set(name, status);
  totals[status.toLowerCase()] += 1;
  console.log(`${status} ${name}${result.error ? `: ${result.error.message}` : result.signal ? `: signal ${result.signal}` : `: exit ${result.status}`}`);
  return status;
}

console.log(`Phase 6 regression runner Node ${process.versions.node} (${process.execPath})`);
console.log(`Isolated project: ${PROJECT}; artifact directory: ${logDir}`);

const clientTests = [
  "tests/adminWatchIndex-parity.test.js",
  "tests/board-annotation-authz.regression.test.js",
  "tests/board-annotation-sync.test.js",
  "tests/board-controls-lock.regression.test.js",
  "tests/move-score-annotation.test.js",
  "tests/opportunity-rule-engine.test.js",
  "tests/opportunity-scoring.test.js",
  "tests/play-online-board-state.test.js",
  "tests/play-training-score-mirror.test.js",
  "tests/play-training-session.test.js",
  "tests/play-training-turn-sync.test.js",
  "tests/play-training-workflow.test.js",
  "tests/phase6-regression-contract.test.js",
  "tests/retention-lifecycle-client.test.js",
  "src/test/playTrainingLifecycle.test.js",
];
const functionUnitTests = [
  "functions/test/adminWatchIndex.test.js",
  "functions/test/boardControlsLock.focused.test.js",
  "functions/test/gameplayBackfill.test.js",
  "functions/test/retentionLifecycle.test.js",
  "functions/test/retentionSchemas.test.js",
  "functions/test/rtdbManagementAudit.test.js",
  "functions/test/rtdbManualCleanup.test.js",
  "functions/test/rtdbRetention.test.js",
  "functions/test/teacherViews.emulator.test.js",
];
const fastTests = run("client and Functions unit regressions", process.execPath,
  ["--test", "--test-concurrency=1", ...clientTests, ...functionUnitTests], { cwd: root, timeout: 300_000 });

const emulatorFiles = [
  "rtdbRetention.emulator.test.js",
  "rtdbRetentionWave4.emulator.test.js",
  "rtdbManagement.emulator.test.js",
  "rtdbManagement.rules.emulator.test.js",
  "rtdbManualCleanup.emulator.test.js",
  "rtdbManualCleanupFinal.emulator.test.js",
  "localGameSessions.emulator.test.js",
  "takeoverLifecycleFaults.emulator.test.js",
  "authorization.emulator.test.js",
  "retentionRedesign.emulator.test.js",
  "authorizationConsistency.emulator.test.js",
  "boardControlsLock.emulator.test.js",
  "lessonPermissions.emulator.test.js",
  "rooms.playInvite.emulator.test.js",
  "teacherViews.emulator.test.js",
  "teachingSessions.emulator.test.js",
].join(",");
// Firebase CLI defaults its Functions trigger queue to 50. On this Windows
// test host, that allows many per-trigger Node workers to boot at once and
// exhausts their available memory. Serial emulator dispatch preserves every
// assertion and transaction path while keeping runtime workers healthy.
const emulatorEnv = { ...safeEnv, RETENTION_TEST_FILES: emulatorFiles, FUNCTIONS_EMULATOR_PARALLEL: "1" };
const emulator = run("isolated Auth + RTDB + Functions regression suites", process.execPath,
  ["functions/scripts/run-retention-emulator-suite.mjs"], { env: emulatorEnv, timeout: 1_200_000 });

const browserTraining = run("authenticated Student + Admin training/history browser E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "emulator-e2e.spec.js" }, timeout: 1_200_000
  });
const browserTakeoverFix = run("authenticated Take Over lifecycle browser E2E (FIX1-4)", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "play-lifecycle-takeover-fix.spec.js" }, timeout: 300_000
  });
const browserMobileTakeover = run("authenticated Android Chrome mobile Take Over browser E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "mobile-takeover-e2e.spec.js" }, timeout: 420_000
  });
const browserTakeover30Cycles = run("authenticated 30-cycle UI Take Over performance E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "takeover-30-cycles.spec.js" }, timeout: 420_000
  });
const browserAnnotations = run("authenticated Student + Admin annotation browser E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: {
      ...safeEnv,
      E2E_TEST_FILES: "draw-sync-e2e.spec.js",
      E2E_GREP: "^(?!.*Drawing clearing in both directions).*"
    }, timeout: 1_200_000
  });
const browserDrawingClear = run("authenticated bidirectional annotation clearing E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: {
      ...safeEnv,
      E2E_TEST_FILES: "draw-sync-e2e.spec.js",
      E2E_GREP: "Drawing clearing in both directions"
    }, timeout: 1_200_000
  });

const browserManualCleanup = run("authenticated Authorization Admin manual cleanup browser E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "manual-cleanup-e2e.spec.js", MANUAL_CLEANUP_DELETE_ENABLED: "true" }, timeout: 300_000
  });
const browserManualCleanupConcurrency = run("authenticated active classroom concurrency manual cleanup E2E", process.execPath,
  ["functions/scripts/run-playwright-emulator-e2e.mjs"], {
    env: { ...safeEnv, E2E_TEST_FILES: "manual-cleanup-concurrency-e2e.spec.js", MANUAL_CLEANUP_DELETE_ENABLED: "true" }, timeout: 300_000
  });
const integrity = run("source, callable, region, registry, and release-readiness gate", process.execPath,
  ["scripts/check-phase6-integrity.mjs"], { timeout: 60_000 });

const buildOut = path.join(logDir, "production-build");
const build = run("production build to isolated temporary output", process.execPath,
  ["node_modules/vite/bin/vite.js", "build", "--outDir", buildOut, "--emptyOutDir"], { timeout: 300_000 });
if (!buildOut.startsWith(`${logDir}${path.sep}`)) throw new Error("Refusing to clean a build path outside the Phase 6 temp directory.");
rmSync(buildOut, { recursive: true, force: true });

console.log("Admin Reset BUG-06: now permanently included in the Phase 6 browser regression suite.");

const requirements = [
  [1, "shared client/server schemas", ["client and Functions unit regressions"]],
  [2, "Admin Watch Index projection parity", ["client and Functions unit regressions"]],
  [3, "Teacher View field preservation", ["client and Functions unit regressions", "isolated Auth + RTDB + Functions regression suites"]],
  [4, "teaching-session ownership and recovery", ["isolated Auth + RTDB + Functions regression suites", "authenticated Take Over lifecycle browser E2E (FIX1-4)", "authenticated Android Chrome mobile Take Over browser E2E", "authenticated 30-cycle UI Take Over performance E2E"]],
  [5, "Board Lock default and automatic release", ["client and Functions unit regressions", "isolated Auth + RTDB + Functions regression suites", "authenticated Student + Admin training/history browser E2E"]],
  [6, "bidirectional annotation synchronization", ["client and Functions unit regressions", "isolated Auth + RTDB + Functions regression suites", "authenticated Student + Admin annotation browser E2E", "authenticated bidirectional annotation clearing E2E"]],
  [7, "candidate publication and removal", ["authenticated Student + Admin training/history browser E2E", "authenticated Take Over lifecycle browser E2E (FIX1-4)"]],
  [8, "Opportunity Detection ON/OFF isolation", ["authenticated Student + Admin training/history browser E2E"]],
  [9, "Student Decision and notation score alignment", ["client and Functions unit regressions", "authenticated Student + Admin training/history browser E2E"]],
  [10, "local and online scoring consistency", ["client and Functions unit regressions", "authenticated Student + Admin training/history browser E2E"]],
  [11, "history persistence through 100 plies", ["authenticated Student + Admin training/history browser E2E"]],
  [12, "retention lifecycle and deletion safeguards", ["client and Functions unit regressions", "isolated Auth + RTDB + Functions regression suites", "authenticated Authorization Admin manual cleanup browser E2E", "authenticated active classroom concurrency manual cleanup E2E"]],
  [13, "authorization and RTDB Security Rules", ["isolated Auth + RTDB + Functions regression suites", "authenticated Student + Admin training/history browser E2E", "authenticated Student + Admin annotation browser E2E", "authenticated bidirectional annotation clearing E2E", "authenticated Take Over lifecycle browser E2E (FIX1-4)"]],
  [14, "release candidate and source integrity", ["source, callable, region, registry, and release-readiness gate"]],
  [15, "cross-feature dependency and change-impact checks", ["client and Functions unit regressions", "isolated Auth + RTDB + Functions regression suites", "authenticated Student + Admin training/history browser E2E", "authenticated Student + Admin annotation browser E2E", "authenticated bidirectional annotation clearing E2E", "authenticated Take Over lifecycle browser E2E (FIX1-4)", "authenticated Android Chrome mobile Take Over browser E2E", "authenticated 30-cycle UI Take Over performance E2E", "source, callable, region, registry, and release-readiness gate", "production build to isolated temporary output"]],
];

console.log("\n=== Phase 6 pillar results ===");
let pillarFailures = 0;
for (const [number, name, groups] of requirements) {
  const failed = groups.filter((group) => outcomes.get(group) !== "PASS");
  const status = failed.length ? "FAIL" : "PASS";
  if (status === "FAIL") pillarFailures += 1;
  console.log(`${status} P${String(number).padStart(2, "0")} ${name}${failed.length ? `; failed groups: ${failed.join(", ")}` : ""}`);
}
console.log(`\nRUNNER_GROUPS pass=${totals.pass} fail=${totals.fail} skipped=${totals.skipped}`);
console.log(`PILLARS pass=${requirements.length - pillarFailures} fail=${pillarFailures} skipped=0`);
console.log("SKIPPED Phase 1 pillar 12 deployed Cloud Logging audit: Phase 7 only; no deployment was requested or run.");
console.log("SKIPPED Phase 1 pillar 13 deployed Functions/Hosting hash comparison: Phase 7 only; no deployment was requested or run.");
console.log("Admin Reset BUG-06: now permanently included in the Phase 6 browser regression suite.");
console.log("Production deployment and production database writes: NOT RUN.");
const exitCode = totals.fail || pillarFailures ? 1 : 0;
const runMetadataPath = path.join(logDir, "run.json");
const runMetadata = JSON.parse(readFileSync(runMetadataPath, "utf8"));
runMetadata.finishedAt = new Date().toISOString();
runMetadata.exitCode = exitCode;
runMetadata.groups = Object.fromEntries(outcomes);
runMetadata.groupTotals = totals;
runMetadata.pillars = { pass: requirements.length - pillarFailures, fail: pillarFailures, total: requirements.length };
writeFileSync(runMetadataPath, `${JSON.stringify(runMetadata, null, 2)}\n`, "utf8");
process.exit(exitCode);

