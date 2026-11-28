import { initializeApp, applicationDefault, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { createHash } from "node:crypto";

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i].startsWith("--")) args.set(process.argv[i].slice(2), process.argv[i + 1] || "true");
}
const projectId = args.get("project");
const uid = args.get("uid");
const operationId = args.get("operation-id");
const apply = process.argv.includes("--apply");
if (!projectId || !uid || !operationId || !/^[A-Za-z0-9_-]{16,128}$/.test(operationId)) {
  throw new Error("Usage: node scripts/bootstrap-initial-admin.mjs --project <project-id> --uid <verified-uid> --operation-id <stable-id> [--apply]");
}

if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
  || process.env.FIREBASE_DATABASE_EMULATOR_HOST !== "127.0.0.1:9000"
  || !projectId.startsWith("demo-")) {
  throw new Error("This bootstrap utility is emulator-only. Production/staging access requires separate explicit approval and a separately reviewed migration tool.");
}

const app = getApps()[0] || initializeApp({ credential: applicationDefault(), projectId });
const auth = getAuth(app);
const db = getDatabase(app);
const user = await auth.getUser(uid);
if (user.disabled || !user.providerData.some((provider) => provider.providerId === "password")) {
  throw new Error("Initial Platform Admin must be an enabled password-provider account.");
}
const hash = createHash("sha256").update(JSON.stringify({ projectId, uid, operationId })).digest("hex");
console.log(JSON.stringify({ projectId, uid, operationId, enabled: !user.disabled, passwordProvider: true, apply }, null, 2));
if (!apply) {
  console.log("Dry run only. No RTDB write performed. Add --apply only after verifying the project and UID.");
  process.exit(0);
}

const bootstrapRef = db.ref("authorization/bootstrap/initialPlatformAdmin");
const reservation = await bootstrapRef.transaction((current) => {
  if (current?.status === "complete") return current.operationId === operationId && current.requestHash === hash ? current : undefined;
  if (current && (current.operationId !== operationId || current.requestHash !== hash)) return;
  return { operationId, requestHash: hash, uid, status: "pending", startedAt: current?.startedAt || Date.now() };
}, undefined, false);
if (!reservation.committed) throw new Error("A different initial-admin bootstrap is already recorded.");

const accountRef = db.ref(`authorization/users/${uid}`);
const accountTx = await accountRef.transaction((current) => {
  const account = current || {};
  if (account.accountStatus === "disabled") return;
  return {
    ...account,
    accountStatus: account.accountStatus || "active",
    accountType: account.accountType || "student",
    accountLifecycleVersion: Number(account.accountLifecycleVersion || 0),
    roles: { ...(account.roles || {}), student: true, teacher: true, platformAdmin: true },
    initialAdminBootstrap: { operationId, requestHash: hash, completedAt: Date.now() }
  };
}, undefined, false);
if (!accountTx.committed || accountTx.snapshot.val()?.accountStatus !== "active") {
  throw new Error("Initial account record is disabled or could not be safely initialized.");
}

const auditKey = createHash("sha256").update(`initial-admin:${operationId}`).digest("hex");
const audit = {
  operationId, requestHash: hash, actor: "out-of-band-bootstrap", targetUid: uid,
  rolesGranted: ["platformAdmin", "teacher"], createdAt: Date.now()
};
const auditRef = db.ref(`authorization/roleAudit/${uid}/${auditKey}`);
await auditRef.transaction((current) => current || audit, undefined, false);
const storedAudit = (await auditRef.get()).val();
if (storedAudit?.requestHash !== hash) throw new Error("Initial role audit verification failed.");

const receiptRef = db.ref(`authorization/bootstrapReceipts/${operationId}`);
await receiptRef.transaction((current) => current || { operationId, requestHash: hash, uid, result: "bootstrapped", completedAt: Date.now() }, undefined, false);
const receipt = (await receiptRef.get()).val();
if (receipt?.requestHash !== hash) throw new Error("Bootstrap receipt verification failed.");
await bootstrapRef.update({ status: "complete", completedAt: receipt.completedAt });
console.log("Initial dual-role bootstrap completed and verified.");
