import { spawnSync } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withEmulatorSecretLocal } from "./emulatorSecretLocal.mjs";
import { cleanupEmulatorProcessTree } from "./cleanupEmulatorProcessTree.mjs";

const PROJECT = "demo-iq4u-admin";
if (Number(process.versions.node.split(".")[0]) !== 22) {
  throw new Error(`Retention emulator suite requires Node.js 22; got ${process.versions.node}. Select the configured runtime and retry.`);
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing to run with GCLOUD_PROJECT=${process.env.GCLOUD_PROJECT}.`);
}

const ports = [4000, 4400, 4500, 5000, 5001, 8085, 9000, 9099, 9199, 9299];
async function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}
const occupied = [];
for (const port of ports) if (!(await isPortFree(port))) occupied.push(port);
if (occupied.length) {
  throw new Error(`Emulator ports already have listeners (${occupied.join(", ")}). Stop the existing test/emulator session after identifying its PID; this runner will not start a duplicate or kill any process.`);
}

// Firebase CLI's locator can outlive its emulator process when Windows reuses
// the old PID for an unrelated service. Clear only a locator whose PID is not
// a Firebase process; active listeners above always cause a hard stop.
const locatorPath = path.join(os.tmpdir(), `hub-${PROJECT}.json`);
if (existsSync(locatorPath)) {
  const locator = JSON.parse(readFileSync(locatorPath, "utf8"));
  if (Number.isInteger(locator.pid)) {
    const probe = spawnSync("powershell.exe", ["-NoProfile", "-Command",
      `$p=Get-CimInstance Win32_Process -Filter \"ProcessId = ${locator.pid}\"; if($p){$p.Name + '|' + $p.CommandLine}`],
    { encoding: "utf8", windowsHide: true });
    const identity = (probe.stdout || "").trim().toLowerCase();
    if (identity && !identity.includes("firebase-tools") && !identity.includes("firebase-database-emulator")) {
      console.log(`Removing stale Firebase emulator locator for reused PID ${locator.pid} (${identity.split("|")[0]}); emulator ports are confirmed free.`);
      unlinkSync(locatorPath);
    } else if (identity) {
      throw new Error(`Firebase emulator locator points to a live Firebase process (PID ${locator.pid}); refusing a duplicate run.`);
    } else {
      unlinkSync(locatorPath);
    }
  } else {
    unlinkSync(locatorPath);
  }
}

const appData = process.env.APPDATA;
const cli = process.env.FIREBASE_CLI_PATH || (appData && path.join(appData, "npm", "node_modules", "firebase-tools", "lib", "bin", "firebase.js"));
if (!cli) throw new Error("Firebase CLI module path not found. Set FIREBASE_CLI_PATH to firebase-tools/lib/bin/firebase.js.");
const root = fileURLToPath(new URL("../../", import.meta.url));
const suite = fileURLToPath(new URL("./run-retention-emulator-tests.mjs", import.meta.url));
const env = { ...process.env, GCLOUD_PROJECT: PROJECT, RTDB_EMULATOR_NAMESPACE: `${PROJECT}-default-rtdb`,
  RTDB_RETENTION_DELETE_ENABLED: "false" };
const javaHomes = [process.env.JAVA_HOME, "C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.10002-hotspot"]
  .filter(Boolean);
const javaHome = javaHomes.find((candidate) => existsSync(path.join(candidate, "bin", "java.exe")));
if (!javaHome) throw new Error("Java runtime not found. Set JAVA_HOME to the installed JDK before running Firebase emulators.");
env.JAVA_HOME = javaHome;
env.PATH = `${path.dirname(process.execPath)};${path.join(javaHome, "bin")};${env.PATH || ""}`;
delete env.GOOGLE_APPLICATION_CREDENTIALS;
delete env.GOOGLE_CLOUD_PROJECT;
delete env.FIREBASE_TOKEN;
const command = `"${process.execPath}" "${suite}"`;
console.log(`Starting isolated Auth+RTDB+Functions emulators with Node ${process.versions.node}, project ${PROJECT}, namespace ${PROJECT}-default-rtdb.`);
const result = withEmulatorSecretLocal(path.join(root, "functions"), () => spawnSync(process.execPath,
  [cli, "emulators:exec", "--config", path.join(root, "firebase.json"),
    "--only", "auth,database,functions", "--project", PROJECT, "--log-verbosity=INFO", command], {
    cwd: root, env, stdio: "inherit", windowsHide: true
  }));
cleanupEmulatorProcessTree(process.pid, PROJECT);
const waitStart = Date.now();
while (Date.now() - waitStart < 15_000) {
  let busy = false;
  for (const port of ports) {
    if (!(await isPortFree(port))) { busy = true; break; }
  }
  if (!busy) break;
  await new Promise((r) => setTimeout(r, 300));
}
if (result.error) throw result.error;
process.exit(result.status ?? 1);
