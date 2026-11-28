import { HttpsError } from "firebase-functions/v2/https";
import { authAdmin, db, getActiveAccount, getReceipt, requireCaller, requireOperationId, requireRole, sha256, writeVerifiedReceipt } from "./shared.js";

const accountPath = (uid) => `authorization/users/${uid}`;
const receiptPath = (callerUid, operationId) => `authorization/accountLifecycleReceipts/${callerUid}/${sha256(operationId)}`;

function requestHash(callerUid, targetUid, action) {
  return sha256({ callerUid, targetUid, action });
}

function sameOperation(pending, { operationId, callerUid, requestHash: hash, action }) {
  return pending?.operationId === operationId
    && pending?.callerUid === callerUid
    && pending?.requestHash === hash
    && pending?.action === action;
}

async function beginLifecycle({ callerUid, targetUid, operationId, action, hash }) {
  const accountRef = db().ref(accountPath(targetUid));
  const tx = await accountRef.transaction((current) => {
    const account = current && typeof current === "object" ? current : {};
    const pending = account.pendingLifecycleOperation;
    if (pending) {
      if (!sameOperation(pending, { operationId, callerUid, requestHash: hash, action })) return;
      return account;
    }
    if (action === "disable" && account.accountStatus !== "active" && account.accountStatus !== "disabled") return;
    if (action === "reactivate" && account.accountStatus !== "disabled") return;

    const version = Number.isSafeInteger(account.accountLifecycleVersion)
      ? account.accountLifecycleVersion
      : 0;
    const nextVersion = action === "disable" ? version + 1 : version;
    return {
      ...account,
      ...(action === "disable" ? { accountStatus: "disabled", accountLifecycleVersion: nextVersion } : {}),
      pendingLifecycleOperation: {
        operationId,
        callerUid,
        targetUid,
        requestHash: hash,
        action,
        version: nextVersion,
        phase: action === "disable" ? "auth_pending" : "reactivation_pending",
        authSyncState: action === "disable" ? "not_started" : "settled",
        startedAt: Date.now()
      }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Another lifecycle operation is pending, or the account state is not eligible.");
  return tx.snapshot.val();
}

async function claimAuthSideEffect(targetUid, operationId, hash) {
  const ref = db().ref(accountPath(targetUid));
  const tx = await ref.transaction((current) => {
    const account = current || {};
    const pending = account.pendingLifecycleOperation;
    if (!sameOperation(pending, { operationId, callerUid: pending?.callerUid, requestHash: hash, action: "disable" })) return;
    if (pending.authSyncState === "in_flight") return;
    if (pending.authSyncState !== "not_started") return account;
    return { ...account, pendingLifecycleOperation: { ...pending, authSyncState: "in_flight", phase: "auth_in_flight" } };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "The account has another unresolved Auth operation.");
  return tx.snapshot.val()?.pendingLifecycleOperation;
}

async function settleAuthSideEffect(targetUid, pending, revokedAfterSeconds) {
  const ref = db().ref(accountPath(targetUid));
  const tx = await ref.transaction((current) => {
    const account = current || {};
    const currentPending = account.pendingLifecycleOperation;
    if (!sameOperation(currentPending, {
      operationId: pending.operationId,
      callerUid: pending.callerUid,
      requestHash: pending.requestHash,
      action: "disable"
    }) || currentPending.version !== pending.version || currentPending.authSyncState !== "in_flight") return;
    return {
      ...account,
      accountStatus: "disabled",
      revokedAfterAuthTimeSeconds: Math.max(Number(account.revokedAfterAuthTimeSeconds || 0), revokedAfterSeconds),
      pendingLifecycleOperation: { ...currentPending, phase: "state_committed", authSyncState: "settled" }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Lifecycle state changed while Auth synchronization was running.");
  return tx.snapshot.val();
}

async function finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version }) {
  const receipt = {
    callerUid, targetUid, operationId, action, requestHash: hash, version,
    result: action === "disable" ? "disabled" : "active",
    completedAt: Date.now()
  };
  const path = receiptPath(callerUid, operationId);
  const verified = await writeVerifiedReceipt(path, receipt);
  const ref = db().ref(accountPath(targetUid));
  const tx = await ref.transaction((current) => {
    const account = current || {};
    const pending = account.pendingLifecycleOperation;
    if (!sameOperation(pending, { operationId, callerUid, requestHash: hash, action }) || pending.version !== version || pending.phase !== "state_committed") return;
    const next = { ...account };
    delete next.pendingLifecycleOperation;
    return next;
  }, undefined, false);
  if (!tx.committed) {
    const current = tx.snapshot.val()?.pendingLifecycleOperation;
    if (!sameOperation(current, { operationId, callerUid, requestHash: hash, action })) {
      throw new HttpsError("aborted", "Receipt is durable; lifecycle cleanup requires recovery.");
    }
  }
  return verified;
}

async function recoverCommittedPending(targetUid, pending) {
  if (!pending) return null;
  if (pending.phase !== "state_committed" || pending.authSyncState !== "settled") {
    throw new HttpsError("failed-precondition", "A prior lifecycle operation is unresolved; recovery is required.");
  }
  return finishWithReceipt({
    callerUid: pending.callerUid,
    targetUid,
    operationId: pending.operationId,
    action: pending.action,
    hash: pending.requestHash,
    version: pending.version
  });
}

export async function disableAccount(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!targetUid) throw new HttpsError("invalid-argument", "targetUid is required.");
  const action = "disable";
  const hash = requestHash(callerUid, targetUid, action);
  const completed = await getReceipt(callerUid, operationId);
  if (completed) {
    if (completed.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different request.");
    const pending = (await db().ref(`${accountPath(targetUid)}/pendingLifecycleOperation`).get()).val();
    if (sameOperation(pending, { operationId, callerUid, requestHash: hash, action })) {
      return finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version: pending.version });
    }
    return completed;
  }
  const priorPending = (await db().ref(`${accountPath(targetUid)}/pendingLifecycleOperation`).get()).val();
  if (priorPending && !sameOperation(priorPending, { operationId, callerUid, requestHash: hash, action })) {
    await recoverCommittedPending(targetUid, priorPending);
  }
  const state = await beginLifecycle({ callerUid, targetUid, operationId, action, hash });
  let pending = state.pendingLifecycleOperation;
  if (pending.authSyncState === "in_flight") {
    throw new HttpsError("unavailable", "Auth synchronization is unresolved; account remains disabled pending recovery.");
  }
  if (pending.authSyncState === "not_started") {
    pending = await claimAuthSideEffect(targetUid, operationId, hash);
    if (pending.authSyncState === "in_flight") {
      const target = await authAdmin().getUser(targetUid);
      await authAdmin().updateUser(targetUid, { disabled: true });
      await authAdmin().revokeRefreshTokens(targetUid);
      const after = await authAdmin().getUser(targetUid);
      if (!after.disabled) throw new HttpsError("unavailable", "Auth disablement could not be verified.");
      const revokedAt = Date.parse(after.tokensValidAfterTime || "") / 1000;
      if (!Number.isFinite(revokedAt) || revokedAt <= 0) throw new HttpsError("unavailable", "Token revocation timestamp could not be verified.");
      await settleAuthSideEffect(targetUid, pending, Math.ceil(revokedAt));
      pending = { ...pending, phase: "state_committed", authSyncState: "settled" };
    }
  }
  if (pending.phase !== "state_committed") throw new HttpsError("unavailable", "Lifecycle recovery is required before this operation can finish.");
  return finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version: pending.version });
}

export async function completeAccountReactivation(request) {
  const callerUid = requireCaller(request);
  const targetUid = String(request.data?.targetUid || callerUid);
  const operationId = requireOperationId(request.data?.operationId);
  if (targetUid !== callerUid) throw new HttpsError("permission-denied", "Only the account owner can reactivate this account.");
  const action = "reactivate";
  const hash = requestHash(callerUid, targetUid, action);
  const completed = await getReceipt(callerUid, operationId);
  if (completed) {
    if (completed.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different request.");
    await getActiveAccount(callerUid, request.auth.token);
    const pending = (await db().ref(`${accountPath(targetUid)}/pendingLifecycleOperation`).get()).val();
    if (sameOperation(pending, { operationId, callerUid, requestHash: hash, action })) {
      return finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version: pending.version });
    }
    return completed;
  }

  const accountRef = db().ref(accountPath(callerUid));
  let firstRead = (await accountRef.get()).val() || {};
  let existingPending = firstRead.pendingLifecycleOperation;
  if (existingPending) {
    if (sameOperation(existingPending, { operationId, callerUid, requestHash: hash, action })
      && existingPending.phase === "state_committed") {
      await getActiveAccount(callerUid, request.auth.token);
      const enabledUser = await authAdmin().getUser(callerUid);
      if (enabledUser.disabled) throw new HttpsError("permission-denied", "The Auth account is disabled.");
      return finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version: existingPending.version });
    }
    if (existingPending.phase !== "state_committed" || existingPending.authSyncState !== "settled") {
      throw new HttpsError("failed-precondition", "Another lifecycle operation is pending or unresolved.");
    }
    await recoverCommittedPending(callerUid, existingPending);
    firstRead = (await accountRef.get()).val() || {};
    existingPending = firstRead.pendingLifecycleOperation;
  }

  const token = request.auth.token || {};
  if (token.firebase?.sign_in_provider !== "password") throw new HttpsError("permission-denied", "A fresh Email/Password sign-in is required.");
  const user = await authAdmin().getUser(callerUid);
  if (user.disabled || !user.providerData?.some((provider) => provider.providerId === "password")) {
    throw new HttpsError("permission-denied", "An enabled password-provider account is required.");
  }

  const initial = firstRead;
  if (initial?.accountStatus !== "disabled" || initial.pendingLifecycleOperation) {
    throw new HttpsError("failed-precondition", "Account is not ready for reactivation or has unresolved lifecycle work.");
  }
  const capturedVersion = Number(initial.accountLifecycleVersion || 0);
  const cutoff = Number(initial.revokedAfterAuthTimeSeconds || 0);
  if (!(Number(token.auth_time || 0) > cutoff)) throw new HttpsError("permission-denied", "A sign-in newer than the revocation cutoff is required.");

  const activate = await accountRef.transaction((current) => {
    const account = current || {};
    const op = account.pendingLifecycleOperation;
    if (op
      || Number(account.accountLifecycleVersion || 0) !== capturedVersion
      || account.accountStatus !== "disabled"
      || Number((request.auth.token || {}).auth_time || 0) <= Number(account.revokedAfterAuthTimeSeconds || 0)) return;
    const nextVersion = capturedVersion + 1;
    return {
      ...account,
      accountStatus: "active",
      accountLifecycleVersion: nextVersion,
      pendingLifecycleOperation: {
        operationId,
        callerUid,
        targetUid,
        requestHash: hash,
        action,
        version: nextVersion,
        phase: "state_committed",
        authSyncState: "settled",
        startedAt: Date.now()
      }
    };
  }, undefined, false);
  if (!activate.committed) throw new HttpsError("aborted", "Account lifecycle version changed before activation.");
  return finishWithReceipt({ callerUid, targetUid, operationId, action, hash, version: capturedVersion + 1 });
}

