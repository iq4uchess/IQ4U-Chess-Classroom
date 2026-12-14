import { spawnSync } from "node:child_process";

const DEMO_PROJECT = "demo-iq4u-admin";
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== DEMO_PROJECT) {
  throw new Error(`Refusing RTDB management Emulator tests with GCLOUD_PROJECT=${process.env.GCLOUD_PROJECT}.`);
}

const env = {
  ...process.env,
  RUN_FIREBASE_EMULATOR_TESTS: "true",
  GCLOUD_PROJECT: DEMO_PROJECT,
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000"
};
delete env.FIREBASE_CONFIG;
delete env.GOOGLE_APPLICATION_CREDENTIALS;

const result = spawnSync(process.execPath, [
  "--test",
  "--test-timeout=30000",
  "--test-concurrency=1",
  "test/rtdbManagement.emulator.test.js",
  "test/rtdbManagement.rules.emulator.test.js",
  "test/rooms.playInvite.emulator.test.js"
], {
  cwd: new URL("../", import.meta.url),
  stdio: "inherit",
  env
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
