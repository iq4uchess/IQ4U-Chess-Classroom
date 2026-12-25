import { httpsCallable } from "firebase/functions";
import { ref, get } from "firebase/database";
import { callableFunctions as functions, db } from "./firebase.js";
import { adminSessionCache } from "../utils/adminSessionCache.js";

const newOperationId = () => globalThis.crypto?.randomUUID?.()
  || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;

function operationId(scope = "general") {
  const key = `iq4u:pending-operation:${scope}`;
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{16,128}$/.test(existing)) return existing;
    const created = newOperationId();
    localStorage.setItem(key, created);
    return created;
  } catch { return newOperationId(); }
}

async function callOperation(name, data, scope) {
  const key = `iq4u:pending-operation:${scope}`;
  const id = operationId(scope);
  try {
    const result = await httpsCallable(functions, name)({ ...data, operationId: id });
    try { localStorage.removeItem(key); } catch {}
    return result.data;
  } catch (error) {
    if (!["functions/unavailable", "functions/deadline-exceeded", "functions/internal", "functions/unknown"].includes(error?.code)) {
      try { localStorage.removeItem(key); } catch {}
    }
    throw error;
  }
}

const AUTH_CACHE_TTL_MS = 60000; // 1 minute: authorization must be re-validated

/**
 * Load a user's authorization record from RTDB, with L1+L2 caching.
 * Cache is advisory only: RTDB remains authoritative. On cache hit, the
 * cached roles are returned but the caller should re-validate periodically
 * (TTL-bound). On cache miss, all three RTDB leaves are read.
 */
export async function loadMyAuthorization(uid, { authTime, generation } = {}) {
  if (!uid) return { accountStatus: "missing", roles: {}, revokedAfterAuthTimeSeconds: 0 };

  // Try cache first (L1 then L2). Never throw if cache is not initialized.
  let cached;
  try {
    cached = await adminSessionCache.get("authorization", uid);
  } catch {
    cached = null;
  }
  if (cached !== null) {
    return cached;
  }

  // Cache miss: read the core authorization leaves first. A failure here is
  // fatal (fail-closed) because identity/role cannot be established.
  try {
    const [statusSnap, rolesSnap, cutoffSnap] = await Promise.all([
      get(ref(db, `authorization/users/${uid}/accountStatus`)),
      get(ref(db, `authorization/users/${uid}/roles`)),
      get(ref(db, `authorization/users/${uid}/revokedAfterAuthTimeSeconds`))
    ]);

    // Lesson-permission leaves are read separately so that a failure on an
    // optional leaf cannot mask an otherwise valid core authorization
    // (notably for Platform Admin, whose access does not depend on these
    // leaves). Callers must fail closed for non-admin roles when
    // lessonPermissionsUnavailable is set.
    const [permissionsSettled, revisionSettled] = await Promise.allSettled([
      get(ref(db, `authorization/users/${uid}/lessonPermissions`)),
      get(ref(db, `authorization/users/${uid}/lessonPermissionRevision`))
    ]);
    const lessonPermissionsUnavailable =
      permissionsSettled.status !== "fulfilled" || revisionSettled.status !== "fulfilled";
    const permissionsSnap = permissionsSettled.status === "fulfilled" ? permissionsSettled.value : null;
    const revisionSnap = revisionSettled.status === "fulfilled" ? revisionSettled.value : null;

    const result = {
      accountStatus: statusSnap.exists() ? statusSnap.val() : "missing",
      roles: rolesSnap.exists() ? rolesSnap.val() || {} : {},
      lessonPermissions: permissionsSnap?.exists() ? permissionsSnap.val() || {} : {},
      lessonPermissionRevision: Number(revisionSnap?.val() || 0),
      lessonPermissionsUnavailable,
      revokedAfterAuthTimeSeconds: Number(cutoffSnap.val() || 0),
      authTime: authTime || 0,
      generation: generation !== undefined ? generation : null,
      _cached: false,
      _fetchedAt: Date.now()
    };

    // Store in L1+L2 cache (advisory; RTDB re-validates on next TTL expiry).
    // Never cache an incomplete lesson-permission read: a transient or
    // rules-related denial must not be replayed as authoritative defaults.
    if (!lessonPermissionsUnavailable) {
      adminSessionCache.set("authorization", uid, result, AUTH_CACHE_TTL_MS);
    }
    return result;
  } catch (err) {
    // Safe diagnostic logging: capture error code and message without
    // exposing credentials, tokens, or user data beyond the UID already known.
    if (typeof window !== "undefined" && import.meta.env.DEV) {
      console.debug(
        "[authz] loadMyAuthorization RTDB read failed",
        JSON.stringify({ uid, code: err?.code, message: err?.message })
      );
    }
    throw err;
  }
}

