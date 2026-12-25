// Play auto-attach effects (extracted from src/pages/play.jsx in refactor phase E13).
//
// Owns two CONTIGUOUS auto-attach effects: E29 (auto-attach to the latest room that already
// includes this user, for the invite flow — listener on `rooms`, deps
// `[user?.uid, currentRoom, spectating, userRoomId, aiMode]`) and E30 (prefer the explicit user
// room mapping when available — listener on `userRooms/${user.uid}` plus a `rooms/${roomId}`
// read, deps `[user?.uid, currentRoom, spectating, aiMode]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E29 and E30 are CONTIGUOUS in the original
// 42-effect sequence (right after E28 of `usePlayLiveGames`, immediately before E31/E32 of
// `usePlayRoomListeners`). Because they are adjacent, this hook is called exactly ONCE at the E29
// source position (after `usePlayLiveGames`, before the `usePlayRoomListeners` slot) and both
// effects are declared inside that single call so the 42-effect sequence is byte-identical (Global
// Behavior Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { ref, onValue, get } from "firebase/database";
import { db } from "../../services/firebase";
import { ROOM_AUTO_ATTACH_MAX_AGE_MS } from "../../constants/playConstants.js";
import { subscribeMeasuredPlayValue } from "../../services/playFirebaseMetrics.js";

export function usePlayAutoAttach(deps) {
  const {
    user,
    aiMode,
    aiModeRef,
    spectating,
    currentRoom,
    userRoomId,
    setCurrentRoom,
    setAiMode,
    setIsParticipant,
    setSpectating,
    setPaired,
    setRoomStatus,
    setUserRoomId
  } = deps;

  // Auto-attach to the latest room that already includes this user (for invite flow)
  useEffect(() => {
    if (!user?.uid) return;
    if (spectating) return;
    if (currentRoom) return;
    if (userRoomId) return;
    const roomsRef = ref(db, "rooms");
    const unsub = subscribeMeasuredPlayValue("/rooms", (callback) => onValue(roomsRef, callback), (snap) => {
      if (!snap.exists()) return;
      const rooms = snap.val();
      const now = Date.now();
      const matches = Object.entries(rooms)
        .filter(([, room]) => {
          const roomStatus = room?.status || (room?.meta?.closedAt ? "cancelled" : "active");
          const updatedAt = Number(room?.board?.updatedAt || 0);
          const isParticipant =
            !!room?.participants &&
            Object.prototype.hasOwnProperty.call(room.participants, user.uid);
          if (roomStatus !== "active") return false;
          if (!isParticipant) return false;
          if (!updatedAt) return false;
          return now - updatedAt <= ROOM_AUTO_ATTACH_MAX_AGE_MS;
        })
        .map(([roomId, room]) => ({
          roomId,
          updatedAt: room?.board?.updatedAt || 0
        }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (matches.length > 0) {
        const latest = matches[0].roomId;
        aiModeRef.current = "none";
        setAiMode("none");
        if (currentRoom !== latest) {
          setCurrentRoom(latest);
          setIsParticipant(true);
          setSpectating(false);
        }
      }
    });
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, [user?.uid, currentRoom, spectating, userRoomId, aiMode]);

  // Prefer explicit user room mapping when available
  useEffect(() => {
    if (!user?.uid) return;
    const r = ref(db, `userRooms/${user.uid}`);
    let pointerRead = 0;
    const unsub = onValue(r, (snap) => {
      const readId = ++pointerRead;
      if (!snap.exists()) {
        setUserRoomId(null);
        return;
      }
      const data = snap.val() || {};
      const roomId = data?.roomId || null;
      if (!roomId) {
        setUserRoomId(null);
        return;
      }
      Promise.all([
        get(ref(db, `rooms/${roomId}/meta`)),
        get(ref(db, `rooms/${roomId}/status`)),
        get(ref(db, `rooms/${roomId}/participants/${user.uid}`))
      ])
        .then(([metaSnap, statusSnap, participantSnap]) => {
          if (readId !== pointerRead) return;
          if (!metaSnap.exists()) {
            setUserRoomId(null);
            if (currentRoom === roomId) {
              setCurrentRoom(null);
              setIsParticipant(false);
              setPaired(false);
              setSpectating(false);
            }
            return;
          }
          const meta = metaSnap.val() || {};
          const isClosed = !!meta.closedAt;
          const roomStatus = statusSnap.exists() ? String(statusSnap.val() || "active") : "active";
          const isParticipantInRoom = participantSnap.exists();
          if (isClosed || ["rejected", "cancelled", "expired"].includes(roomStatus) || !isParticipantInRoom) {
            setUserRoomId(null);
            if (currentRoom === roomId) {
              setCurrentRoom(null);
              setIsParticipant(false);
              setPaired(false);
              setSpectating(false);
            }
            return;
          }
          setUserRoomId(roomId);
          setRoomStatus(roomStatus);
          aiModeRef.current = "none";
          setAiMode("none");
          if (currentRoom !== roomId) {
            setCurrentRoom(roomId);
            setIsParticipant(true);
            setSpectating(false);
          }
        })
        .catch(() => {
          if (readId === pointerRead) setUserRoomId(null);
        });
    });
    return () => {
      pointerRead += 1;
      if (typeof unsub === "function") unsub();
    };
  }, [user?.uid, currentRoom, spectating, aiMode]);
}
