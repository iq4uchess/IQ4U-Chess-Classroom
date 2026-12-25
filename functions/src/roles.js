import { HttpsError } from "firebase-functions/v2/https";
import { authAdmin, db, requireCaller, requireOperationId, requireRole, requireAnyRole, sha256, writeVerifiedReceipt } from "./shared.js";

const receiptPath = (callerUid, operationId) => `authorization/roleOperations/${callerUid}/${sha256(operationId)}`;

// Stable lesson-level authorization keys (never display labels).
export const APPROVED_LEVEL_IDS = ["beginner-1", "beginner-2", "intermediate-1", "intermediate-2", "advanced"];

async function finalizeRoleOperation(targetUid, pending, token = {}) {
  const auditPath = `authorization/roleAudit/${targetUid}/${pending.eventKey}`;
  await db().ref(auditPath).transaction((current) => current || pending.event, undefined, false);
  const event = (await db().ref(auditPath).get()).val();
  if (event?.requestHash !== pending.requestHash || event?.operationId !== pending.operationId) {
    throw new HttpsError("data-loss", "Role audit verification failed.");
  }
  const receipt = {
    callerUid: pending.callerUid,
    targetUid,
    operationId: pending.operationId,
    requestHash: pending.requestHash,
    role: pending.event.role,
    action: pending.event.action,
    completedAt: pending.event.createdAt
  };
  const verified = await writeVerifiedReceipt(receiptPath(pending.callerUid, pending.operationId), receipt);
  const accountRef = db().ref(`authorization/users/${targetUid}`);
  await accountRef.transaction((current) => {
    const account = current || {};
    const op = account.pendingRoleOperation;
    if (op?.operationId !== pending.operationId || op.requestHash !== pending.requestHash) return;
    const next = { ...account };
    delete next.pendingRoleOperation;
    return next;
  }, undefined, false);
  return verified;
}

export async function listAuthorizationAccounts(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const pageToken = typeof request.data?.pageToken === "string" ? request.data.pageToken : undefined;
  const result = await authAdmin().listUsers(500, pageToken);
  let authUsers = result.users || [];
  let nextPageToken = result.pageToken || null;

  // Auth.listUsers is authoritative. If it unexpectedly returns an empty first
  // page, recover known identities from existing app records and verify every
  // candidate against Firebase Auth before returning it to the role manager.
  if (authUsers.length === 0 && !pageToken) {
    const [authorizationSnap, profilesSnap] = await Promise.all([
      db().ref("authorization/users").get(),
      db().ref("profiles").get()
    ]);
    const authorizationRows = authorizationSnap.val() || {};
    const profileRows = profilesSnap.val() || {};
    const candidateUids = new Set([callerUid, ...Object.keys(authorizationRows), ...Object.keys(profileRows)]);
    const verifiedUsers = await Promise.all([...candidateUids].map((uid) =>
      authAdmin().getUser(uid).catch(() => null)
    ));
    authUsers = verifiedUsers.filter(Boolean);
    nextPageToken = null;
    console.warn("[authorization] Auth user listing returned an empty page; verified app-record fallback used", {
      candidateCount: candidateUids.size,
      verifiedCount: authUsers.length
    });
  }

  if (!authUsers.some((user) => user.uid === callerUid)) {
    const caller = await authAdmin().getUser(callerUid);
    authUsers = [...authUsers, caller];
    console.warn("[authorization] Auth user listing omitted the authenticated Platform Admin; added verified caller", {
      listedCount: authUsers.length - 1
    });
  }
  console.info("[authorization] Account list generated", {
    callerUid,
    listedCount: authUsers.length,
    pageTokenUsed: Boolean(pageToken)
  });

  const users = await Promise.all(authUsers.map(async (user) => {
    const authz = (await db().ref(`authorization/users/${user.uid}`).get()).val() || {};
    let email = user.email || "";
    if (!email) {
      email = (await db().ref(`profiles/${user.uid}/email`).get()).val() || "";
    }
      return {
        uid: user.uid,
        email,
        disabled: user.disabled,
        anonymous: user.providerData.length === 0,
        providers: user.providerData.map((provider) => provider.providerId),
        accountStatus: authz.accountStatus && authz.accountStatus !== "missing"
          ? authz.accountStatus
          : user.disabled ? "disabled" : "active",
        roles: authz.roles || {},
        lessonPermissions: authz.lessonPermissions || {},
        lessonPermissionRevision: Number(authz.lessonPermissionRevision || 0),
        pendingLifecycleOperation: authz.pendingLifecycleOperation ? {
        operationId: authz.pendingLifecycleOperation.operationId,
        action: authz.pendingLifecycleOperation.action,
        phase: authz.pendingLifecycleOperation.phase,
        authSyncState: authz.pendingLifecycleOperation.authSyncState
      } : null
    };
  }));
  return { users, nextPageToken };
}

