// Play AI-room guard effects (extracted from src/pages/play.jsx in refactor phase E5).
//
// Owns two adjacent AI / room-guard effects: E08 (`aiModeRef` mirror) and E09 (reset the room
// context when AI mode is switched away from "none" while a room is joined).
//
// Effect-order contract (blueprint §4 / §7 / §12): E08 and E09 are CONTIGUOUS in the original
// 42-effect sequence (right after E04/E05/E06/E07 of `usePlayRoomCtx`, immediately before E10/E11
// of `usePlayRoomCtx`). Because they are adjacent, this hook is called exactly ONCE at the E08
// source position (between the `usePlayRoomCtx` "reset" and "partic" slots), and both effects are
// declared inside that single call so the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";

export function usePlayAiRoomGuard(deps) {
  const {
    aiModeRef,
    aiMode,
    currentRoom,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    setPaired
  } = deps;

  useEffect(() => {
    aiModeRef.current = aiMode;
  }, [aiMode]);

  useEffect(() => {
    if (aiMode === "none") return;
    if (!currentRoom) return;
    setCurrentRoom(null);
    setIsParticipant(false);
    setSpectating(false);
    setPaired(false);
  }, [aiMode, currentRoom]);
}
