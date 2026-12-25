import { HttpsError } from "firebase-functions/v2/https";
import { db, requireCaller, requireOperationId, requireRole, getActiveAccount, sha256 } from "./shared.js";

const controlPath = (studentUid) => `studentTeachingControl/${studentUid}`;
const receiptPath = (uid, operationId) => `authorization/sessionOperationReceipts/${uid}/${sha256(operationId)}`;
const auditPath = (studentUid, eventKey) => `authorization/sessionAudit/${studentUid}/${eventKey}`;
const MAX_ACTIVE_COTEACHERS = Number(process.env.MAX_ACTIVE_COTEACHERS || 4);
// Operations interrupted for longer than this TTL are automatically recovered
// to prevent a permanently wedged pendingEvent from blocking all future claims.
const PENDING_EVENT_RECOVERY_TTL_MS = 24 * 60 * 60 * 1000;

export function sessionControl(current = {}) {
  return {
    status: "idle", generation: 0, activeSessionId: null, primaryTeacherUid: null,
    members: {}, teacherViews: {}, lease: { heartbeatAt: null, expiresAt: null, graceUntil: null },
    pendingEvent: null, ...current
  };
}

function requestHash(callerUid, studentUid, action, data = {}) {
  return sha256({ callerUid, studentUid, action, data });
}

