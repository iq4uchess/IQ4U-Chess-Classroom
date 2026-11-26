// Play room context effects (extracted from src/pages/play.jsx in refactor phase E4).
//
// Owns the room-context ref-mirror / status effects: E04 (currentRoom reset block), E05
// (`userUidRef`), E06 (`roomStatus` → `updateGround`), E07 (`spectatingRef`), E10
// (`isParticipantRef`), E11 (`gameEndedRef`).
//
// Effect-order contract (blueprint §4 / §7 / §12): per §7 `usePlayRoomCtx` is one of only two
// hooks that use the TWO-slot pattern (the other is `usePlaySessionPersist`), because its
// effects are non-adjacent in the original 42-effect sequence — E04/E05/E06/E07 run near the
// top (right after E03), while E10/E11 run after E08/E09 (usePlayAiRoomGuard). `slot: "reset"`
// registers E04/E05/E06/E07 at the E04 source position; `slot: "partic"` registers E10/E11 at
// the E10 source position (right after E09). Because `slot` is a literal constant per call site
// the Rules of Hooks hold and the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// `DEFAULT_CLOCK_MINUTES` is imported from `src/constants/playConstants.js` (as in the original
// source). All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No
// runtime behavior is changed.
import { useEffect } from "react";
import { DEFAULT_CLOCK_MINUTES } from "../../constants/playConstants.js";

export function usePlayRoomCtx(deps) {
  const { slot } = deps;

  if (slot === "reset") {
    useEffect(() => {
      deps.currentRoomRef.current = deps.currentRoom || null;
      deps.roomGameConfigRef.current = null;
      deps.roomGameConfigLoadedRef.current = !deps.currentRoom;
      deps.roomStatusRef.current = deps.currentRoom ? "" : "active";
      deps.boardRevRef.current = 0;
      deps.roomMoveEpochRef.current += 1;
      deps.roomMovePendingRef.current = false;
      deps.promptedActionRef.current = { undo: null, redo: null };
      deps.requesterNameCacheRef.current.clear();
      deps.moveHistoryRef.current = [];
      deps.gameStartFenRef.current = deps.chessRef.current?.fen?.() || null;
      deps.setNotation([]);
      deps.setMoveHistory([]);
      deps.setSelectedMoveIndex(-1);
      deps.setRoomStatus("");
      deps.setClockMinutesInput(String(DEFAULT_CLOCK_MINUTES));
      deps.setClockState(null);
      deps.setClockStartedByUid("");
    }, [deps.currentRoom]);

    useEffect(() => {
      deps.userUidRef.current = deps.user?.uid || null;
    }, [deps.user?.uid]);

    useEffect(() => {
      deps.roomStatusRef.current = deps.roomStatus || (deps.currentRoom ? "" : "active");
      if (deps.currentRoom) deps.updateGround();
    }, [deps.roomStatus, deps.currentRoom]);

    useEffect(() => {
      deps.spectatingRef.current = !!deps.spectating;
    }, [deps.spectating]);
  }

  if (slot === "partic") {
    useEffect(() => {
      deps.isParticipantRef.current = !!deps.isParticipant;
    }, [deps.isParticipant]);

    useEffect(() => {
      deps.gameEndedRef.current = !!deps.gameEnded;
    }, [deps.gameEnded]);
  }
}