export async function listOnlinePlayPeers(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const presence = (await db().ref("presence").get()).val() || {};
  const cutoff = Date.now() - 90_000;
  const online = Object.entries(presence)
    .filter(([uid, row]) => uid !== callerUid && presenceIsFresh(row, cutoff))
    .slice(0, 500);
  const users = await Promise.all(online.map(async ([uid, row]) => {
    const authz = (await db().ref(`authorization/users/${uid}`).get()).val() || {};
    const authRoles = authz.roles || {};
    const hasDefaultStudentRole = authRoles.teacher !== true && authRoles.platformAdmin !== true;
    if ((authz.accountStatus && authz.accountStatus !== "active" && authz.accountStatus !== "missing")
      || !(authRoles.student === true || hasDefaultStudentRole || authRoles.teacher === true || authRoles.platformAdmin === true)) return null;
    const profile = (await db().ref(`profiles/${uid}`).get()).val() || {};
    return { uid, email: String(profile.email || ""), displayName: typeof profile.displayName === "string" ? profile.displayName.slice(0, 80) : "", page: String(row.page || "") };
  }));
  return { users: users.filter(Boolean) };
}

export async function listOnlineTeachingPeers(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  const presence = (await db().ref("presence").get()).val() || {};
  const cutoff = Date.now() - 90_000;
  const online = Object.entries(presence)
    .filter(([, row]) => presenceIsFresh(row, cutoff))
    .slice(0, 500);
  const peers = await Promise.all(online.map(async ([uid, row]) => {
    const authz = (await db().ref(`authorization/users/${uid}`).get()).val() || {};
    const authRoles = authz.roles || {};
    const isPlatformAdmin = authRoles.platformAdmin === true;
    const isTeacher = authRoles.teacher === true && !isPlatformAdmin;
    const isStudent = !isPlatformAdmin && !isTeacher;
    if ((authz.accountStatus && authz.accountStatus !== "active" && authz.accountStatus !== "missing")
      || !(isStudent || authRoles.teacher === true || authRoles.platformAdmin === true)) return null;
    const profile = (await db().ref(`profiles/${uid}`).get()).val() || {};
    return {
      uid,
      email: String(profile.email || ""),
      displayName: typeof profile.displayName === "string" ? profile.displayName.slice(0, 80) : "",
      page: String(row.page || ""),
      isSelf: uid === callerUid,
      roles: { student: isStudent, teacher: isTeacher, platformAdmin: isPlatformAdmin }
    };
  }));
  const users = peers.filter(Boolean);
  return {
    students: users.filter((user) => user.roles.student && !user.roles.teacher && !user.roles.platformAdmin),
    teachers: users.filter((user) => user.roles.teacher || user.roles.platformAdmin)
  };
}

export function presenceIsFresh(row, cutoff) {
  if (!row || row.online !== true) return false;
  if (Number(row.connectionMode) === 1) {
    return Object.values(row.connections || {}).some((connection) => connection?.online === true
      && Number(connection.lastActive || 0) >= cutoff);
  }
  return Number(row.lastActive || 0) >= cutoff;
}

export async function listTeacherAssignments(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const pairs = (await db().ref("authorization/teacherStudentPairs").get()).val() || {};
  const assignments = [];
  for (const [teacherUid, students] of Object.entries(pairs)) {
    for (const [studentUid, pair] of Object.entries(students || {})) {
      if (pair?.assignment?.active === true) assignments.push({
        teacherUid,
        studentUid,
        generation: Number(pair.assignment.generation || 0),
        createdAt: pair.assignment.createdAt || null
      });
    }
  }
  return { assignments };
}

