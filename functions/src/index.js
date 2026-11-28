import { initializeApp } from "firebase-admin/app";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as functionsV1 from "firebase-functions/v1";
import { disableAccount, completeAccountReactivation, recoverAccountLifecycle, provisionPasswordAccount } from "./accountLifecycle.js";
import { setTeacherAssignment, setTeacherWatch, setTeacherControl, setTeacherStudentBoard } from "./assignments.js";
import { onStudentLiveBoardWritten } from "./teacherViews.js";
import { createAdminMatch, joinAdminMatchSeat, applyRoomMove, createPlayRoom, configurePlayInvite, acceptPlayInvite, joinPlayInviteRoom, cancelPlayRoom, transitionPlayRoomStatus, setRoomBoard, listDiscoverablePlayRooms, setRoomSpectator } from "./rooms.js";
import { listAuthorizationAccounts, listTeacherAssignments, listOnlinePlayPeers, listOnlineTeachingPeers, setTrustedRole } from "./roles.js";
import { claimTeachingSession, requestCoTeacher, decideCoTeacher, revokeSessionMember, endTeachingSession } from "./teachingSessions.js";

initializeApp();

// The configured production RTDB instance is in asia-southeast1.
const localOptions = {
  region: "asia-southeast1"
};

export const onPasswordAccountCreated = functionsV1.region(localOptions.region).auth.user().onCreate(async (user) => {
  // This stays off by default. Enable only after Firebase Auth self-registration
  // has been disabled and verified in staging/production settings.
  if (process.env.STUDENT_PROVISIONING_ENABLED !== "true") return;
  await provisionPasswordAccount(user);
});

export const disableAccountCallable = onCall(localOptions, async (request) => disableAccount(request));
export const completeAccountReactivationCallable = onCall(localOptions, async (request) => completeAccountReactivation(request));
export const recoverAccountLifecycleCallable = onCall(localOptions, async (request) => recoverAccountLifecycle(request));
export const setTeacherAssignmentCallable = onCall(localOptions, async (request) => setTeacherAssignment(request));
export const setTeacherControlCallable = onCall(localOptions, async (request) => setTeacherControl(request));
export const claimTeachingSessionCallable = onCall(localOptions, async (request) => claimTeachingSession(request));
export const requestCoTeacherCallable = onCall(localOptions, async (request) => requestCoTeacher(request));
export const decideCoTeacherCallable = onCall(localOptions, async (request) => decideCoTeacher(request));
export const revokeSessionMemberCallable = onCall(localOptions, async (request) => revokeSessionMember(request));
export const endTeachingSessionCallable = onCall(localOptions, async (request) => endTeachingSession(request));
export const listAuthorizationAccountsCallable = onCall(localOptions, async (request) => listAuthorizationAccounts(request));
export const listTeacherAssignmentsCallable = onCall(localOptions, async (request) => listTeacherAssignments(request));
export const listOnlinePlayPeersCallable = onCall(localOptions, async (request) => listOnlinePlayPeers(request));
export const listOnlineTeachingPeersCallable = onCall(localOptions, async (request) => listOnlineTeachingPeers(request));
export const setTrustedRoleCallable = onCall(localOptions, async (request) => setTrustedRole(request));
export const createAdminMatchCallable = onCall(localOptions, async (request) => createAdminMatch(request));
export const joinAdminMatchSeatCallable = onCall(localOptions, async (request) => joinAdminMatchSeat(request));
export const applyRoomMoveCallable = onCall(localOptions, async (request) => applyRoomMove(request));
export const createPlayRoomCallable = onCall(localOptions, async (request) => createPlayRoom(request));
export const configurePlayInviteCallable = onCall(localOptions, async (request) => configurePlayInvite(request));
export const acceptPlayInviteCallable = onCall(localOptions, async (request) => acceptPlayInvite(request));
export const joinPlayInviteRoomCallable = onCall(localOptions, async (request) => joinPlayInviteRoom(request));
export const cancelPlayRoomCallable = onCall(localOptions, async (request) => cancelPlayRoom(request));
export const transitionPlayRoomStatusCallable = onCall(localOptions, async (request) => transitionPlayRoomStatus(request));
export const setRoomBoardCallable = onCall(localOptions, async (request) => setRoomBoard(request));
export const listDiscoverablePlayRoomsCallable = onCall(localOptions, async (request) => listDiscoverablePlayRooms(request));
export const setRoomSpectatorCallable = onCall(localOptions, async (request) => setRoomSpectator(request));

export const healthCheck = onCall(localOptions, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in is required.");
  return { ok: true };
});
