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
  get,
  serverTimestamp
} from "firebase/database";
import { db, addSpectator } from "./firebase";
import { DEFAULT_FEN } from "../constants/playConstants.js";
import { createPlayRoom as createPlayRoomRequest, configurePlayInvite as configurePlayInviteRequest, acceptPlayInvite as acceptPlayInviteRequest, cancelPlayRoom as cancelPlayRoomRequest, transitionPlayRoomStatus as transitionPlayRoomStatusRequest } from "./authorizationClient.js";

export const sendChallenge = async ({ user, chessRef, targetUid, roomId, expiresAt }) => {
  if (!user?.uid) return;
  const chess = chessRef.current;
  const fen = chess ? chess.fen() : DEFAULT_FEN;
  const challengeRef = ref(db, `challenges/${targetUid}/${user.uid}`);
  await set(challengeRef, {
    from: user.uid,
    fromEmail: user.email || null,
    roomId: roomId || null,
    fen,
    createdAt: serverTimestamp(),
    status: "pending",
    expiresAt
  });
};

export const createSharedInviteRoom = async ({ user, initialFen }) => {
  if (!user?.uid) return null;
  const created = await createPlayRoomRequest({ initialFen: initialFen || DEFAULT_FEN });
  return created?.roomId || null;
};

export const ensureSharedInviteRoom = async ({ user, currentRoomRef, chessRef }) => {
  if (!user?.uid) return null;
  const activeRoomId = currentRoomRef.current;
  if (activeRoomId) {
    try {
      const [metaSnap, , participantSnap] = await Promise.all([
        get(ref(db, `rooms/${activeRoomId}/meta`)),
        get(ref(db, `rooms/${activeRoomId}/status`)),
        get(ref(db, `rooms/${activeRoomId}/participants/${user.uid}`))
      ]);
      if (metaSnap.exists() && participantSnap.exists()) {
        const meta = metaSnap.val() || {};
        const isClosed = !!meta.closedAt;
        const amParticipant = participantSnap.exists();
        if (!isClosed && amParticipant) {
          return activeRoomId;
        }
      }
    } catch {}
  }
  const initialFen = chessRef.current?.fen?.() || DEFAULT_FEN;
  return createSharedInviteRoom({ user, initialFen });
};

export const transitionRoomStatus = async (roomId, expectedStatuses, nextStatus) => {
  if (!roomId) return false;
  const result = await transitionPlayRoomStatusRequest({ roomId, expectedStatuses, nextStatus });
  return !!result;
};

export const acceptChallenge = async ({
  user,
  challengeId,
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
    accepted = await acceptPlayInviteRequest({ challengeId });
    const configSnap = await get(ref(db, `rooms/${accepted.roomId}/gameConfig`));
    gameConfig = configSnap.exists() ? configSnap.val() : null;
  } catch {
    alert("Invite room unavailable, expired, or already accepted. Ask inviter to send a new invite.");
    return;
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
};

export const declineChallenge = async ({ user, challengeId }) => {
  if (!user?.uid) return;
  const chRef = ref(db, `challenges/${user.uid}/${challengeId}`);
  const snap = await get(chRef);
  if (!snap.exists()) return;
  const ch = snap.val() || {};
  if (ch.status && ch.status !== "pending") return;

  const roomId = ch.roomId || null;
  const expiresAt = Number(ch.expiresAt || 0);
  const nextStatus = expiresAt && Date.now() >= expiresAt ? "expired" : "rejected";
  if (roomId) {
    await transitionRoomStatus(roomId, ["pending"], nextStatus === "expired" ? "expired" : "rejected").catch(() => {});
  }
  await set(chRef, {
    ...ch,
    status: nextStatus,
    [`${nextStatus}By`]: user.uid,
    [`${nextStatus}At`]: Date.now()
  });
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

// Firebase half of handleReset: closes the room and detaches the user from it.
export const cancelRoom = async (roomId, uid) => {
  if (!roomId) return;
  try { await cancelPlayRoomRequest({ roomId }); }
  catch (err) { console.error("[play] failed to reset room", err?.code || err); }
};
