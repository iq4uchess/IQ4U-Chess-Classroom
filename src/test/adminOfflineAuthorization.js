// Synthetic authorization client for offline Admin profiling.
//
// Replaces src/services/authorizationClient.js when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. Never connects to Firebase Functions or Realtime Database.
// Returns synthetic identity/data so the Admin page sees an active teacher +
// platform admin user with full access.

const SYNTHETIC_UID = "admin-offline-uid";
const SYNTHETIC_AUTHORIZATION = {
  accountStatus: "active",
  roles: { teacher: true, platformAdmin: true },
  revokedAfterAuthTimeSeconds: 0
};

export async function loadMyAuthorization(uid) {
  if (!uid) return { accountStatus: "missing", roles: {}, revokedAfterAuthTimeSeconds: 0 };
  return { ...SYNTHETIC_AUTHORIZATION };
}

export async function completeMyAccountReactivation(uid) {
  return { success: true };
}

export async function listAuthorizationAccounts(pageToken = null) {
  return { users: [], nextPageToken: null };
}

export async function listTeacherAssignments() {
  throw new Error("Permanent Teacher–Student assignments are retired; use the Dynamic Teaching Session workflow.");
}

export async function listOnlinePlayPeers() {
  return [];
}

export async function listOnlineTeachingPeers() {
  return { students: [], teachers: [] };
}

export async function setTrustedRole({ targetUid, role, action }) {
  return { success: true };
}

export async function claimTeachingSession({ studentUid }) {
  return { generation: 1, studentUid };
}

export async function requestCoTeacher({ studentUid }) {
  return { success: true };
}

export async function decideCoTeacher({ studentUid, teacherUid, approved }) {
  return { success: true };
}

export async function revokeSessionMember({ studentUid, teacherUid }) {
  return { success: true };
}

export async function endTeachingSession({ studentUid }) {
  return { success: true };
}

export async function setTeacherControl() {
  throw new Error("Teacher controls require the Dynamic Teaching Session backend migration.");
}

export async function setTeacherAssignment({ teacherUid, studentUid, action }) {
  return { success: true };
}

export async function setTeacherStudentBoard() {
  return { success: true };
}

export async function disableAccount({ targetUid }) {
  return { success: true };
}

export async function recoverAccountLifecycle({ targetUid, operationId, confirmedNoOutstandingAuthRequest }) {
  return { success: true };
}

export async function createAdminMatch({ clockMinutes }) {
  return { roomId: "synthetic-admin-match", clockMinutes: Number(clockMinutes) };
}

export async function createPlayRoom({ initialFen }) {
  return { roomId: "synthetic-play-room", initialFen };
}

export async function configurePlayInvite(payload) {
  return { success: true };
}

export async function sendPlayInvite({ targetUid }) {
  return { inviteId: `synthetic-invite-${targetUid}`, status: "pending", expiresAt: Date.now() + 600000 };
}

export async function acceptPlayInvite({ inviteId }) {
  return { success: true, inviteId, roomId: "synthetic-play-room" };
}

export async function cancelPlayInvite({ inviteId }) {
  return { closed: true, inviteId };
}

export async function declinePlayInvite({ inviteId }) {
  return { closed: true, inviteId };
}

export async function joinPlayInviteRoom({ roomId, seat = null }) {
  return { success: true };
}

export async function cancelPlayRoom({ roomId }) {
  return { success: true };
}

export async function transitionPlayRoomStatus({ roomId, expectedStatuses, nextStatus }) {
  return { success: true };
}

export async function listDiscoverablePlayRooms() {
  return {};
}

export async function setRoomSpectator({ roomId, joined }) {
  return { success: true };
}

export async function joinAdminMatchSeat({ roomId, seat }) {
  return { success: true };
}

export async function createOperationId() {
  return `op_synthetic_${Date.now()}`;
}

export async function setTeacherWatch({ studentUid, enabled }) {
  return { generation: 1, studentUid, enabled };
}