export async function completeMyAccountReactivation(uid) {
  return callOperation("completeAccountReactivationCallable", { targetUid: uid }, `reactivate:${uid}`);
}

export async function listAuthorizationAccounts(pageToken = null) {
  const call = httpsCallable(functions, "listAuthorizationAccountsCallable");
  const users = [];
  let nextPageToken = pageToken;
  do {
    const result = await call({ pageToken: nextPageToken });
    if (!Array.isArray(result.data?.users)) {
      throw new Error("Authorization account list returned an invalid response. Check the deployed Firebase Function.");
    }
    users.push(...result.data.users);
    nextPageToken = result.data?.nextPageToken || null;
  } while (nextPageToken);
  return { users, nextPageToken: null };
}

export async function backfillAdminWatchIndex({ cursor = null, limit = 50 } = {}) {
  const call = httpsCallable(functions, "backfillAdminWatchIndexCallable");
  const result = await call({ cursor, limit });
  return result.data || { processed: 0, nextCursor: cursor, done: true };
}

export async function listTeacherAssignments() {
  throw new Error("Permanent Teacher–Student assignments are retired; use the Dynamic Teaching Session workflow.");
}

export async function listOnlinePlayPeers() {
  const call = httpsCallable(functions, "listOnlinePlayPeersCallable");
  const result = await call({});
  return result.data?.users || [];
}

export async function listOnlineTeachingPeers() {
  const call = httpsCallable(functions, "listOnlineTeachingPeersCallable");
  const result = await call({});
  return {
    students: result.data?.students || [],
    teachers: result.data?.teachers || []
  };
}

export async function setTrustedRole({ targetUid, role, action }) {
  return callOperation("setTrustedRoleCallable", { targetUid, role, action }, `role:${targetUid}:${role}:${action}`);
}

export async function setTeacherLessonPermissions({ targetUid, permissions, expectedRevision }) {
  return callOperation("setTeacherLessonPermissionsCallable", { targetUid, permissions, expectedRevision }, `lesson-permissions:${targetUid}`);
}

export async function setStudentLessonPermissions({ targetUid, permissions, expectedRevision }) {
  return callOperation("setStudentLessonPermissionsCallable", { targetUid, permissions, expectedRevision }, `lesson-permissions:${targetUid}`);
}

export async function claimTeachingSession({ studentUid }) { return callOperation("claimTeachingSessionCallable", { studentUid }, `session-claim:${studentUid}`); }
export async function requestCoTeacher({ studentUid }) { return callOperation("requestCoTeacherCallable", { studentUid }, `session-coteacher-request:${studentUid}`); }
export async function decideCoTeacher({ studentUid, teacherUid, approved }) { return callOperation("decideCoTeacherCallable", { studentUid, teacherUid, approved }, `session-coteacher-decision:${studentUid}:${teacherUid}:${approved}`); }
export async function revokeSessionMember({ studentUid, teacherUid }) { return callOperation("revokeSessionMemberCallable", { studentUid, teacherUid }, `session-member-revoke:${studentUid}:${teacherUid}`); }
export async function endTeachingSession({ studentUid }) { return callOperation("endTeachingSessionCallable", { studentUid }, `session-end:${studentUid}`); }

export async function setTeacherControl() { throw new Error("Teacher controls require the Dynamic Teaching Session backend migration."); }

export async function setTeacherStudentBoard() { throw new Error("Teacher board updates require an active Dynamic Teaching Session."); }