async function operate(request, action, mutate) {
  const callerUid = requireCaller(request);
  const operationId = requireOperationId(request.data?.operationId);
  const studentUid = String(request.data?.studentUid || "");
  if (!studentUid || studentUid === callerUid) throw new HttpsError("invalid-argument", "A valid studentUid is required.");
  // RTDB-backed authorization: never trust an unset platformAdmin custom claim.
  const callerAccount = await getActiveAccount(callerUid, request.auth.token);
  const admin = callerAccount.roles?.platformAdmin === true;
  await requireRole(callerUid, admin ? "platformAdmin" : "teacher", request.auth.token);
  const requestData = { ...request.data };
  delete requestData.operationId;
  const hash = requestHash(callerUid, studentUid, action, requestData);
  const receiptRef = db().ref(receiptPath(callerUid, operationId));
  const previous = (await receiptRef.get()).val();
  if (previous) {
    if (previous.requestHash !== hash) throw new HttpsError("already-exists", "operationId reused with different request.");
    return previous.result;
  }
  const controlRef = db().ref(controlPath(studentUid));
  const eventKey = sha256({ callerUid, studentUid, operationId, action });
  const event = { callerUid, studentUid, operationId, requestHash: hash, action, eventKey, createdAt: Date.now() };
  const tx = await controlRef.transaction((raw) => {
    const current = sessionControl(raw || {});
    if (current.pendingEvent) {
      const pending = current.pendingEvent;
      // Idempotent retry: same operation re-applies cleanly against current state.
      if (pending.operationId === operationId && pending.requestHash === hash) {
        // fall through to re-apply mutate below
      } else if (Date.now() - Number(pending.createdAt || 0) > PENDING_EVENT_RECOVERY_TTL_MS) {
        // Stale interrupted operation: clear pendingEvent and proceed fresh.
        const result = mutate(sessionControl(), callerUid, requestData, event, admin);
        if (!result) return null;
        return { ...result.control, pendingEvent: { ...event, result: result.result } };
      } else {
        // Different operation in progress: block to prevent stale overwrite.
        return null;
      }
    }
    const result = mutate(current, callerUid, requestData, event, admin);
    if (!result) return null;
    return { ...result.control, pendingEvent: { ...event, result: result.result } };
  }, undefined, false);
  if (!tx.committed) {
    const pending = tx.snapshot.val()?.pendingEvent;
    if (pending?.requestHash === hash && pending.result && pending.operationId !== operationId) {
      // Completed by a concurrent matching operation: adopt its result idempotently.
      const receipt = { callerUid, studentUid, operationId, requestHash: hash, result: pending.result, completedAt: Date.now() };
      await receiptRef.transaction((value) => value || receipt, undefined, false);
      const clean = await controlRef.transaction((value) => {
        if (value?.pendingEvent?.operationId !== pending.operationId) return;
        const next = { ...value }; delete next.pendingEvent; return next;
      }, undefined, false);
      return pending.result;
    }
    // Same operation pending from our own earlier attempt that did not commit: drain it.
    if (pending && pending.operationId === operationId && pending.requestHash === hash && pending.result) {
      const receipt = { callerUid, studentUid, operationId, requestHash: hash, result: pending.result, completedAt: Date.now() };
      await receiptRef.transaction((value) => value || receipt, undefined, false);
      const clean = await controlRef.transaction((value) => {
        if (value?.pendingEvent?.operationId !== operationId) return;
        const next = { ...value }; delete next.pendingEvent; return next;
      }, undefined, false);
      return pending.result;
    }
    if (!pending || pending.operationId !== operationId || pending.requestHash !== hash) {
      throw new HttpsError("aborted", "Session changed or another operation requires recovery.");
    }
  }
  const committed = tx.snapshot.val()?.pendingEvent;
  if (!committed || committed.operationId !== operationId || committed.requestHash !== hash) {
    throw new HttpsError("data-loss", "Session operation commit could not be verified.");
  }
  if (action === "end-session") {
    const endedGeneration = Number(tx.snapshot.val()?.generation || 0);
    const endedSessionId = tx.snapshot.val()?.activeSessionId || null;
    const endedPrimaryTeacherUid = tx.snapshot.val()?.primaryTeacherUid || null;
    const cleanupMarker = `authorization/sessionCleanup/${studentUid}`;
    await db().ref(cleanupMarker).transaction((current) => {
      if (current && Number(current.generation) > endedGeneration) return;
      return { generation: endedGeneration, operationId, status: "pending", createdAt: Date.now() };
    }, undefined, false);
    const marker = (await db().ref(cleanupMarker).get()).val();
    if (Number(marker?.generation) !== endedGeneration || marker.operationId !== operationId) {
      throw new HttpsError("aborted", "A newer teaching-session cleanup owns these resources.");
    }
    // Atomically clear boardControlsLocks only if it matches the ending session/admin.
    // Legacy boolean locks are also cleared (treated as unverifiable).
    // AND-based ownership: all present identifiers in the lock must match the ended session.
    await db().ref(`boardControlsLocks/${studentUid}`).transaction((current) => {
      if (!current) return; // already null/undefined
      if (current === true) return null; // legacy boolean -> clear
      if (typeof current === "object" && current.enabled === true) {
        let matches = true;
        if (current.sessionGeneration !== undefined) {
          matches = matches && (current.sessionGeneration === endedGeneration);
        }
        if (current.sessionId !== undefined) {
          matches = matches && (current.sessionId === endedSessionId);
        }
        if (current.adminUid !== undefined) {
          matches = matches && (current.adminUid === endedPrimaryTeacherUid);
        }
        if (matches) {
          return null; // exact ownership match -> clear
        }
      }
      // No match -> keep the lock (belongs to another session/admin)
      return;
    }, undefined, false);
    // Clear other locks and data unconditionally (they are not session-scoped)
    const updates = {};
    updates[`undoLocks/${studentUid}`] = null;
    updates[`answerLocks/${studentUid}`] = null;
    updates[`boardAnnotations/students/${studentUid}`] = null;
    for (const field of ["fen", "drawings", "lastMove", "lastSan", "lastUci", "moveHistory", "page", "roomId", "source", "gameId",
      "adminAction", "playTraining", "state", "updatedAt"]) updates[`liveBoards/${studentUid}/${field}`] = null;
    updates[`adminWatchIndex/students/${studentUid}`] = null;
    await db().ref("/").update(updates);
    await db().ref(cleanupMarker).transaction((current) => {
      if (Number(current?.generation) !== endedGeneration || current.operationId !== operationId) return;
      return null;
    }, undefined, false);
  }
  // Post-commit verification with pendingEvent recovery on failure.
  // Any verification failure clears our own pendingEvent so a retry can recover
  // instead of permanently wedging the session control record.
  try {
    const auditRef = db().ref(auditPath(studentUid, eventKey));
    await auditRef.transaction((value) => value || committed, undefined, false);
    const audited = (await auditRef.get()).val();
    if (audited?.requestHash !== hash || audited?.operationId !== operationId) throw new HttpsError("data-loss", "Session audit verification failed.");
    const result = committed.result;
    await receiptRef.transaction((value) => value || ({ callerUid, studentUid, operationId, requestHash: hash, result, completedAt: Date.now() }), undefined, false);
    const receipt = (await receiptRef.get()).val();
    if (receipt?.requestHash !== hash) throw new HttpsError("data-loss", "Session receipt verification failed.");
    const clean = await controlRef.transaction((value) => {
      if (value?.pendingEvent?.operationId !== operationId || value.pendingEvent.requestHash !== hash) return;
      const next = { ...value }; delete next.pendingEvent; return next;
    }, undefined, false);
    if (!clean.committed && clean.snapshot.val()?.pendingEvent?.operationId === operationId) throw new HttpsError("unavailable", "Session cleanup requires recovery.");
    return result;
  } catch (e) {
    await controlRef.transaction((value) => {
      if (value?.pendingEvent?.operationId === operationId && value.pendingEvent.requestHash === hash) {
        const next = { ...value }; delete next.pendingEvent; return next;
      }
      return undefined;
    }, undefined, false).catch(() => {});
    throw e;
  }
}

