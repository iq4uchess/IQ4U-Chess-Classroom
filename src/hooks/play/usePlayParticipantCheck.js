// Play participant-check effect (extracted from src/pages/play.jsx in refactor phase E8).
//
// Owns a single effect: E16 (room membership check — when a room is joined, verify the current
// user is still a participant; if not, clear the room context). Deps `[currentRoom, user?.uid,
// spectating]`.
//
// Effect-order contract (blueprint §4 / §7 / §12): E16 is a single, isolated effect in the
// original 42-effect sequence (right after E15 of `usePlayEditorRoomGuard`, immediately before
// E17/E18 of `usePlaySessionPersist`). Because it stands alone, this hook is called exactly ONCE
// at the E16 source position (right after `usePlayEditorRoomGuard`, before the second
// `usePlaySessionPersist` slot) and the effect is declared inside that call so the 42-effect
// sequence is byte-identical (Global Behavior Preservation Rule §0, which overrides the
// single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { ref, get } from "firebase/database";
import { db } from "../../services/firebase";

export function usePlayParticipantCheck(deps) {
  const { currentRoom, user, spectating, setCurrentRoom, setIsParticipant } = deps;

  useEffect(() => {
    if (!currentRoom || !user?.uid) return;
    if (spectating) return;
    const checkRoom = async () => {
      try {
        const snap = await get(ref(db, `rooms/${currentRoom}/participants`));
        const parts = snap.exists() ? snap.val() : {};
        const isParticipant = !!parts && Object.prototype.hasOwnProperty.call(parts, user.uid);
        if (!isParticipant) {
          setCurrentRoom(null);
          setIsParticipant(false);
        }
      } catch {}
    };
    checkRoom();
  }, [currentRoom, user?.uid, spectating]);
}
