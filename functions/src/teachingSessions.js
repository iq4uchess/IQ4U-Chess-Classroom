import { HttpsError } from "firebase-functions/v2/https";
import { db, requireCaller, requireOperationId, requireRole, sha256 } from "./shared.js";

const controlPath = (studentUid) => `studentTeachingControl/${studentUid}`;
const receiptPath = (uid, operationId) => `authorization/sessionOperationReceipts/${uid}/${sha256(operationId)}`;
const auditPath = (studentUid, eventKey) => `authorization/sessionAudit/${studentUid}/${eventKey}`;
const MAX_ACTIVE_COTEACHERS = Number(process.env.MAX_ACTIVE_COTEACHERS || 4);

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
  const admin = request.auth?.token?.platformAdmin === true;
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
      if (current.pendingEvent.operationId !== operationId || current.pendingEvent.requestHash !== hash) return;
    }
    const result = mutate(current, callerUid, requestData, event);
    if (!result) return;
    return { ...result.control, pendingEvent: { ...event, result: result.result } };
  }, undefined, false);
  if (!tx.committed) {
    const pending = tx.snapshot.val()?.pendingEvent;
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
    const cleanupMarker = `authorization/sessionCleanup/${studentUid}`;
    await db().ref(cleanupMarker).transaction((current) => {
      if (current && Number(current.generation) > endedGeneration) return;
      return { generation: endedGeneration, operationId, status: "pending", createdAt: Date.now() };
    }, undefined, false);
    const marker = (await db().ref(cleanupMarker).get()).val();
    if (Number(marker?.generation) !== endedGeneration || marker.operationId !== operationId) {
      throw new HttpsError("aborted", "A newer teaching-session cleanup owns these resources.");
    }
    const updates = {};
    for (const root of ["undoLocks", "answerLocks", "boardControlsLocks"]) updates[`${root}/${studentUid}`] = null;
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
}

export function claimTeachingSession(request) {
  return operate(request, "claim-primary", (state, callerUid, data, event) => {
    if (state.status === "active") return null;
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
  return operate(request, request.data?.approved ? "approve-coteacher" : "reject-coteacher", (state, callerUid, data) => {
    if (state.status !== "active" || (state.primaryTeacherUid !== callerUid && request.auth?.token?.platformAdmin !== true)) return null;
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
  return operate(request, "revoke-session-member", (state, callerUid, data) => {
    const target = String(data.teacherUid || callerUid);
    if (state.primaryTeacherUid !== callerUid && request.auth?.token?.platformAdmin !== true) return null;
    if (!state.members[target] || target === state.primaryTeacherUid) return null;
    const members = { ...state.members, [target]: { ...state.members[target], status: "revoked", viewGeneration: Number(state.members[target].viewGeneration || 0) + 1 } };
    const teacherViews = { ...state.teacherViews }; delete teacherViews[target];
    return { control: { ...state, members, teacherViews }, result: { status: "revoked" } };
  });
}

export function endTeachingSession(request) {
  return operate(request, "end-session", (state, callerUid) => {
    if (state.status !== "active" || (state.primaryTeacherUid !== callerUid && request.auth?.token?.platformAdmin !== true)) return null;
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
