import { initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import * as functionsV1 from "firebase-functions/v1";
import { disableAccount, completeAccountReactivation, recoverAccountLifecycle, provisionPasswordAccount } from "./accountLifecycle.js";
import { setTeacherAssignment, setTeacherControl, setTeacherWatch } from "./assignments.js";
import { onStudentLiveBoardWritten, onLocalGameSessionRemoved, onSavedPlayGameWritten, onSavedPlayGameScoresWritten } from "./teacherViews.js";
import { buildAdminStudentIndexUpdates } from "./adminWatchIndex.js";
import { removeEmptyPresenceAfterDisconnect } from "./presenceLifecycle.js";
import { firebaseAdminInitializationOptions, requireRole } from "./shared.js";
import { createAdminMatch, joinAdminMatchSeat, applyRoomMove, claimRoomDraw, createPlayRoom, configurePlayInvite, sendPlayInvite, writeChallenge, transitionChallenge, createPlayInvitation, acceptPlayInvitation, cancelPlayInvitation, declinePlayInvitation, finishRoomByClock, acceptPlayInvite, joinPlayInviteRoom, cancelPlayRoom, transitionPlayRoomStatus, finishPlayRoomAction, setRoomBoard, listDiscoverablePlayRooms, setRoomSpectator } from "./rooms.js";
import { listAuthorizationAccounts, listTeacherAssignments, listOnlinePlayPeers, listOnlineTeachingPeers, setTrustedRole, setTeacherLessonPermissions, setStudentLessonPermissions } from "./roles.js";
import { claimTeachingSession, requestCoTeacher, decideCoTeacher, revokeSessionMember, endTeachingSession } from "./teachingSessions.js";
import { abortLichessGame, createLichessAiGame, disconnectLichess, getLichessAccount, lichessTokenKey, sendLichessMove, storeLichessToken, streamLichessGame } from "./matchLab.js";
import {
  listRtdbManagementRoots, listRtdbManagementDirectory, readRtdbManagementRecord,
  editRtdbManagementRecord, deleteRtdbManagementRecords, writeBoardAnnotation,
  listSavedPlayGames, listRtdbManagementAudit, resumeRtdbManagementOperation
} from "./rtdbManagement.js";
import {
  cleanupRtdbRetentionScheduled,
  queueInvitationLifecycle,
  queueChallengeLifecycle,
  queueLocalGameLifecycle,
  queueSavedGameLifecycle,
  queueRoomRetirementLifecycle,
  queueRoomActivityLifecycle,
  queueRoomLinkExpiry,
  expireUnansweredVoiceCall,
  expireUnansweredRoomRequest
} from "./rtdbRetention.js";
import { manualCleanupPreviewCallable as manualCleanupPreviewHandler, manualCleanupRunCallable as manualCleanupRunHandler, manualCleanupStatusCallable as manualCleanupStatusHandler, manualCleanupResumeCallable as manualCleanupResumeHandler, manualCleanupHistoryCallable as manualCleanupHistoryHandler } from "./rtdbManualCleanup.js";
import {
  claimLocalGameSessionCallable, heartbeatLocalGameSessionCallable,
  saveLocalGameSnapshotCallable, discardLocalGameDraftCallable, endLocalGameSessionCallable,
  finalizePreviousPlayGameCallable, saveFinalGameScoresCallable
} from "./localGameSessions.js";
import { recordTacticsReviewCallable } from "./tacticsReview.js";

const adminInitializationOptions = firebaseAdminInitializationOptions();
initializeApp(adminInitializationOptions);

// The configured production RTDB instance is in asia-southeast1.
const localOptions = {
  region: "asia-southeast1"
};
// Long-running manual cleanup callables allow 240s internal budget + 60s checkpoint/response margin.
const manualCleanupLongOptions = {
  region: "asia-southeast1",
  timeoutSeconds: 300
};

export const onPasswordAccountCreated = functionsV1.region(localOptions.region).auth.user().onCreate(async (user) => {
  // This stays off by default. Enable only after Firebase Auth self-registration
  // has been disabled and verified in staging/production settings.
  if (process.env.STUDENT_PROVISIONING_ENABLED !== "true") return;
  await provisionPasswordAccount(user);
});
export { onStudentLiveBoardWritten, onLocalGameSessionRemoved, onSavedPlayGameWritten, onSavedPlayGameScoresWritten };
export { removeEmptyPresenceAfterDisconnect };
export { cleanupRtdbRetentionScheduled };
export { queueInvitationLifecycle, queueChallengeLifecycle, queueLocalGameLifecycle, queueSavedGameLifecycle,
  queueRoomRetirementLifecycle, queueRoomActivityLifecycle, queueRoomLinkExpiry, expireUnansweredVoiceCall,
  expireUnansweredRoomRequest };
export const manualCleanupPreviewCallable = onCall(manualCleanupLongOptions, async (request) => manualCleanupPreviewHandler(request));
export const manualCleanupRunCallable = onCall(manualCleanupLongOptions, async (request) => manualCleanupRunHandler(request));
export const manualCleanupStatusCallable = onCall(localOptions, async (request) => manualCleanupStatusHandler(request));
export const manualCleanupResumeCallable = onCall(manualCleanupLongOptions, async (request) => manualCleanupResumeHandler(request));
export const manualCleanupHistoryCallable = onCall(localOptions, async (request) => manualCleanupHistoryHandler(request));
export {
  claimLocalGameSessionCallable, heartbeatLocalGameSessionCallable,
  saveLocalGameSnapshotCallable, discardLocalGameDraftCallable, endLocalGameSessionCallable,
  finalizePreviousPlayGameCallable, saveFinalGameScoresCallable,
  recordTacticsReviewCallable
};

export const disableAccountCallable = onCall(localOptions, async (request) => disableAccount(request));
export const completeAccountReactivationCallable = onCall(localOptions, async (request) => completeAccountReactivation(request));
export const recoverAccountLifecycleCallable = onCall(localOptions, async (request) => recoverAccountLifecycle(request));
export const setTeacherAssignmentCallable = onCall(localOptions, async (request) => setTeacherAssignment(request));
export const setTeacherWatchCallable = onCall(localOptions, async (request) => setTeacherWatch(request));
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
export const backfillAdminWatchIndexCallable = onCall(localOptions, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in is required.");
  await requireRole(request.auth.uid, "platformAdmin", request.auth.token);
  const limit = Math.max(1, Math.min(100, Number(request.data?.limit) || 50));
  const cursor = typeof request.data?.cursor === "string" ? request.data.cursor : null;
  let query = getDatabase().ref("liveBoards").orderByKey();
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limitToFirst(limit).get();
  const rows = snapshot.val() || {};
  const keys = Object.keys(rows);
  if (keys.length) {
    const updates = {};
    for (const uid of keys) Object.assign(updates, buildAdminStudentIndexUpdates(uid, rows[uid]));
    await getDatabase().ref().update(updates);
  }
  return {
    processed: keys.length,
    nextCursor: keys.at(-1) || cursor,
    done: keys.length < limit
  };
});
export const setTrustedRoleCallable = onCall(localOptions, async (request) => setTrustedRole(request));
export const setTeacherLessonPermissionsCallable = onCall(localOptions, async (request) => setTeacherLessonPermissions(request));
export const setStudentLessonPermissionsCallable = onCall(localOptions, async (request) => setStudentLessonPermissions(request));
export const createAdminMatchCallable = onCall(localOptions, async (request) => createAdminMatch(request));
export const joinAdminMatchSeatCallable = onCall(localOptions, async (request) => joinAdminMatchSeat(request));
export const applyRoomMoveCallable = onCall(localOptions, async (request) => applyRoomMove(request));
export const claimRoomDrawCallable = onCall(localOptions, async (request) => claimRoomDraw(request));
export const createPlayRoomCallable = onCall(localOptions, async (request) => createPlayRoom(request));
export const configurePlayInviteCallable = onCall(localOptions, async (request) => configurePlayInvite(request));
export const sendPlayInviteCallable = onCall(localOptions, async (request) => sendPlayInvite(request));
export const writeChallengeCallable = onCall(localOptions, async (request) => writeChallenge(request));
export const transitionChallengeCallable = onCall(localOptions, async (request) => transitionChallenge(request));
export const createPlayInvitationCallable = onCall(localOptions, async (request) => createPlayInvitation(request));
export const acceptPlayInvitationCallable = onCall(localOptions, async (request) => acceptPlayInvitation(request));
export const cancelPlayInvitationCallable = onCall(localOptions, async (request) => cancelPlayInvitation(request));
export const declinePlayInvitationCallable = onCall(localOptions, async (request) => declinePlayInvitation(request));
export const finishRoomByClockCallable = onCall(localOptions, async (request) => finishRoomByClock(request));
export const acceptPlayInviteCallable = onCall(localOptions, async (request) => acceptPlayInvite(request));
export const joinPlayInviteRoomCallable = onCall(localOptions, async (request) => joinPlayInviteRoom(request));
export const cancelPlayRoomCallable = onCall(localOptions, async (request) => cancelPlayRoom(request));
export const transitionPlayRoomStatusCallable = onCall(localOptions, async (request) => transitionPlayRoomStatus(request));
export const finishPlayRoomActionCallable = onCall(localOptions, async (request) => finishPlayRoomAction(request));
export const setRoomBoardCallable = onCall(localOptions, async (request) => setRoomBoard(request));
export const listDiscoverablePlayRoomsCallable = onCall(localOptions, async (request) => listDiscoverablePlayRooms(request));
export const setRoomSpectatorCallable = onCall(localOptions, async (request) => setRoomSpectator(request));
export const listRtdbManagementRootsCallable = onCall(localOptions, async (request) => listRtdbManagementRoots(request));
export const listRtdbManagementDirectoryCallable = onCall(localOptions, async (request) => listRtdbManagementDirectory(request));
export const readRtdbManagementRecordCallable = onCall(localOptions, async (request) => readRtdbManagementRecord(request));
export const editRtdbManagementRecordCallable = onCall(localOptions, async (request) => editRtdbManagementRecord(request));
export const deleteRtdbManagementRecordsCallable = onCall({ ...localOptions, timeoutSeconds: 60 }, async (request) => deleteRtdbManagementRecords(request));
export const writeBoardAnnotationCallable = onCall({ ...localOptions, timeoutSeconds: 30 }, async (request) => writeBoardAnnotation(request));
export const listSavedPlayGamesCallable = onCall(localOptions, async (request) => listSavedPlayGames(request));
export const listRtdbManagementAuditCallable = onCall(localOptions, async (request) => listRtdbManagementAudit(request));
export const resumeRtdbManagementOperationCallable = onCall({ ...localOptions, timeoutSeconds: 60 }, async (request) => resumeRtdbManagementOperation(request));

// Lichess credentials are encrypted at rest in the private serverSecrets RTDB
// branch. Only callable Functions can read or update that branch.
const lichessOptions = { ...localOptions, secrets: [lichessTokenKey] };
export const storeLichessTokenCallable = onCall(lichessOptions, async (request) => storeLichessToken(request));
export const getLichessAccountCallable = onCall(lichessOptions, async (request) => getLichessAccount(request));
export const disconnectLichessCallable = onCall(lichessOptions, async (request) => disconnectLichess(request));
export const createLichessAiGameCallable = onCall(lichessOptions, async (request) => createLichessAiGame(request));
export const sendLichessMoveCallable = onCall(lichessOptions, async (request) => sendLichessMove(request));
export const abortLichessGameCallable = onCall(lichessOptions, async (request) => abortLichessGame(request));
export const streamLichessGameHttp = onRequest({ ...lichessOptions, cors: true, timeoutSeconds: 3600 }, streamLichessGame);

export const healthCheck = onCall(localOptions, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in is required.");
  return { ok: true };
});
