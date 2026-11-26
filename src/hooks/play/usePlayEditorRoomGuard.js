// Play editor-room guard effect (extracted from src/pages/play.jsx in refactor phase E7).
//
// Owns a single effect: E15 (when a room is joined, force `editorMode` off — `if (currentRoom)
// { setEditorMode(false); }`, deps `[currentRoom]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E15 is a single, isolated effect in the
// original 42-effect sequence (right after E12/E13/E14 of `usePlayRefMirrors`, immediately before
// E16 of `usePlayParticipantCheck`). Because it stands alone, this hook is called exactly ONCE at
// the E15 source position (right after `usePlayRefMirrors`, before E16) and the effect is declared
// inside that call so the 42-effect sequence is byte-identical (Global Behavior Preservation Rule
// §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";

export function usePlayEditorRoomGuard(deps) {
  const { currentRoom, setEditorMode } = deps;

  useEffect(() => {
    if (currentRoom) {
      setEditorMode(false);
    }
  }, [currentRoom]);
}
