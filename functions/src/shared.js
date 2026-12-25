import { createHash } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { getDatabase } from "firebase-admin/database";
import { getAuth } from "firebase-admin/auth";

export const db = () => getDatabase();
export const authAdmin = () => getAuth();

// Retention policy restored 2026-12-13: records previously retained for
// 48 hours are again retained for 48 hours. RTDB_RETENTION_MS overrides the
// default when set to a positive integer. LEGACY_RETENTION_MS is the maximum
// duration ever written into existing expiryQueue entries and bounds
// transition discovery.
export const LEGACY_RETENTION_MS = 48 * 60 * 60 * 1000;
export const RETENTION_MS = (() => {
  const parsed = Number(process.env.RTDB_RETENTION_MS);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 48 * 60 * 60 * 1000;
})();

export function firebaseAdminInitializationOptions(env = process.env) {
  let config = {};
  try { config = JSON.parse(env.FIREBASE_CONFIG || "{}"); } catch { config = {}; }
  const projectId = env.GCLOUD_PROJECT || config.projectId;
  const namespace = env.RTDB_EMULATOR_NAMESPACE || (projectId ? `${projectId}-default-rtdb` : null);
  if (env.FIREBASE_DATABASE_EMULATOR_HOST && namespace) {
    return { ...config, databaseURL: `http://${env.FIREBASE_DATABASE_EMULATOR_HOST}?ns=${namespace}`, projectId: env.GCLOUD_PROJECT };
  }
  // Fallback: demo project running against local emulators (CLI may not pass
  // FIREBASE_DATABASE_EMULATOR_HOST to the Functions emulator child process).
  if (env.GCLOUD_PROJECT === "demo-iq4u-admin" && namespace) {
    return { ...config, databaseURL: `http://127.0.0.1:9000?ns=${namespace}`, projectId: env.GCLOUD_PROJECT };
  }
  return config;
}

export function databaseInstanceId() {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
    if (process.env.RTDB_EMULATOR_NAMESPACE) return process.env.RTDB_EMULATOR_NAMESPACE;
    const projectId = process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId;
    if (projectId) return `${projectId}-default-rtdb`;
  }
  const configuredUrl = JSON.parse(process.env.FIREBASE_CONFIG || "{}").databaseURL
    || "https://iq-4u-chess-classroom-default-rtdb.firebaseio.com";
  const hostname = new URL(configuredUrl).hostname;
  return hostname.split(".")[0];
}

export function databaseTriggerRegion(env = process.env) {
  // The RTDB Emulator in Firebase CLI currently dispatches v2 database events
  // only from us-central1. Production remains colocated with the Singapore RTDB.
  return env.FIREBASE_DATABASE_EMULATOR_HOST ? "us-central1" : "asia-southeast1";
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value) {
  return createHash("sha256").update(typeof value === "string" ? value : canonicalJson(value)).digest("hex");
}

export function requireOperationId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) {
    throw new HttpsError("invalid-argument", "A valid operationId is required.");
  }
  return value;
}

export function requireCaller(request) {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in is required.");
  return request.auth.uid;
}

export async function getActiveAccount(uid, token) {
  const snap = await db().ref(`authorization/users/${uid}`).get();
  const storedAccount = snap.val();
  const storedStatus = storedAccount?.accountStatus;
  if (storedStatus === "disabled" || (storedStatus && storedStatus !== "active" && storedStatus !== "missing")) {
    throw new HttpsError("permission-denied", "This account is not active.");
  }
  let account = storedAccount;
  if (!account || !storedStatus || storedStatus === "missing") {
    let authUser;
    try {
      authUser = await authAdmin().getUser(uid);
    } catch {
      throw new HttpsError("permission-denied", "This account is not active.");
    }
    if (authUser.disabled || authUser.providerData.length === 0) {
      throw new HttpsError("permission-denied", "This account is not active.");
    }
    const roles = storedAccount?.roles || {};
    account = {
      ...(storedAccount || {}),
      accountStatus: "active",
      roles: roles.teacher === true || roles.platformAdmin === true || roles.student === true
        ? roles
        : { student: true }
    };
  }
  const cutoff = Number(account.revokedAfterAuthTimeSeconds || 0);
  const authTime = Number(token?.auth_time || 0);
  if (cutoff && !(authTime > cutoff)) {
    throw new HttpsError("permission-denied", "This session was revoked.");
  }
  return account;
}

export async function requireRole(uid, role, token) {
  const account = await getActiveAccount(uid, token);
  if (account.roles?.[role] !== true) {
    throw new HttpsError("permission-denied", `The ${role} role is required.`);
  }
  return account;
}

export async function requireAnyRole(uid, roles, token) {
  const account = await getActiveAccount(uid, token);
  const accountRoles = account.roles || {};
  const implicitStudent = accountRoles.teacher !== true && accountRoles.platformAdmin !== true;
  if (!roles.some((role) => accountRoles[role] === true || (role === "student" && implicitStudent))) {
    throw new HttpsError("permission-denied", "An active Student, Teacher, or Platform Admin role is required.");
  }
  return account;
}

export async function getReceipt(callerUid, operationId) {
  const snap = await db().ref(`authorization/accountLifecycleReceipts/${callerUid}/${sha256(operationId)}`).get();
  return snap.val() || null;
}

export async function writeVerifiedReceipt(path, receipt) {
  await db().ref(path).transaction((current) => current || receipt, undefined, false);
  const snap = await db().ref(path).get();
  const actual = snap.val();
  if (!actual || actual.requestHash !== receipt.requestHash || actual.operationId !== receipt.operationId) {
    throw new HttpsError("data-loss", "Operation receipt verification failed.");
  }
  return actual;
}