export function claimTeachingSession(request) {
  return operate(request, "claim-primary", (state, callerUid, data, event, _admin) => {
    if (state.status === "active") {
      if (state.primaryTeacherUid === callerUid) {
        return { control: state, result: { sessionId: state.activeSessionId, generation: state.generation, role: "primary", resumed: true } };
      }
      return null;
    }
    const generation = Number(state.generation || 0) + 1;
    const sessionId = sha256({ studentUid: data.studentUid, generation, operationId: event.operationId }).slice(0, 32);
    const member = { status: "active", role: "primary", sessionId, viewGeneration: 1 };
    return { control: { ...state, status: "active", generation, activeSessionId: sessionId, primaryTeacherUid: callerUid,
      members: { [callerUid]: member }, teacherViews: { [callerUid]: { generation, viewGeneration: 1, data: {} } },
      lease: { heartbeatAt: Date.now(), expiresAt: 0, graceUntil: 0 } }, result: { sessionId, generation, role: "primary" } };
  });
}

export function requestCoTeacher(request) {
  return operate(request, "request-coteacher", (state, callerUid) => {
    if (state.status !== "active" || state.members[callerUid]) return null;
    return { control: { ...state, members: { ...state.members, [callerUid]: { status: "requested", role: "coTeacher", sessionId: state.activeSessionId, viewGeneration: 0 } } }, result: { status: "requested" } };
  });
}

export function decideCoTeacher(request) {
  return operate(request, request.data?.approved ? "approve-coteacher" : "reject-coteacher", (state, callerUid, data, _event, admin) => {
    if (state.status !== "active" || (state.primaryTeacherUid !== callerUid && !admin)) return null;
    const target = String(data.teacherUid || ""); const pending = state.members[target];
    if (!pending || pending.status !== "requested") return null;
    const members = { ...state.members };
    const views = { ...state.teacherViews };
    if (data.approved) {
      const count = Object.values(members).filter((m) => m.role === "coTeacher" && m.status === "active").length;
      if (count >= MAX_ACTIVE_COTEACHERS) throw new HttpsError("resource-exhausted", "Active co-teacher limit reached.");
      const viewGeneration = Number(pending.viewGeneration || 0) + 1;
      members[target] = { ...pending, status: "active", viewGeneration };
      views[target] = { generation: state.generation, viewGeneration, data: {} };
    } else {
      // A processed request has no ongoing session purpose. Its auditable
      // receipt remains in the 48-hour audit branch; do not retain the request
      // in the active session roster.
      delete members[target];
      delete views[target];
    }
    return { control: { ...state, members, teacherViews: views }, result: { status: members[target].status } };
  });
}

export function revokeSessionMember(request) {
  return operate(request, "revoke-session-member", (state, callerUid, data, _event, admin) => {
    const target = String(data.teacherUid || callerUid);
    if (state.primaryTeacherUid !== callerUid && !admin) return null;
    if (!state.members[target] || target === state.primaryTeacherUid) return null;
    const members = { ...state.members, [target]: { ...state.members[target], status: "revoked", viewGeneration: Number(state.members[target].viewGeneration || 0) + 1 } };
    const teacherViews = { ...state.teacherViews }; delete teacherViews[target];
    return { control: { ...state, members, teacherViews }, result: { status: "revoked" } };
  });
}

export function endTeachingSession(request) {
  return operate(request, "end-session", (state, callerUid, _data, _event, admin) => {
    if (state.status !== "active" || (state.primaryTeacherUid !== callerUid && !admin)) return null;
    return { control: { ...state, status: "ended", generation: Number(state.generation || 0) + 1, activeSessionId: null, primaryTeacherUid: null, members: {}, teacherViews: {}, lease: { heartbeatAt: null, expiresAt: null, graceUntil: null } }, result: { status: "ended" } };
  });
}

export function publishSessionTeacherView(studentUid, teacherUid, expectedGeneration, expectedViewGeneration, data) {
  return db().ref(controlPath(studentUid)).transaction((raw) => {
    const state = sessionControl(raw || {}); const member = state.members?.[teacherUid];
    if (state.status !== "active" || Number(state.generation) !== Number(expectedGeneration) || member?.status !== "active" || Number(member.viewGeneration) !== Number(expectedViewGeneration)) return;
    const currentView = state.teacherViews?.[teacherUid];
    return { ...state, teacherViews: { ...state.teacherViews, [teacherUid]: { generation: expectedGeneration, viewGeneration: expectedViewGeneration, data, revision: Number(currentView?.revision || 0) + 1 } } };
  }, undefined, false);
}