export async function setTrustedRole(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const role = request.data?.role;
  const action = request.data?.action;
  if (!targetUid || !["teacher", "platformAdmin"].includes(role) || !["grant", "revoke"].includes(action)) {
    throw new HttpsError("invalid-argument", "A target UID, teacher/platformAdmin role, and grant/revoke action are required.");
  }
  const requestHash = sha256({ callerUid, targetUid, role, action });
  const receiptRef = db().ref(receiptPath(callerUid, operationId));
  const existingReceipt = (await receiptRef.get()).val();
  if (existingReceipt) {
    if (existingReceipt.requestHash !== requestHash) throw new HttpsError("already-exists", "operationId was used with a different role request.");
    const pending = (await db().ref(`authorization/users/${targetUid}/pendingRoleOperation`).get()).val();
    if (pending?.operationId === operationId && pending.requestHash === requestHash) {
      return finalizeRoleOperation(targetUid, pending, request.auth.token);
    }
    return existingReceipt;
  }

  const targetAuth = await authAdmin().getUser(targetUid);
  if (targetAuth.disabled || !targetAuth.providerData.some((provider) => provider.providerId === "password")) {
    throw new HttpsError("failed-precondition", "Target must be an enabled password-provider account.");
  }
  const accountRef = db().ref(`authorization/users/${targetUid}`);
  const before = (await accountRef.get()).val() || {};
  if (before.accountStatus && before.accountStatus !== "active" && before.accountStatus !== "missing") {
    throw new HttpsError("failed-precondition", "Target account must be active.");
  }
  if (before.pendingRoleOperation) {
    const pending = before.pendingRoleOperation;
    if (pending.operationId === operationId && pending.requestHash === requestHash) return finalizeRoleOperation(targetUid, pending, request.auth.token);
    const priorReceipt = await finalizeRoleOperation(targetUid, pending, request.auth.token);
    if (!priorReceipt) throw new HttpsError("unavailable", "Prior role operation requires recovery.");
  }

  const tx = await accountRef.transaction((current) => {
    const account = current || {};
    if ((account.accountStatus && account.accountStatus !== "active" && account.accountStatus !== "missing") || account.pendingRoleOperation) return;
    const roles = { ...(account.roles || {}) };
    const rolesBefore = { ...roles };
    if (action === "grant") {
      return {
        ...account,
        accountStatus: "active",
        roles: { [role]: true },
        pendingRoleOperation: {
          operationId, callerUid, requestHash,
          eventKey: sha256({ callerUid, operationId, targetUid, role, action }),
          event: { callerUid, targetUid, operationId, requestHash, role, action, rolesBefore, rolesAfter: { [role]: true }, createdAt: Date.now() }
        }
      };
    }
    return {
      ...account,
      accountStatus: "active",
      roles: { student: true },
      lessonPermissions: undefined,
      pendingRoleOperation: {
        operationId, callerUid, requestHash,
        eventKey: sha256({ callerUid, operationId, targetUid, role, action }),
        event: { callerUid, targetUid, operationId, requestHash, role, action, rolesBefore, rolesAfter: { student: true }, createdAt: Date.now() }
      }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Account roles changed or another role operation is pending.");
  return finalizeRoleOperation(targetUid, tx.snapshot.val().pendingRoleOperation, request.auth.token);
}

async function finalizeLessonPermissionOperation(targetUid, pending) {
  const auditPath = `authorization/lessonPermissionAudit/${targetUid}/${pending.eventKey}`;
  await db().ref(auditPath).transaction((current) => current || pending.event, undefined, false);
  const event = (await db().ref(auditPath).get()).val();
  if (event?.requestHash !== pending.requestHash || event?.operationId !== pending.operationId) {
    throw new HttpsError("data-loss", "Lesson permission audit verification failed.");
  }
  const receipt = {
    callerUid: pending.callerUid,
    targetUid,
    operationId: pending.operationId,
    requestHash: pending.requestHash,
    permissions: pending.event.permissionsAfter || {},
    completedAt: pending.event.createdAt
  };
  await writeVerifiedReceipt(receiptPath(pending.callerUid, pending.operationId), receipt);
  const accountRef = db().ref(`authorization/users/${targetUid}`);
  const beforeFinalize = (await accountRef.get()).val() || {};
  await accountRef.transaction((current) => {
    const account = current || beforeFinalize || {};
    const op = account.pendingLessonPermissionOperation;
    if (!op) return;
    if (op.operationId !== pending.operationId || op.requestHash !== pending.requestHash) return;
    const next = { ...account };
    delete next.pendingLessonPermissionOperation;
    return next;
  }, undefined, false);
  return receipt;
}

export async function setTeacherLessonPermissions(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const expectedRevisionRaw = request.data?.expectedRevision;
  let expectedRevision = 0;
  if (expectedRevisionRaw !== undefined && expectedRevisionRaw !== null) {
    const parsed = Number(expectedRevisionRaw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new HttpsError("invalid-argument", "expectedRevision must be a non-negative integer.");
    }
    expectedRevision = parsed;
  }
  const permissions = request.data?.permissions;
  if (!targetUid) {
    throw new HttpsError("invalid-argument", "A target UID is required.");
  }
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) {
    throw new HttpsError("invalid-argument", "A permissions object is required.");
  }
  const granted = {};
  for (const [levelId, value] of Object.entries(permissions)) {
    if (!APPROVED_LEVEL_IDS.includes(levelId)) {
      throw new HttpsError("invalid-argument", `Unknown lesson level id: ${levelId}.`);
    }
    if (value !== true) {
      throw new HttpsError("invalid-argument", `Invalid permission value for level: ${levelId}.`);
    }
    granted[levelId] = true;
  }

  const targetAuth = await authAdmin().getUser(targetUid).catch(() => null);
  if (!targetAuth || targetAuth.disabled || !targetAuth.providerData.some((provider) => provider.providerId === "password")) {
    throw new HttpsError("failed-precondition", "Target must be an enabled password-provider account.");
  }

  const requestHash = sha256({ callerUid, targetUid, granted });
  const receiptRef = db().ref(receiptPath(callerUid, operationId));
  const existingReceipt = (await receiptRef.get()).val();
  if (existingReceipt) {
    if (existingReceipt.requestHash !== requestHash) {
      throw new HttpsError("already-exists", "operationId was used with a different permission request.");
    }
    const pending = (await db().ref(`authorization/users/${targetUid}/pendingLessonPermissionOperation`).get()).val();
    if (pending?.operationId === operationId && pending.requestHash === requestHash) {
      return finalizeLessonPermissionOperation(targetUid, pending);
    }
    return existingReceipt;
  }

  const accountRef = db().ref(`authorization/users/${targetUid}`);
  const before = (await accountRef.get()).val() || {};
  if (before.roles?.teacher !== true) {
    throw new HttpsError("failed-precondition", "Target account must hold the Teacher role.");
  }
  if (before.accountStatus && before.accountStatus !== "active" && before.accountStatus !== "missing") {
    throw new HttpsError("failed-precondition", "Target account must be active.");
  }
  if (Number(before.lessonPermissionRevision || 0) !== expectedRevision) {
    throw new HttpsError("aborted", "Permission set has changed; reload and retry.");
  }
  if (before.pendingLessonPermissionOperation) {
    const pending = before.pendingLessonPermissionOperation;
    if (pending.operationId === operationId && pending.requestHash === requestHash) {
      return finalizeLessonPermissionOperation(targetUid, pending);
    }
    const priorReceipt = await finalizeLessonPermissionOperation(targetUid, pending);
    if (!priorReceipt) throw new HttpsError("unavailable", "Prior lesson-permission operation requires recovery.");
    // Re-read account state after prior operation was finalized (pending op cleared)
    const refreshed = (await accountRef.get()).val() || {};
    Object.assign(before, refreshed);
  }

  const tx = await accountRef.transaction((current) => {
    const account = current || before || {};
    if (account.roles?.teacher !== true) return;
    if (account.accountStatus && account.accountStatus !== "active" && account.accountStatus !== "missing") return;
    if (account.pendingLessonPermissionOperation) return;
    const currentRev = Number(account.lessonPermissionRevision || 0);
    if (currentRev !== expectedRevision) return;
    const next = { ...account };
    if (Object.keys(granted).length) {
      next.lessonPermissions = { ...granted };
    } else {
      delete next.lessonPermissions;
    }
    next.lessonPermissionRevision = currentRev + 1;
    next.pendingLessonPermissionOperation = {
      operationId, callerUid, requestHash,
      eventKey: sha256({ callerUid, operationId, targetUid }),
      event: { callerUid, targetUid, operationId, requestHash, permissionsBefore: account.lessonPermissions || {}, permissionsAfter: granted, createdAt: Date.now() }
    };
    return next;
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Account changed or another permission operation is pending.");
  const newRevision = tx.snapshot.val().lessonPermissionRevision;
  await finalizeLessonPermissionOperation(targetUid, tx.snapshot.val().pendingLessonPermissionOperation);
  return { lessonPermissionRevision: newRevision };
}

export async function setStudentLessonPermissions(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "platformAdmin", request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const expectedRevisionRaw = request.data?.expectedRevision;
  let expectedRevision = 0;
  if (expectedRevisionRaw !== undefined && expectedRevisionRaw !== null) {
    const parsed = Number(expectedRevisionRaw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new HttpsError("invalid-argument", "expectedRevision must be a non-negative integer.");
    }
    expectedRevision = parsed;
  }
  const permissions = request.data?.permissions;
  if (!targetUid) {
    throw new HttpsError("invalid-argument", "A target UID is required.");
  }
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions)) {
    throw new HttpsError("invalid-argument", "A permissions object is required.");
  }
  const granted = {};
  for (const [levelId, value] of Object.entries(permissions)) {
    if (!APPROVED_LEVEL_IDS.includes(levelId)) {
      throw new HttpsError("invalid-argument", `Unknown lesson level id: ${levelId}.`);
    }
    if (value !== true) {
      throw new HttpsError("invalid-argument", `Invalid permission value for level: ${levelId}.`);
    }
    granted[levelId] = true;
  }

  const targetAuth = await authAdmin().getUser(targetUid).catch(() => null);
  if (!targetAuth || targetAuth.disabled || !targetAuth.providerData.some((provider) => provider.providerId === "password")) {
    throw new HttpsError("failed-precondition", "Target must be an enabled password-provider account.");
  }

  const requestHash = sha256({ callerUid, targetUid, granted });
  const receiptRef = db().ref(receiptPath(callerUid, operationId));
  const existingReceipt = (await receiptRef.get()).val();
  if (existingReceipt) {
    if (existingReceipt.requestHash !== requestHash) {
      throw new HttpsError("already-exists", "operationId was used with a different permission request.");
    }
    const pending = (await db().ref(`authorization/users/${targetUid}/pendingLessonPermissionOperation`).get()).val();
    if (pending?.operationId === operationId && pending.requestHash === requestHash) {
      return finalizeLessonPermissionOperation(targetUid, pending);
    }
    return existingReceipt;
  }

  const accountRef = db().ref(`authorization/users/${targetUid}`);
  const before = (await accountRef.get()).val() || {};
  if (before.roles?.teacher === true || before.roles?.platformAdmin === true) {
    throw new HttpsError("failed-precondition", "Target account must be a Student.");
  }
  if (before.accountStatus && before.accountStatus !== "active" && before.accountStatus !== "missing") {
    throw new HttpsError("failed-precondition", "Target account must be active.");
  }
  if (Number(before.lessonPermissionRevision || 0) !== expectedRevision) {
    throw new HttpsError("aborted", "Permission set has changed; reload and retry.");
  }
  if (before.pendingLessonPermissionOperation) {
    const pending = before.pendingLessonPermissionOperation;
    if (pending.operationId === operationId && pending.requestHash === requestHash) {
      return finalizeLessonPermissionOperation(targetUid, pending);
    }
    const priorReceipt = await finalizeLessonPermissionOperation(targetUid, pending);
    if (!priorReceipt) throw new HttpsError("unavailable", "Prior lesson-permission operation requires recovery.");
    const refreshed = (await accountRef.get()).val() || {};
    Object.assign(before, refreshed);
  }

  const tx = await accountRef.transaction((current) => {
    const account = current || before || {};
    if (account.roles?.teacher === true || account.roles?.platformAdmin === true) return;
    if (account.accountStatus && account.accountStatus !== "active" && account.accountStatus !== "missing") return;
    if (account.pendingLessonPermissionOperation) return;
    const currentRev = Number(account.lessonPermissionRevision || 0);
    if (currentRev !== expectedRevision) return;
    const next = { ...account };
    if (Object.keys(granted).length) {
      next.lessonPermissions = { ...granted };
    } else {
      delete next.lessonPermissions;
    }
    next.lessonPermissionRevision = currentRev + 1;
    next.pendingLessonPermissionOperation = {
      operationId, callerUid, requestHash,
      eventKey: sha256({ callerUid, operationId, targetUid }),
      event: { callerUid, targetUid, operationId, requestHash, permissionsBefore: account.lessonPermissions || {}, permissionsAfter: granted, createdAt: Date.now() }
    };
    return next;
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Account changed or another permission operation is pending.");
  const newRevision = tx.snapshot.val().lessonPermissionRevision;
  await finalizeLessonPermissionOperation(targetUid, tx.snapshot.val().pendingLessonPermissionOperation);
  return { lessonPermissionRevision: newRevision };
}
