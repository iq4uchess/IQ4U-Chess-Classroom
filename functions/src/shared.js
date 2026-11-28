import { createHash } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { getDatabase } from "firebase-admin/database";
import { getAuth } from "firebase-admin/auth";

export const db = () => getDatabase();
export const authAdmin = () => getAuth();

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