export async function recoverAccountLifecycle(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const pending = (await db().ref(`${accountPath(targetUid)}/pendingLifecycleOperation`).get()).val();
  if (!pending || pending.operationId !== operationId || pending.targetUid !== targetUid) {
    throw new HttpsError("not-found", "No matching pending lifecycle operation exists.");
  }
  if (pending.authSyncState === "in_flight" && request.data?.confirmedNoOutstandingAuthRequest !== true) {
    throw new HttpsError("failed-precondition", "An operator must first establish that the previous Auth request and worker have settled.");
  }

  if (pending.action === "disable" && pending.authSyncState !== "settled") {
    // This recovery endpoint is deliberately manual for an indeterminate RPC:
    // an RTDB lock expiry cannot prove an earlier Auth request has stopped.
    const target = await authAdmin().getUser(targetUid);
    if (!target.disabled) await authAdmin().updateUser(targetUid, { disabled: true });
    await authAdmin().revokeRefreshTokens(targetUid);
    const after = await authAdmin().getUser(targetUid);
    if (!after.disabled) throw new HttpsError("unavailable", "Auth disablement remains unverified.");
    const revokedAt = Date.parse(after.tokensValidAfterTime || "") / 1000;
    if (!Number.isFinite(revokedAt) || revokedAt <= 0) throw new HttpsError("unavailable", "Token revocation timestamp could not be verified.");
    await settleAuthSideEffect(targetUid, pending, Math.ceil(revokedAt));
  }

  const current = (await db().ref(accountPath(targetUid)).get()).val() || {};
  const latest = current.pendingLifecycleOperation;
  if (!sameOperation(latest, pending)) throw new HttpsError("aborted", "Lifecycle state changed during recovery.");
  if (latest.phase !== "state_committed") throw new HttpsError("failed-precondition", "The pending lifecycle operation is not ready to finalize.");

  const receipt = await finishWithReceipt({
    callerUid: pending.callerUid,
    targetUid,
    operationId,
    action: pending.action,
    hash: pending.requestHash,
    version: pending.version
  });
  await db().ref(`authorization/accountLifecycleAudit/${targetUid}/${sha256({ operationId, callerUid, type: "recovery" })}`).transaction((value) => value || {
    operationId,
    callerUid,
    requestHash: pending.requestHash,
    action: pending.action,
    lifecycleVersion: pending.version,
    event: "recovered",
    confirmedNoOutstandingAuthRequest: request.data?.confirmedNoOutstandingAuthRequest === true,
    createdAt: Date.now()
  }, undefined, false);
  return receipt;
}

export async function provisionPasswordAccount(user) {
  if (!user?.uid || !user.providerData?.some((provider) => provider.providerId === "password")) return { skipped: true };
  const ref = db().ref(accountPath(user.uid));
  const tx = await ref.transaction((current) => {
    if (current) return current;
    return {
      accountStatus: "active",
      accountType: "student",
      roles: { student: true },
      accountLifecycleVersion: 0,
      provisionedAt: Date.now(),
      provisionedBy: "auth-create-trigger"
    };
  }, undefined, false);
  return { created: tx.committed };
}
