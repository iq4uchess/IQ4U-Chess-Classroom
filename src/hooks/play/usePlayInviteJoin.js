// Play invite-join effects (extracted from src/pages/play.jsx in refactor phase E9).
//
// Owns two adjacent invite-join effects: E19 (anonymous sign-in if an invite-join link is
// present and the user is not yet signed in) and E20 (join the room referenced by the invite
// link — hydrate participants/userRooms and reset the local board/AI/room/spectate/paired
// context, then clean the URL hash).
//
// Effect-order contract (blueprint §4 / §7 / §12): E19 and E20 are CONTIGUOUS in the original
// 42-effect sequence (right after E17/E18 of `usePlaySessionPersist`, immediately before
// E21/E22/E23 of `usePlayChessground`). Because they are adjacent, this hook is called exactly
// ONCE at the E19 source position (after the second `usePlaySessionPersist` slot, before the
// `usePlayChessground` redraw slot), and both effects are declared inside that single call so the
// 42-effect sequence is byte-identical (Global Behavior Preservation Rule §0, which overrides the
// single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { auth } from "../../services/firebase";
import { signInAnonymously } from "firebase/auth";
import {
  ref,
  get,
  update,
  set,
  serverTimestamp
} from "firebase/database";
import { db } from "../../services/firebase";
import { joinAdminMatchSeat } from "../../services/adminMatchService.js";
import { getPlayJoinParams } from "../../utils/playUrl.js";

export function usePlayInviteJoin(deps) {
  const {
    user,
    inviteJoinDoneRef,
    setEditorMode,
    setAiMode,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    setPaired,
    setInviteJoinStatus
  } = deps;

  useEffect(() => {
    const { room, join } = getPlayJoinParams();
    const isInviteJoin = !!room && join === "1";
    if (!isInviteJoin) return;
    if (user?.uid) return;
    setInviteJoinStatus({ state: "authenticating", error: "" });
    signInAnonymously(auth).catch((error) => {
      setInviteJoinStatus({
        state: "error",
        error: error?.message || "Could not sign in to join this match."
      });
      console.error("[Admin match join] Anonymous sign-in failed.", error?.code || error);
    });
  }, [user?.uid, setInviteJoinStatus]);

  useEffect(() => {
    if (!user?.uid) return;
    if (inviteJoinDoneRef.current) return;
    const params = getPlayJoinParams();
    const roomId = (params.room || "").trim();
    const seat = params.seat;
    const shouldJoin = params.join === "1";
    if (!roomId || !shouldJoin) return;
    inviteJoinDoneRef.current = true;
    setInviteJoinStatus({ state: "joining", error: "" });

    const joinFromLink = async () => {
      try {
        const roomSnap = await get(ref(db, `rooms/${roomId}`));
        if (!roomSnap.exists()) throw new Error("This room does not exist.");
        const room = roomSnap.val() || {};
        const closed = !!room?.meta?.closedAt;
        const expiresAt = Number(room?.meta?.expiresAt || 0);
        if (closed) throw new Error("This room is closed.");
        if (expiresAt && Date.now() > expiresAt) throw new Error("This invite link has expired.");
        if (room.meta?.shareMode === "link") {
          await joinAdminMatchSeat({ roomId, seat, user });
        } else {
          const existingSeats = room.seats || {};
          if (existingSeats.white || existingSeats.black) {
            throw new Error("This room already has a player seat claimed.");
          }
          await update(ref(db, `rooms/${roomId}/participants`), { [user.uid]: user.email || null });
          await set(ref(db, `userRooms/${user.uid}`), {
            roomId,
            updatedAt: serverTimestamp()
          });
        }
        setEditorMode(false);
        setAiMode("none");
        setCurrentRoom(roomId);
        setIsParticipant(true);
        setSpectating(false);
        setPaired(false);
        setInviteJoinStatus({ state: "joined", error: "" });
        try {
          const clean = `${window.location.origin}${window.location.pathname}#/play`;
          window.history.replaceState({}, "", clean);
        } catch {}
      } catch (error) {
        inviteJoinDoneRef.current = false;
        setInviteJoinStatus({
          state: "error",
          error: error?.message || "Could not join this match."
        });
        console.error("[Admin match join] Could not claim the match seat or join the room.", {
          roomId,
          seat: seat || "legacy",
          code: error?.code || "MATCH_JOIN_FAILED",
          message: error?.message || String(error)
        });
      }
    };
    joinFromLink();
  }, [user?.uid, user?.email]);
}
