import { HttpsError } from "firebase-functions/v2/https";
import { Chess } from "chess.js";
import { authAdmin, db, getActiveAccount, requireCaller, requireOperationId, requireRole, requireAnyRole, sha256, writeVerifiedReceipt } from "./shared.js";
import { sanitizeTeacherView } from "./teacherViews.js";

const pairPath = (teacherUid, studentUid) => `authorization/teacherStudentPairs/${teacherUid}/${studentUid}`;
const receiptPath = (callerUid, operationId) => `authorization/assignmentOperations/${callerUid}/${sha256(operationId)}`;
const eventPath = (teacherUid, studentUid, eventKey) => `authorization/assignmentAudit/${teacherUid}/${studentUid}/${eventKey}`;

function opHash({ callerUid, teacherUid, studentUid, action }) {
  return sha256({ callerUid, teacherUid, studentUid, action });
}

function matches(pending, request) {
  return pending?.operationId === request.operationId
    && pending?.callerUid === request.callerUid
    && pending?.requestHash === request.requestHash;
}

async function putImmutableVerified(path, value) {
  await db().ref(path).transaction((current) => current || value, undefined, false);
  const actual = (await db().ref(path).get()).val();
  if (!actual || actual.requestHash !== value.requestHash || actual.operationId !== value.operationId) {
    throw new HttpsError("data-loss", "Immutable assignment event verification failed.");
  }
}

async function drainPending(teacherUid, studentUid) {
  const ref = db().ref(pairPath(teacherUid, studentUid));
  const snapshot = await ref.get();
  const pair = snapshot.val() || {};
  const pending = pair.pendingAudit;
  if (!pending) return null;

  await putImmutableVerified(eventPath(teacherUid, studentUid, pending.eventKey), pending.event);
  const controlMatch = /^control-(undo|answer|board)-(enable|disable)$/.exec(pending.event?.action || "");
  if (controlMatch) {
    const lockPath = controlMatch[1] === "undo" ? "undoLocks" : controlMatch[1] === "answer" ? "answerLocks" : "boardControlsLocks";
    const lockRef = db().ref(`${lockPath}/${studentUid}`);
    const expectedEnabled = controlMatch[2] === "enable";
    if (lockPath === "boardControlsLocks" && expectedEnabled) {
      // For board controls lock enable, the setTeacherControl already wrote the full metadata object.
      // Just verify the lock exists and is enabled.
      const lockSnap = await lockRef.get();
      const lockVal = lockSnap.val();
      if (!lockVal || (typeof lockVal === "object" && lockVal.enabled !== true) || (lockVal !== true)) {
        throw new HttpsError("data-loss", "Board controls lock projection verification failed.");
      }
    } else {
      await lockRef.set(expectedEnabled);
      if ((await lockRef.get()).val() !== expectedEnabled) {
        throw new HttpsError("data-loss", "Teacher control projection verification failed.");
      }
    }
  }
  if (pending.event?.action === "student-board-update") {
    const board = pending.event.studentBoard || {};
    const boardRef = db().ref(`liveBoards/${studentUid}`);
    await boardRef.update({ ...board, updatedAt: pending.event.createdAt });
    if ((await boardRef.child("fen").get()).val() !== board.fen) {
      throw new HttpsError("data-loss", "Teacher board update projection verification failed.");
    }
  }
  const receipt = {
    callerUid: pending.callerUid,
    teacherUid,
    studentUid,
    operationId: pending.operationId,
    requestHash: pending.requestHash,
    action: pending.event.action,
    active: pending.event.active,
    generation: pending.event.generation,
    completedAt: pending.event.createdAt
  };
  const verified = await writeVerifiedReceipt(receiptPath(pending.callerUid, pending.operationId), receipt);

  const listingRef = db().ref(`authorization/teacherAssignmentLists/${teacherUid}/${studentUid}`);
  if (receipt.active) {
    const existingListing = (await listingRef.get()).val() || {};
    const listing = {
      studentUid,
      email: pending.event.studentEmail || existingListing.email || "",
      displayName: pending.event.studentDisplayName || existingListing.displayName || "",
      active: true,
      generation: receipt.generation,
      updatedAt: receipt.completedAt
    };
    await listingRef.set(listing);
    const listed = (await listingRef.get()).val();
    if (!listed?.active || listed.generation !== receipt.generation) {
      throw new HttpsError("data-loss", "Teacher assignment listing verification failed.");
    }
  } else {
    await listingRef.remove();
    if ((await listingRef.get()).exists()) throw new HttpsError("data-loss", "Revoked assignment listing removal failed.");
  }

  const reverseRef = db().ref(`authorization/studentTeacherIndex/${studentUid}/${teacherUid}`);
  if (receipt.active) {
    await reverseRef.set({ active: true, generation: receipt.generation });
    const reverse = (await reverseRef.get()).val();
    if (!reverse?.active || reverse.generation !== receipt.generation) {
      throw new HttpsError("data-loss", "Student assignment reverse-index verification failed.");
    }
  } else {
    await reverseRef.remove();
    if ((await reverseRef.get()).exists()) throw new HttpsError("data-loss", "Student assignment reverse-index removal failed.");
  }

  const clear = await ref.transaction((current) => {
    const value = current === null ? pair : (current || {});
    if (!matches(value.pendingAudit, pending)) return;
    const next = { ...value };
    delete next.pendingAudit;
    return next;
  }, undefined, false);
  if (!clear.committed) {
    const latest = clear.snapshot.val()?.pendingAudit;
    if (matches(latest, pending)) throw new HttpsError("unavailable", "Assignment audit cleanup is pending recovery.");
  }

  return verified;
}

