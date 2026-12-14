// Play room service — Firebase orchestration for the Play page's room lifecycle
// (invites, challenges, room creation/activation, spectating, room teardown).
//
// Extracted verbatim from src/pages/play.jsx (phase SVC5 of
// .kilo/plans/play-refactor-plan.md). No React imports: state setters are passed
// in by the caller so the call-time behavior is byte-for-byte identical.

import {
  ref,
  set,
  update,
  remove,
  get,
  runTransaction
} from "firebase/database";
import { db, addSpectator } from "./firebase";
import { DEFAULT_FEN } from "../constants/playConstants.js";
import { createPlayRoom as createPlayRoomRequest, configurePlayInvite as configurePlayInviteRequest, writeChallenge as writeChallengeRequest, transitionChallenge as transitionChallengeRequest, acceptPlayInvite as acceptPlayInviteRequest, declinePlayInvite as declinePlayInviteRequest, cancelPlayRoom as cancelPlayRoomRequest, transitionPlayRoomStatus as transitionPlayRoomStatusRequest, setRoomSpectator as setRoomSpectatorRequest } from "./authorizationClient.js";

export const sendChallenge = async ({ user, chessRef, targetUid, roomId, expiresAt }) => {
  if (!user?.uid) return;
  const chess = chessRef.current;
  const fen = chess ? chess.fen() : DEFAULT_FEN;
  await writeChallengeRequest({ targetUid, roomId: roomId || null, fen, expiresAt });
};

export const getPendingOutgoingPlayInvite = async ({ user }) => {
  if (!user?.uid) return null;
  const snapshot = await get(ref(db, `playInviteAccounts/${user.uid}`));
  return Object.entries(snapshot.val() || {})
    .map(([id, invite]) => ({ id, ...(invite || {}) }))
    .find((invite) => invite.role === "sender" && invite.status === "pending" && invite.inviteId) || null;
};

export const createSharedInviteRoom = async ({ user, initialFen }) => {
  if (!user?.uid) return null;
  const created = await createPlayRoomRequest({ initialFen: initialFen || DEFAULT_FEN });
  return created?.roomId || null;
};

export const ensureSharedInviteRoom = async ({ user, chessRef }) => {
  if (!user?.uid) return null;
  const initialFen = chessRef.current?.fen?.() || DEFAULT_FEN;
  return createSharedInviteRoom({ user, initialFen });
};

export const transitionRoomStatus = async (roomId, expectedStatuses, nextStatus) => {
  if (!roomId) return false;
  const result = await transitionPlayRoomStatusRequest({ roomId, expectedStatuses, nextStatus });
  return !!result;
};

export const getPendingInviteToSupersede = async ({ user, currentRoomRef, currentRoom }) => {
  if (!user?.uid) return null;

  try {
    let roomId = currentRoomRef?.current || currentRoom || "";
    if (!roomId) {
      const userRoomSnap = await get(ref(db, `userRooms/${user.uid}`));
      roomId = userRoomSnap.val()?.roomId || "";
    }
    if (!roomId) return null;

    const roomSnap = await get(ref(db, `rooms/${roomId}`));
    const room = roomSnap.exists() ? roomSnap.val() || {} : null;
    if (
      !room ||
      room.roomType !== "playInvite" ||
      room.ownerUid !== user.uid ||
      room.status !== "pending" ||
      room.meta?.closedAt ||
      room.gameConfig?.locked !== true
    ) return null;

    const config = room.gameConfig || {};
    const targetUid = config.whiteUid === user.uid
      ? config.blackUid
      : config.blackUid === user.uid
        ? config.whiteUid
        : "";
    if (!targetUid) return null;

    const challengeSnap = await get(ref(db, `challenges/${targetUid}/${user.uid}`));
    const challenge = challengeSnap.exists() ? challengeSnap.val() || {} : null;
    if (challenge?.status !== "pending" || challenge.roomId !== roomId) return null;

    return {
      roomId,
      targetUid,
      expiresAt: Number(challenge.expiresAt || room.meta?.inviteExpiresAt || 0)
    };
  } catch {
    // Invite creation should still work if the old room cannot be inspected.
    return null;
  }
};

export const retirePendingInvite = async ({ user, previousInvite }) => {
  if (!user?.uid || !previousInvite?.roomId || !previousInvite?.targetUid) return false;

  const nextStatus = previousInvite.expiresAt && Date.now() >= previousInvite.expiresAt
    ? "expired"
    : "rejected";
  const transitioned = await transitionRoomStatus(
    previousInvite.roomId,
    ["pending"],
    nextStatus
  );
  if (!transitioned) return false;

  return !!(await transitionChallengeRequest({
    targetUid: previousInvite.targetUid, fromUid: user.uid, roomId: previousInvite.roomId, nextStatus
  }));
};

