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
  throw new Error(`Playwright emulator E2E requires Node.js 22; got ${process.versions.node}.`);
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing to run with GCLOUD_PROJECT=${process.env.GCLOUD_PROJECT}.`);
}

const ports = [4000, 4400, 4500, 5000, 5001, 5174, 8085, 9000, 9099, 9199, 9299, 19229];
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
  throw new Error(`Ports already in use (${occupied.join(", ")}). Stop conflicting listeners before running isolated Playwright emulator E2E.`);
}

const locatorPath = path.join(os.tmpdir(), `hub-${PROJECT}.json`);
if (existsSync(locatorPath)) {
  const locator = JSON.parse(readFileSync(locatorPath, "utf8"));
  if (Number.isInteger(locator.pid)) {
    const probe = spawnSync("powershell.exe", ["-NoProfile", "-Command",
      `$p=Get-CimInstance Win32_Process -Filter \"ProcessId = ${locator.pid}\"; if($p){$p.Name + '|' + $p.CommandLine}`],
    { encoding: "utf8", windowsHide: true });
    const identity = (probe.stdout || "").trim().toLowerCase();
    if (identity && !identity.includes("firebase-tools") && !identity.includes("firebase-database-emulator")) {
      unlinkSync(locatorPath);
    } else if (identity) {
      throw new Error(`Live Firebase emulator process detected (PID ${locator.pid}); refusing duplicate start.`);
    } else {
      unlinkSync(locatorPath);
    }
  } else {
    unlinkSync(locatorPath);
  }
}

const appData = process.env.APPDATA;
const cli = process.env.FIREBASE_CLI_PATH || (appData && path.join(appData, "npm", "node_modules", "firebase-tools", "lib", "bin", "firebase.js"));
if (!cli) throw new Error("Firebase CLI path not found. Set FIREBASE_CLI_PATH.");
const root = fileURLToPath(new URL("../../", import.meta.url));
const runner = fileURLToPath(new URL("./run-playwright-emulator-runner.mjs", import.meta.url));
const env = {
  ...process.env,
  GCLOUD_PROJECT: PROJECT,
  RTDB_EMULATOR_NAMESPACE: `${PROJECT}-default-rtdb`,
  RTDB_RETENTION_DELETE_ENABLED: "false",
  VITE_USE_FIREBASE_EMULATOR: "true",
  VITE_FUNCTIONS_REGION: "asia-southeast1"
};
const javaHomes = [process.env.JAVA_HOME, "C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.10002-hotspot"].filter(Boolean);
const javaHome = javaHomes.find((candidate) => existsSync(path.join(candidate, "bin", "java.exe")));
if (!javaHome) throw new Error("Java 21 runtime not found.");
env.JAVA_HOME = javaHome;
env.PATH = `${path.dirname(process.execPath)};${path.join(javaHome, "bin")};${env.PATH || ""}`;
delete env.GOOGLE_APPLICATION_CREDENTIALS;
delete env.GOOGLE_CLOUD_PROJECT;
delete env.FIREBASE_TOKEN;

const command = `"${process.execPath}" "${runner}"`;
console.log(`Starting isolated Playwright + Auth+RTDB+Functions emulator E2E on ${PROJECT}...`);
const result = withEmulatorSecretLocal(path.join(root, "functions"), () => spawnSync(process.execPath, [
    cli, "emulators:exec",
    "--config", path.join(root, "firebase.json"),
    "--only", "auth,database,functions",
    "--inspect-functions", "19229",
    "--project", PROJECT,
    "--log-verbosity=INFO",
    command
  ], { cwd: root, env, stdio: "inherit", windowsHide: true }));
cleanupEmulatorProcessTree(process.pid, PROJECT);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