async function applyTeacherAssignment(request, { allowSelfService = false } = {}) {
  const callerUid = requireCaller(request);
  const teacherUid = String(request.data?.teacherUid || "");
  const studentUid = String(request.data?.studentUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const action = request.data?.active === false ? "remove" : "assign";
  if (!teacherUid || !studentUid || teacherUid === studentUid) {
    throw new HttpsError("invalid-argument", "Distinct teacherUid and studentUid are required.");
  }
  const callerAccount = await getActiveAccount(callerUid, request.auth.token);
  const isPlatformAdmin = callerAccount.roles?.platformAdmin === true;
  const isSelfServiceTeacher = allowSelfService && callerAccount.roles?.teacher === true && teacherUid === callerUid;
  if (!isPlatformAdmin && !isSelfServiceTeacher) {
    throw new HttpsError("permission-denied", "Only a platform admin or the selected teacher may manage this pair.");
  }

  const hash = opHash({ callerUid, teacherUid, studentUid, action });
  const existingReceipt = (await db().ref(receiptPath(callerUid, operationId)).get()).val();
  if (existingReceipt) {
    if (existingReceipt.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different assignment request.");
    const pair = (await db().ref(pairPath(teacherUid, studentUid)).get()).val() || {};
    if (matches(pair.pendingAudit, { operationId, callerUid, requestHash: hash })) {
      return drainPending(teacherUid, studentUid);
    }
    return existingReceipt;
  }

  // Verify both identities and their trusted account states. Profile.role is never consulted.
  // getActiveAccount resolves implicit students (no explicit roles.student row) to
  // { student: true }, matching listOnlineTeachingPeers / shared.js:getActiveAccount.
  const teacherAccount = await getActiveAccount(teacherUid, request.auth.token);
  const studentAccount = await getActiveAccount(studentUid, request.auth.token);
  const callerHasWatchRole = teacherAccount.roles?.teacher === true
    || (allowSelfService && teacherUid === callerUid && teacherAccount.roles?.platformAdmin === true);
  if (!callerHasWatchRole || studentAccount.roles?.student !== true) {
    throw new HttpsError("failed-precondition", "The selected accounts do not have the required trusted roles.");
  }
  const studentAuth = await authAdmin().getUser(studentUid);
  const studentProfile = (await db().ref(`profiles/${studentUid}`).get()).val() || {};

  // An undrained audit event fences all different operation IDs for this pair.
  const before = (await db().ref(pairPath(teacherUid, studentUid)).get()).val() || {};
  if (before.pendingAudit) {
    const pendingRequest = { operationId, callerUid, requestHash: hash };
    if (matches(before.pendingAudit, pendingRequest)) return drainPending(teacherUid, studentUid);
    await drainPending(teacherUid, studentUid);
  }

  const now = Date.now();
  const eventKey = sha256({ callerUid, operationId, teacherUid, studentUid });
  const pairRef = db().ref(pairPath(teacherUid, studentUid));
  const tx = await pairRef.transaction((current) => {
    const pair = current === null ? before : (current && typeof current === "object" ? current : {});
    if (pair.pendingAudit) return;
    const prior = pair.assignment || {};
    const nextGeneration = Number(prior.generation || 0) + 1;
    const active = action === "assign";
    const event = {
      callerUid,
      teacherUid,
      studentUid,
      operationId,
      requestHash: hash,
      action,
      active,
      generation: nextGeneration,
      studentEmail: studentAuth.email || "",
      studentDisplayName: typeof studentProfile.displayName === "string" ? studentProfile.displayName.slice(0, 120) : "",
      createdAt: now
    };
    const assignment = {
      active,
      generation: nextGeneration,
      createdAt: prior.createdAt || (active ? now : null),
      createdBy: prior.createdBy || (active ? callerUid : null),
      updatedAt: now,
      updatedBy: callerUid
    };
    const next = {
      ...pair,
      assignment,
      watch: { enabled: false, leaseUntil: 0, watchGeneration: nextGeneration },
      studentLifecycleVersion: Number(studentAccount.accountLifecycleVersion || 0),
      teacherView: {
        activeGeneration: nextGeneration,
        generations: pair.teacherView?.generations || {}
      },
      pendingAudit: { operationId, callerUid, requestHash: hash, eventKey, event }
    };
    return next;
  }, undefined, false);
  if (!tx.committed) {
    const latest = tx.snapshot.val()?.pendingAudit;
    if (latest && matches(latest, { operationId, callerUid, requestHash: hash })) return drainPending(teacherUid, studentUid);
    throw new HttpsError("aborted", "Another assignment operation is pending for this pair; retry after recovery.");
  }
  return drainPending(teacherUid, studentUid);
}

async function releaseOwnedBoardControlsLock({ studentUid, adminUid, sessionId = null, sessionGeneration = null, watchGeneration = null, allowAdminOverride = false }) {
  if (!studentUid) return false;
  let released = false;
  await db().ref(`boardControlsLocks/${studentUid}`).transaction((current) => {
    released = false;
    if (current == null || current === false) { released = true; return null; }
    if (current === true) { released = true; return null; }
    if (typeof current !== "object" || current.enabled !== true) { released = true; return null; }
    if (!allowAdminOverride && current.adminUid && adminUid && current.adminUid !== adminUid) return;
    if (sessionId && current.sessionId && current.sessionId !== sessionId) return;
    if (sessionGeneration !== null && Number.isSafeInteger(Number(sessionGeneration))
      && current.sessionGeneration !== undefined && Number(current.sessionGeneration) !== Number(sessionGeneration)) return;
    if (watchGeneration !== null && Number.isSafeInteger(Number(watchGeneration))
      && current.watchGeneration !== undefined && Number(current.watchGeneration) !== Number(watchGeneration)) return;
    released = true;
    return null;
  }, undefined, false);
  return released;
}

export async function setTeacherAssignment(request) {
  const result = await applyTeacherAssignment(request);
  if (request.data?.active === false && request.data?.studentUid) {
    const teacherUid = String(request.data?.teacherUid || request.auth?.uid || "");
    await releaseOwnedBoardControlsLock({ studentUid: String(request.data.studentUid), adminUid: teacherUid }).catch(() => {});
  }
  return result;
}

export async function setTeacherWatch(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  const studentUid = String(request.data?.studentUid || "");
  const enabled = request.data?.enabled === true;
  const operationId = requireOperationId(request.data?.operationId);
  if (!studentUid || studentUid === callerUid) throw new HttpsError("invalid-argument", "A distinct studentUid is required.");
  const action = enabled ? "watch-enable" : "watch-disable";
  const hash = opHash({ callerUid, teacherUid: callerUid, studentUid, action });
  const existing = (await db().ref(receiptPath(callerUid, operationId)).get()).val();
  if (existing) {
    if (existing.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different watch request.");
    const pair = (await db().ref(pairPath(callerUid, studentUid)).get()).val() || {};
    if (matches(pair.pendingAudit, { operationId, callerUid, requestHash: hash })) {
      const result = await drainPending(callerUid, studentUid);
      if (!enabled) await applyTeacherAssignment({ auth: request.auth, data: { teacherUid: callerUid, studentUid, active: false, operationId: sha256({ operationId, action: "watch-auto-unassign" }).slice(0, 64) } }, { allowSelfService: true });
      return result;
    }
    if (!enabled && pair.assignment?.active === true) {
      await applyTeacherAssignment({
        auth: request.auth,
        data: { teacherUid: callerUid, studentUid, active: false, operationId: sha256({ operationId, action: "watch-auto-unassign" }).slice(0, 64) }
      }, { allowSelfService: true });
    }
    return existing;
  }
  const studentAccount = await getActiveAccount(studentUid, request.auth.token);
  if (studentAccount.roles?.student !== true) {
    throw new HttpsError("failed-precondition", "Student account must be active.");
  }
  const pairRef = db().ref(pairPath(callerUid, studentUid));
  let before = (await pairRef.get()).val() || {};
  if (enabled && before.assignment?.active !== true) {
    await applyTeacherAssignment({
      auth: request.auth,
      data: { teacherUid: callerUid, studentUid, active: true, operationId: sha256({ operationId, action: "watch-auto-assign" }).slice(0, 64) }
    }, { allowSelfService: true });
    before = (await pairRef.get()).val() || {};
  }
  if (before.pendingAudit) {
    if (matches(before.pendingAudit, { operationId, callerUid, requestHash: hash })) {
      const result = await drainPending(callerUid, studentUid);
      if (!enabled) await applyTeacherAssignment({ auth: request.auth, data: { teacherUid: callerUid, studentUid, active: false, operationId: sha256({ operationId, action: "watch-auto-unassign" }).slice(0, 64) } }, { allowSelfService: true });
      return result;
    }
    await drainPending(callerUid, studentUid);
    before = (await pairRef.get()).val() || {};
  }
  if (!enabled && before.assignment?.active !== true) return { enabled: false };
  const source = enabled ? (await db().ref(`liveBoards/${studentUid}`).get()).val() || {} : null;
  const data = source ? sanitizeTeacherView(source) : null;
  const now = Date.now();
  const eventKey = sha256({ callerUid, operationId, teacherUid: callerUid, studentUid, action });
  const tx = await pairRef.transaction((current) => {
    const pair = current && typeof current === "object" ? current : (before && typeof before === "object" ? before : {});
    const assignment = pair.assignment || {};
    if (pair.pendingAudit || assignment.active !== true) return;
    const generation = Number(assignment.generation || 0) + 1;
    const watch = {
      enabled,
      leaseUntil: enabled ? now + 24 * 60 * 60 * 1000 : 0,
      watchGeneration: Number(pair.watch?.watchGeneration || 0) + 1,
      publishRevision: 0,
      lastPublishedAt: enabled ? now : null
    };
    const generations = { ...(pair.teacherView?.generations || {}) };
    if (enabled) generations[generation] = { data };
    const event = {
      callerUid,
      teacherUid: callerUid,
      studentUid,
      operationId,
      requestHash: hash,
      action,
      active: true,
      watchEnabled: enabled,
      generation,
      createdAt: now
    };
    return {
      ...pair,
      assignment: { ...assignment, generation },
      studentLifecycleVersion: Number(studentAccount.accountLifecycleVersion || 0),
      watch,
      teacherView: { activeGeneration: generation, generations },
      pendingAudit: { operationId, callerUid, requestHash: hash, eventKey, event }
    };
  }, undefined, false);
  if (!tx.committed) {
    const pending = tx.snapshot.val()?.pendingAudit;
    if (matches(pending, { operationId, callerUid, requestHash: hash })) return drainPending(callerUid, studentUid);
    throw new HttpsError("permission-denied", "The student watch changed before the request completed; retry after pair recovery if an operation is pending.");
  }
  const result = await drainPending(callerUid, studentUid);
  if (enabled) {
    const latestPair = (await pairRef.get()).val() || {};
    const nextLease = Number(latestPair.watch?.leaseUntil || 0);
    const nextWatchGen = Number(latestPair.watch?.watchGeneration || 0);
    if (nextLease > Date.now()) {
      const lockRef = db().ref(`boardControlsLocks/${studentUid}`);
      const existingLock = (await lockRef.get()).val();
      await lockRef.transaction((current) => {
        const base = current === null ? existingLock : current;
        if (!base || typeof base !== "object" || base.enabled !== true) return base === undefined ? null : base;
        if (base.adminUid !== callerUid) return;
        return { ...base, leaseUntil: nextLease, watchGeneration: nextWatchGen, timestamp: Date.now() };
      }, undefined, false).catch(() => {});
    }
  } else {
    await releaseOwnedBoardControlsLock({ studentUid, adminUid: callerUid }).catch(() => {});
    await applyTeacherAssignment({
      auth: request.auth,
      data: { teacherUid: callerUid, studentUid, active: false, operationId: sha256({ operationId, action: "watch-auto-unassign" }).slice(0, 64) }
    }, { allowSelfService: true });
  }
  return result;
}

export async function setTeacherControl(request) {
  const callerUid = requireCaller(request);
  const callerAccount = await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  const isPlatformAdmin = callerAccount.roles?.platformAdmin === true;
  const studentUid = String(request.data?.studentUid || "");
  const control = String(request.data?.control || "");
  const enabled = request.data?.enabled === true;
  const operationId = requireOperationId(request.data?.operationId);
  if (!studentUid || !["undo", "answer", "board"].includes(control)) {
    throw new HttpsError("invalid-argument", "A target account and supported control are required.");
  }
  const target = (await db().ref(`authorization/users/${studentUid}`).get()).val() || {};
  if (target.accountStatus && target.accountStatus !== "active" && target.accountStatus !== "missing") {
    throw new HttpsError("failed-precondition", "Target account must be active.");
  }
  const action = `control-${control}-${enabled ? "enable" : "disable"}`;
  const hash = sha256({ callerUid, studentUid, control, enabled, action });
  const receiptRef = db().ref(`authorization/controlOperations/${callerUid}/${sha256(operationId)}`);
  const existing = (await receiptRef.get()).val();
  if (existing) {
    if (existing.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different control request.");
    return existing;
  }
  const lockPath = control === "undo" ? "undoLocks" : control === "answer" ? "answerLocks" : "boardControlsLocks";
  if (control === "board" && enabled) {
    const pair = (await db().ref(`authorization/teacherStudentPairs/${callerUid}/${studentUid}`).get()).val() || {};
    if (pair.assignment?.active !== true || pair.watch?.enabled !== true || Number(pair.watch?.leaseUntil || 0) <= Date.now()) {
      throw new HttpsError("permission-denied", "Board controls lock requires an active teaching session with a live watch lease.");
    }
    const sessionSnap = await db().ref(`studentTeachingControl/${studentUid}`).get();
    const session = sessionSnap.val() || {};
    if (session.status !== "active" || !session.activeSessionId) {
      throw new HttpsError("permission-denied", "No active teaching session for this student.");
    }
    const lockValue = {
      enabled: true,
      adminUid: callerUid,
      sessionId: session.activeSessionId,
      sessionGeneration: Number(session.generation || 0),
      watchGeneration: Number(pair.watch?.watchGeneration || 0),
      leaseUntil: Number(pair.watch?.leaseUntil || 0),
      timestamp: Date.now()
    };
    await db().ref(`${lockPath}/${studentUid}`).set(lockValue);
  } else if (control === "board" && !enabled) {
    const released = await releaseOwnedBoardControlsLock({
      studentUid,
      adminUid: callerUid,
      sessionId: typeof request.data?.expectedSessionId === "string" ? request.data.expectedSessionId : null,
      sessionGeneration: request.data?.expectedSessionGeneration ?? null,
      watchGeneration: request.data?.expectedWatchGeneration ?? null,
      allowAdminOverride: isPlatformAdmin && request.data?.requireExactOwnership !== true
    });
    if (!released) {
      throw new HttpsError("failed-precondition", "Board controls lock is owned by a different active session or admin.");
    }
  } else {
    await db().ref(`${lockPath}/${studentUid}`).set(enabled);
  }
  const receipt = { callerUid, targetUid: studentUid, operationId, requestHash: hash, action, control, enabled, completedAt: Date.now() };
  return writeVerifiedReceipt(`authorization/controlOperations/${callerUid}/${sha256(operationId)}`, receipt);
}

export async function setTeacherStudentBoard(request) {
  const callerUid = requireCaller(request);
  await requireRole(callerUid, "teacher", request.auth.token);
  const studentUid = String(request.data?.studentUid || "");
  const expectedGeneration = Number(request.data?.expectedGeneration);
  const operationId = requireOperationId(request.data?.operationId);
  if (!studentUid || studentUid === callerUid || !Number.isSafeInteger(expectedGeneration)) {
    throw new HttpsError("invalid-argument", "Student UID and current assignment generation are required.");
  }
  let normalizedFen;
  try { normalizedFen = new Chess(String(request.data?.fen || "")).fen(); }
  catch { throw new HttpsError("invalid-argument", "A valid FEN is required."); }
  const studentAccount = (await db().ref(`authorization/users/${studentUid}`).get()).val() || {};
  if (studentAccount.accountStatus !== "active" || studentAccount.roles?.student !== true) throw new HttpsError("failed-precondition", "Student account must be active.");
  const board = {
    fen: normalizedFen,
    drawings: Array.isArray(request.data?.drawings) ? request.data.drawings.slice(0, 48) : [],
    source: "admin",
    page: "admin",
    adminAction: request.data?.adminAction === "reset" ? "reset" : null,
    lastMove: Array.isArray(request.data?.lastMove) ? request.data.lastMove.slice(0, 2) : [],
    lastSan: typeof request.data?.lastSan === "string" ? request.data.lastSan.slice(0, 32) : null,
    lastUci: typeof request.data?.lastUci === "string" ? request.data.lastUci.slice(0, 16) : null,
    moveHistory: Array.isArray(request.data?.moveHistory) ? request.data.moveHistory.slice(-120) : [],
    state: request.data?.state && typeof request.data.state === "object" ? request.data.state : {}
  };
  const action = "student-board-update";
  const hash = sha256({ callerUid, studentUid, expectedGeneration, board, action });
  const receiptRef = db().ref(receiptPath(callerUid, operationId));
  const priorReceipt = (await receiptRef.get()).val();
  if (priorReceipt) {
    if (priorReceipt.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different board request.");
    const pair = (await db().ref(pairPath(callerUid, studentUid)).get()).val() || {};
    if (matches(pair.pendingAudit, { operationId, callerUid, requestHash: hash })) return drainPending(callerUid, studentUid);
    return priorReceipt;
  }
  const pairRef = db().ref(pairPath(callerUid, studentUid));
  let pair = (await pairRef.get()).val() || {};
  if (pair.pendingAudit) {
    if (matches(pair.pendingAudit, { operationId, callerUid, requestHash: hash })) return drainPending(callerUid, studentUid);
    await drainPending(callerUid, studentUid);
    pair = (await pairRef.get()).val() || {};
  }
  const listing = (await db().ref(`authorization/teacherAssignmentLists/${callerUid}/${studentUid}`).get()).val() || {};
  if (listing.active !== true || Number(listing.generation || 0) !== expectedGeneration) throw new HttpsError("permission-denied", "The active assignment generation changed.");
  const now = Date.now();
  const sanitized = sanitizeTeacherView({ ...board, updatedAt: now });
  const studentBoard = { ...sanitized, source: "admin", page: "admin" };
  const eventKey = sha256({ callerUid, operationId, studentUid, action });
  const tx = await pairRef.transaction((current) => {
    const state = current || {};
    const assignment = state.assignment || {};
    if (state.pendingAudit || assignment.active !== true || Number(assignment.generation || 0) !== expectedGeneration
      || state.watch?.enabled !== true || Number(state.studentLifecycleVersion || 0) !== Number(studentAccount.accountLifecycleVersion || 0)) return;
    const generations = { ...(state.teacherView?.generations || {}) };
    const prior = generations[expectedGeneration] || {};
    generations[expectedGeneration] = { ...prior, data: { ...sanitized, controls: prior.data?.controls || {} } };
    const event = { callerUid, teacherUid: callerUid, studentUid, operationId, requestHash: hash, action, active: true, generation: expectedGeneration, studentBoard, createdAt: now };
    return { ...state, teacherView: { activeGeneration: expectedGeneration, generations }, pendingAudit: { operationId, callerUid, requestHash: hash, eventKey, event } };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Assignment, watch, or account state changed before the board update.");
  return drainPending(callerUid, studentUid);
}