export const acceptChallenge = async ({
  user,
  inviteId,
  currentRoomRef,
  roomStatusRef,
  roomGameConfigRef,
  roomGameConfigLoadedRef,
  isParticipantRef,
  spectatingRef,
  setEditorMode,
  setRoomStatus,
  setCurrentRoom,
  setIsParticipant,
  setSpectating
}) => {
  if (!user?.uid) return;
  setEditorMode(false);
  let gameConfig = null;
  let accepted;
  try {
    accepted = await acceptPlayInviteRequest({ inviteId });
    const configSnap = await get(ref(db, `rooms/${accepted.roomId}/gameConfig`));
    gameConfig = configSnap.exists() ? configSnap.val() : null;
  } catch (error) {
    console.error("[play] invite acceptance failed", {
      code: error?.code || "unknown",
      message: error?.message || String(error),
      inviteId
    });
    const code = String(error?.code || "");
    const serverMessage = String(error?.message || "");
    const message = code === "functions/unauthenticated"
      ? "Sign in again before accepting this invite."
      : code === "functions/permission-denied"
        ? "This account is not assigned to the invited game. Ask the inviter to check the player selection."
        : code === "functions/unavailable" || code === "functions/deadline-exceeded"
          ? "Could not reach the game server. Reconnect and accept the same invite again."
          : serverMessage.replace(/^FirebaseError:\s*/i, "") || "Could not accept this invite. Please try again.";
    alert(message);
    return false;
  }
  const acceptedRoomId = accepted.roomId;

  // Seed the refs synchronously before React effects/listeners run. Move
  // handlers read these refs at event time, so accepting an invite must not
  // leave a short window where the room is visible but the move gate still
  // sees the pre-join state.
  if (currentRoomRef) currentRoomRef.current = acceptedRoomId;
  if (roomStatusRef) roomStatusRef.current = "active";
  if (roomGameConfigRef) roomGameConfigRef.current = gameConfig?.locked ? gameConfig : null;
  if (roomGameConfigLoadedRef) roomGameConfigLoadedRef.current = true;
  if (isParticipantRef) isParticipantRef.current = true;
  if (spectatingRef) spectatingRef.current = false;

  setRoomStatus("active");
  setCurrentRoom(acceptedRoomId);
  setIsParticipant(true);
  setSpectating(false);
  return true;
};

export const declineChallenge = async ({ user, inviteId }) => {
  if (!user?.uid) return;
  try {
    await declinePlayInviteRequest({ inviteId });
    return true;
  } catch (error) {
    console.error("[play] invitation decline failed", error?.code || error);
    alert(error?.message || "Could not decline this invitation. Please try again.");
    return false;
  }
};

export const spectateGame = async ({
  user,
  roomId,
  setEditorMode,
  setCurrentRoom,
  setIsParticipant,
  setSpectating
}) => {
  if (!user?.uid) return;
  setEditorMode(false);
  setCurrentRoom(roomId);
  setIsParticipant(false);
  setSpectating(true);
  await addSpectator(roomId, user.uid).catch(() => {});
};

// Server read half of hydrateRoomBoardFromServer: returns the room board snapshot
// value, or undefined when the node does not exist. Throws on read failure so the
// caller can keep the original "ignore and rely on the live listener" catch.
export const fetchRoomBoard = async (roomId) => {
  const snap = await get(ref(db, `rooms/${roomId}/board`));
  if (!snap.exists()) return undefined;
  return snap.val();
};

// Reset action: closes the shared room or leaves a spectated room, then removes
// any stale current-user room pointer.
export const cancelRoom = async (roomId, uid, { spectating = false } = {}) => {
  let targetRoomId = roomId || "";
  if (spectating) {
    if (!targetRoomId) return true;
    try {
      await setRoomSpectatorRequest({ roomId: targetRoomId, joined: false });
      return true;
    } catch (err) {
      console.error("[play] failed to leave spectated room", err?.code || err);
      try {
        await remove(ref(db, `rooms/${targetRoomId}/spectators/${uid}`));
        return true;
      } catch (fallbackErr) {
        console.error("[play] failed to clear spectator membership", fallbackErr?.code || fallbackErr);
        return false;
      }
    }
  }

  if (!targetRoomId && uid) {
    try {
      const userRoomSnap = await get(ref(db, `userRooms/${uid}`));
      targetRoomId = userRoomSnap.val()?.roomId || "";
    } catch (err) {
      console.error("[play] failed to find room during reset", err?.code || err);
      return false;
    }
  }
  if (!targetRoomId) return true;

  try {
    await cancelPlayRoomRequest({ roomId: targetRoomId });
  } catch (err) {
    if (err?.code === "functions/not-found" && uid) {
      try {
        const pointerRef = ref(db, `userRooms/${uid}`);
        await runTransaction(pointerRef, (current) => {
          if (current?.roomId !== targetRoomId) return current;
          return null;
        }, { applyLocally: false });
      } catch (cleanupErr) {
        console.error("[play] failed to clear missing room pointer", cleanupErr?.code || cleanupErr);
      }
      return true;
    }
    console.error("[play] failed to reset room through Functions", err?.code || err);
    if (!uid) return false;
    try {
      const roomRef = ref(db, `rooms/${targetRoomId}`);
      const roomSnap = await get(roomRef);
      const room = roomSnap.exists() ? roomSnap.val() || {} : null;
      if (room) {
        const isOwner = (room.ownerUid || room.meta?.createdBy) === uid;
        if (isOwner) {
          const closedAt = Date.now();
          await update(roomRef, {
            status: "cancelled",
            "meta/closedAt": closedAt,
            "meta/closedBy": uid,
            participants: null,
            spectators: null,
            requests: null,
            voiceCall: null
          });
        } else {
          await Promise.all([
            remove(ref(db, `rooms/${targetRoomId}/participants/${uid}`)),
            remove(ref(db, `rooms/${targetRoomId}/spectators/${uid}`))
          ]);
        }
      }
      const pointerRef = ref(db, `userRooms/${uid}`);
      await runTransaction(pointerRef, (current) => current?.roomId === targetRoomId ? null : current, { applyLocally: false });
      return true;
    } catch (fallbackErr) {
      console.error("[play] fallback room exit failed", fallbackErr?.code || fallbackErr);
      return false;
    }
  }

  if (uid) {
    try {
      const pointerRef = ref(db, `userRooms/${uid}`);
      await runTransaction(pointerRef, (current) => {
        if (current?.roomId !== targetRoomId) return current;
        return null;
      }, { applyLocally: false });
    } catch (err) {
      console.error("[play] room closed but user-room pointer cleanup failed", err?.code || err);
    }
  }
  return true;
};
