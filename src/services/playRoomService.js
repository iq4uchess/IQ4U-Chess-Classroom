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
  push,
  serverTimestamp,
  runTransaction
} from "firebase/database";
import { db, addSpectator, resetRoomClock } from "./firebase";
import { DEFAULT_FEN } from "../constants/playConstants.js";
import { generateRoomId } from "../utils/playUrl.js";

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
  // Cleanup legacy duplicate invites from the same sender under push ids.
  try {
    const targetChallengesRef = ref(db, `challenges/${targetUid}`);
    const snap = await get(targetChallengesRef);
    if (snap.exists()) {
      const data = snap.val() || {};
      const removals = Object.entries(data)
        .filter(([key, value]) => key !== user.uid && value?.from === user.uid)
        .map(([key]) => set(ref(db, `challenges/${targetUid}/${key}`), null));
      if (removals.length) await Promise.all(removals);
    }
  } catch {}
};

export const createSharedInviteRoom = async ({ user, initialFen }) => {
  if (!user?.uid) return null;
  const roomId = generateRoomId();
  await set(ref(db, `rooms/${roomId}`), {
    meta: {
      createdBy: user.uid,
      createdByEmail: user.email || null,
      createdAt: serverTimestamp()
    },
    status: "pending",
    participants: {
      [user.uid]: user.email || null
    },
    spectators: {},
    board: {
      fen: initialFen || DEFAULT_FEN,
      lastActionBy: null,
      updatedAt: serverTimestamp(),
      rev: 0
    },
    history: {}
  });
  await push(ref(db, `rooms/${roomId}/history`), {
    fen: initialFen || DEFAULT_FEN,
    by: user.uid,
    ts: serverTimestamp()
  });
  try {
    await set(ref(db, `userRooms/${user.uid}`), { roomId, updatedAt: serverTimestamp() });
  } catch {}
  return roomId;
};

export const ensureSharedInviteRoom = async ({ user, currentRoomRef, chessRef }) => {
  if (!user?.uid) return null;
  const activeRoomId = currentRoomRef.current;
  if (activeRoomId) {
    try {
      const activeSnap = await get(ref(db, `rooms/${activeRoomId}`));
      if (activeSnap.exists()) {
        const activeRoom = activeSnap.val() || {};
        const isClosed = !!activeRoom?.meta?.closedAt;
        const amParticipant =
          !!activeRoom?.participants &&
          Object.prototype.hasOwnProperty.call(activeRoom.participants, user.uid);
        if (!isClosed && amParticipant) {
          try {
            await set(ref(db, `userRooms/${user.uid}`), { roomId: activeRoomId, updatedAt: serverTimestamp() });
          } catch {}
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
  const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
  const statusRef = ref(db, `rooms/${roomId}/status`);
  const tx = await runTransaction(
    statusRef,
    (current) => {
      const status = current || "pending";
      if (!expected.includes(status)) return;
      return nextStatus;
    },
    { applyLocally: false }
  );
  return !!tx.committed;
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
  const chRef = ref(db, `challenges/${user.uid}/${challengeId}`);
  const snap = await get(chRef);
  if (!snap.exists()) return;
  const ch = snap.val();
  if (ch?.status && ch.status !== "pending") return;
  const roomId = ch?.roomId || null;
  if (!roomId) {
    alert("Old invite detected. Ask inviter to send a new invite.");
    return;
  }
  try {
    const roomSnap = await get(ref(db, `rooms/${roomId}`));
    if (!roomSnap.exists()) {
      alert("Invite room not found. Ask inviter to send a new invite.");
      return;
    }
    const room = roomSnap.val() || {};
    const isClosed = !!room?.meta?.closedAt;
    const status = room.status || "pending";
    const expiresAt = Number(ch.expiresAt || room?.meta?.inviteExpiresAt || 0);
    if (isClosed || ["rejected", "cancelled", "expired"].includes(status)) {
      alert("Invite room is closed. Ask inviter to send a new invite.");
      return;
    }
    if (expiresAt && Date.now() >= expiresAt) {
      await set(chRef, { ...ch, status: "expired", expiredAt: Date.now() });
      await transitionRoomStatus(roomId, ["pending"], "expired").catch(() => {});
      alert("This invite has expired. Ask inviter to send a new invite.");
      return;
    }
    if (status !== "pending") {
      alert("This invite is no longer pending.");
      return;
    }
    const inviterPresent = ch?.from ? !!room?.participants?.[ch.from] : true;
    if (!inviterPresent) {
      alert("Inviter is not in this room. Ask inviter to send a new invite.");
      return;
    }
    const updates = {
      [user.uid]: user.email || null
    };
    if (ch.from) updates[ch.from] = ch.fromEmail || null;
    await update(ref(db, `rooms/${roomId}/participants`), updates);

    const activated = await transitionRoomStatus(roomId, ["pending"], "active");
    if (!activated) {
      alert("This invite was already accepted or is no longer available.");
      return;
    }
  } catch {
    alert("Invite room unavailable. Ask inviter to send a new invite.");
    return;
  }

  await set(chRef, {
    ...ch,
    status: "accepted",
    acceptedBy: user.uid,
    acceptedAt: Date.now()
  });

  // Seed the refs synchronously before React effects/listeners run. Move
  // handlers read these refs at event time, so accepting an invite must not
  // leave a short window where the room is visible but the move gate still
  // sees the pre-join state.
  if (currentRoomRef) currentRoomRef.current = roomId;
  if (roomStatusRef) roomStatusRef.current = "active";
  if (roomGameConfigRef) roomGameConfigRef.current = room?.gameConfig?.locked ? room.gameConfig : null;
  if (roomGameConfigLoadedRef) roomGameConfigLoadedRef.current = true;
  if (isParticipantRef) isParticipantRef.current = true;
  if (spectatingRef) spectatingRef.current = false;

  setRoomStatus("active");
  setCurrentRoom(roomId);
  setIsParticipant(true);
  setSpectating(false);
  try {
    await set(ref(db, `userRooms/${user.uid}`), { roomId, updatedAt: serverTimestamp() });
  } catch {}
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
  await set(chRef, {
    ...ch,
    status: nextStatus,
    [`${nextStatus}By`]: user.uid,
    [`${nextStatus}At`]: Date.now()
  });
  if (roomId) {
    await transitionRoomStatus(roomId, ["pending"], nextStatus === "expired" ? "expired" : "rejected").catch(() => {});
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

// Firebase half of handleReset: closes the room and detaches the user from it.
export const cancelRoom = async (roomId, uid) => {
  try {
    await Promise.all([
      update(ref(db, `rooms/${roomId}`), {
        status: "cancelled",
        "meta/closedAt": serverTimestamp(),
        "meta/closedBy": uid || null
      }),
      set(ref(db, `rooms/${roomId}/participants`), {}),
      set(ref(db, `rooms/${roomId}/spectators`), {}),
      set(ref(db, `rooms/${roomId}/requests`), {}),
      resetRoomClock(roomId),
      set(ref(db, `rooms/${roomId}/clockResult`), null),
      set(ref(db, `rooms/${roomId}/voiceCall`), null),
      uid ? set(ref(db, `userRooms/${uid}`), null) : Promise.resolve()
    ]);
  } catch (err) {
    console.error("[play] failed to reset room", err?.code || err);
  }
};