export async function setTeacherWatch({ studentUid, enabled }) {
  return callOperation("setTeacherWatchCallable", { studentUid, enabled }, `watch:${studentUid}:${enabled}`);
}

export async function setTeacherAssignment({ teacherUid, studentUid, action }) {
  return callOperation("setTeacherAssignmentCallable", { teacherUid, studentUid, action }, `assignment:${studentUid}:${action}`);
}

export async function disableAccount({ targetUid }) {
  return callOperation("disableAccountCallable", { targetUid }, `disable:${targetUid}`);
}

export async function recoverAccountLifecycle({ targetUid, operationId, confirmedNoOutstandingAuthRequest }) {
  const call = httpsCallable(functions, "recoverAccountLifecycleCallable");
  const result = await call({ targetUid, operationId, confirmedNoOutstandingAuthRequest });
  return result.data;
}

export async function createAdminMatch({ clockMinutes, clockMode }) {
  return callOperation("createAdminMatchCallable", { clockMinutes: Number(clockMinutes), clockMode }, `create-admin-match:${Date.now()}`);
}

export async function createPlayRoom({ initialFen }) {
  return callOperation("createPlayRoomCallable", { initialFen }, `create-play-room:${Date.now()}`);
}

export async function configurePlayInvite(payload) {
  return callOperation("configurePlayInviteCallable", payload, `configure-room:${payload.roomId}`);
}

export async function sendPlayInvite(payload) {
  const targetUid = String(payload?.targetUid || "opponent");
  return callOperation("createPlayInvitationCallable", payload, `create-play-invitation:${targetUid}`);
}

export async function writeChallenge(payload) {
  const targetUid = String(payload?.targetUid || "target");
  return callOperation("writeChallengeCallable", payload, `write-challenge:${targetUid}`);
}

export async function transitionChallenge(payload) {
  const roomId = String(payload?.roomId || "room");
  return callOperation("transitionChallengeCallable", payload, `challenge-transition:${roomId}:${payload?.nextStatus || "closed"}`);
}

export async function finishRoomByClock({ roomId }) {
  const call = httpsCallable(functions, "finishRoomByClockCallable");
  const result = await call({ roomId });
  return result.data;
}

export async function acceptPlayInvite({ inviteId }) {
  return callOperation("acceptPlayInvitationCallable", { inviteId }, `accept-play-invitation:${inviteId}`);
}

export async function cancelPlayInvite({ inviteId }) {
  return callOperation("cancelPlayInvitationCallable", { inviteId }, `cancel-play-invitation:${inviteId}`);
}

export async function declinePlayInvite({ inviteId }) {
  return callOperation("declinePlayInvitationCallable", { inviteId }, `decline-play-invitation:${inviteId}`);
}

export async function joinPlayInviteRoom({ roomId, seat = null }) {
  return callOperation("joinPlayInviteRoomCallable", { roomId, seat }, `join-play-invite:${roomId}:${seat || "assigned"}`);
}

export async function cancelPlayRoom({ roomId }) {
  return callOperation("cancelPlayRoomCallable", { roomId }, `cancel-room:${roomId}`);
}

export async function transitionPlayRoomStatus({ roomId, expectedStatuses, nextStatus }) {
  return callOperation("transitionPlayRoomStatusCallable", { roomId, expectedStatuses, nextStatus }, `room-status:${roomId}:${nextStatus}`);
}

export async function finishPlayRoomAction({ roomId, action }) {
  return callOperation("finishPlayRoomActionCallable", { roomId, action }, `room-finish:${roomId}:${action}`);
}

export async function listDiscoverablePlayRooms() {
  const call = httpsCallable(functions, "listDiscoverablePlayRoomsCallable");
  const result = await call({});
  return result.data?.rooms || {};
}

export async function setRoomSpectator({ roomId, joined }) {
  return callOperation("setRoomSpectatorCallable", { roomId, joined: joined === true }, `spectator:${roomId}:${joined ? "join" : "leave"}`);
}

export async function joinAdminMatchSeat({ roomId, seat }) {
  return callOperation("joinAdminMatchSeatCallable", { roomId, seat }, `match-seat:${roomId}:${seat}`);
}

export async function createOperationId() {
  return newOperationId();
}
