import { spawnSync } from "node:child_process";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

const PROJECT = "demo-iq4u-admin";
const NAMESPACE = process.env.RTDB_EMULATOR_NAMESPACE || `${PROJECT}-default-rtdb`;
if (Number(process.versions.node.split(".")[0]) !== 22) {
  throw new Error(`Playwright emulator runner requires Node.js 22; got ${process.versions.node}.`);
}
console.log(`Playwright emulator runner Node ${process.versions.node} (${process.execPath})`);
const root = fileURLToPath(new URL("../../", import.meta.url));
process.env.GCLOUD_PROJECT = PROJECT;
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";

const app = initializeApp({
  projectId: PROJECT,
  databaseURL: `http://127.0.0.1:9000?ns=${NAMESPACE}`
});
const adminAuth = getAuth(app);
const adminDb = getDatabase(app);

const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const teacherUid = `e2e_teacher_${suffix}`;
const studentUid = `e2e_student_${suffix}`;
const teacherEmail = `${teacherUid}@example.test`;
const studentEmail = `${studentUid}@example.test`;
const password = `E2ePass_${suffix}!`;

await adminAuth.createUser({ uid: teacherUid, email: teacherEmail, password });
await adminAuth.createUser({ uid: studentUid, email: studentEmail, password });

await adminDb.ref(`authorization/users/${teacherUid}`).set({
  accountStatus: "active",
  accountLifecycleVersion: 0,
  revokedAfterAuthTimeSeconds: 0,
  roles: { teacher: true },
  accountType: "registeredUser"
});
await adminDb.ref(`authorization/users/${studentUid}`).set({
  accountStatus: "active",
  accountLifecycleVersion: 0,
  revokedAfterAuthTimeSeconds: 0,
  roles: { student: true },
  accountType: "registeredUser"
});

const cliPath = path.join(root, "node_modules", "@playwright", "test", "cli.js");
const env = {
  ...process.env,
  GCLOUD_PROJECT: PROJECT,
  RTDB_EMULATOR_NAMESPACE: NAMESPACE,
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIREBASE_DATABASE_EMULATOR_HOST: "127.0.0.1:9000",
  E2E_TEACHER_UID: teacherUid,
  E2E_TEACHER_EMAIL: teacherEmail,
  E2E_TEACHER_PASSWORD: password,
  E2E_STUDENT_UID: studentUid,
  E2E_STUDENT_EMAIL: studentEmail,
  E2E_STUDENT_PASSWORD: password,
  VITE_USE_FIREBASE_EMULATOR: "true",
  VITE_FUNCTIONS_REGION: "asia-southeast1"
};

let status = 1;
try {
  const playwrightArgs = [cliPath, "test", "-c", "playwright.emulator.config.js"];
  if (process.env.E2E_GREP) playwrightArgs.push("--grep", process.env.E2E_GREP);
  const res = spawnSync(process.execPath, playwrightArgs, {
    cwd: root,
    env,
    stdio: "inherit",
    windowsHide: true
  });
  if (res.error) throw res.error;
  status = res.status ?? 1;
} finally {
  await Promise.all([
    adminAuth.deleteUser(teacherUid).catch(() => {}),
    adminAuth.deleteUser(studentUid).catch(() => {}),
    adminDb.ref(`authorization/users/${teacherUid}`).remove().catch(() => {}),
    adminDb.ref(`authorization/users/${studentUid}`).remove().catch(() => {})
  ]);
  adminDb.goOffline();
  await deleteApp(app).catch(() => {});
}

process.exit(status);
