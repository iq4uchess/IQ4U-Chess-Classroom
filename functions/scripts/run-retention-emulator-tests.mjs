import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const DEMO_PROJECT = "demo-iq4u-admin";
if (Number(process.versions.node.split(".")[0]) < 22) {
  throw new Error(`Retention emulator suites require Node.js 22; got ${process.versions.node}.`);
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== DEMO_PROJECT) {
  throw new Error(`Refusing retention Emulator tests with GCLOUD_PROJECT=${process.env.GCLOUD_PROJECT}.`);
}

const namespace = `${DEMO_PROJECT}-default-rtdb`;
const emulators = String(process.env.RETENTION_EMULATORS || "auth,database,functions").split(",").map((value) => value.trim());
const env = {
  ...process.env,
  RUN_FIREBASE_EMULATOR_TESTS: "true",
  GCLOUD_PROJECT: DEMO_PROJECT,
  RTDB_EMULATOR_NAMESPACE: namespace,
  RTDB_RETENTION_DELETE_ENABLED: "false",
  RUN_FUNCTION_TRIGGER_TESTS: emulators.includes("functions") ? "true" : "false",
  // Legacy destructive paths are enabled only in this explicitly named demo emulator project.
  RTDB_INITIAL_LEGACY_DELETE_ENABLED: "true",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000",
  FIREBASE_CONFIG: JSON.stringify({ projectId: DEMO_PROJECT, databaseURL: `https://${namespace}.firebaseio.com` })
};
delete env.GOOGLE_APPLICATION_CREDENTIALS;
delete env.GOOGLE_CLOUD_PROJECT;
delete env.FIREBASE_TOKEN;

const allFiles = [
  "test/rtdbRetention.emulator.test.js",
  "test/rtdbRetentionWave4.emulator.test.js",
  "test/rtdbManagement.emulator.test.js",
  "test/rtdbManagement.rules.emulator.test.js",
  "test/rtdbManualCleanup.emulator.test.js",
  "test/rtdbManualCleanupFinal.emulator.test.js",
  "test/localGameSessions.emulator.test.js",
  "test/authorization.emulator.test.js",
  "test/retentionRedesign.emulator.test.js"
];
const phase6ExtraFiles = [
  "test/authorizationConsistency.emulator.test.js",
  "test/boardControlsLock.emulator.test.js",
  "test/lessonPermissions.emulator.test.js",
  "test/rooms.playInvite.emulator.test.js",
  "test/takeoverLifecycleFaults.emulator.test.js",
  "test/teacherViews.emulator.test.js",
  "test/teachingSessions.emulator.test.js"
];
const requested = String(process.env.RETENTION_TEST_FILES || "").split(",").map((value) => value.trim()).filter(Boolean);
const byName = new Map([...allFiles, ...phase6ExtraFiles].map((file) => [file.slice(file.lastIndexOf("/") + 1), file]));
const invalid = requested.filter((file) => !byName.has(file));
if (invalid.length) throw new Error(`Unknown retention test file(s): ${invalid.join(", ")}`);
const files = requested.length ? requested.map((file) => byName.get(file)) : allFiles;
const testNamePattern = String(process.env.RETENTION_TEST_NAME_PATTERN || "").trim();
const summaries = [];
console.log(`Node ${process.versions.node}; project ${DEMO_PROJECT}; RTDB namespace ${namespace}; Auth+RTDB+Functions emulator; production retention deletion disabled.`);
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const suiteEnv = { ...env };
  const isHeavyCapSuite = file.endsWith("rtdbManualCleanupFinal.emulator.test.js");
  const nodeArgs = ["--test", ...(testNamePattern ? ["--test-name-pattern", testNamePattern] : []),
    "--test-concurrency=1", "--test-force-exit", `--test-timeout=${isHeavyCapSuite ? 240000 : 45000}`, file];
  const result = spawnSync(process.execPath, nodeArgs, {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
    env: suiteEnv,
    maxBuffer: 8 * 1024 * 1024,
    timeout: isHeavyCapSuite ? 300_000 : 90_000
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  const pick = (label) => Number(output.match(new RegExp(`# ${label} (\\d+)`))?.[1] || 0);
  summaries.push({ file, status: result.status ?? 1, tests: pick("tests"), pass: pick("pass"), fail: pick("fail"), skipped: pick("skipped") });
}
console.log("\n=== Consolidated retention emulator summary ===");
for (const item of summaries) console.log(`${item.status === 0 ? "PASS" : "FAIL"} ${item.file}: ${item.pass}/${item.tests} passed, ${item.fail} failed, ${item.skipped} skipped`);
const totals = summaries.reduce((sum, item) => ({ tests: sum.tests + item.tests, pass: sum.pass + item.pass,
  fail: sum.fail + item.fail, skipped: sum.skipped + item.skipped }), { tests: 0, pass: 0, fail: 0, skipped: 0 });
console.log(`TOTAL: ${totals.pass}/${totals.tests} passed, ${totals.fail} failed, ${totals.skipped} skipped across ${summaries.length} isolated suites.`);
process.exit(summaries.some((item) => item.status !== 0) ? 1 : 0);
