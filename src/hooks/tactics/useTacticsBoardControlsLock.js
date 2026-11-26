// Tactics page — board-controls-lock effects (extracted from src/pages/tactics.jsx).
//
// OWNS (effects, §10 — one contiguous run, relative order preserved):
//   E23 — `boardControlsLockedRef.current = boardControlsLocked` ref mirror. Deps `[boardControlsLocked]`. No cleanup.
//   E24 — `listenBoardControlsLock(user.uid, cb)` syncing `boardControlsLocks/{uid}` into both the ref and the
//         state; signed-out branch resets to false. Deps `[user?.uid]`.
//         Cleanup: `try { unsub?.(); } catch {}`.
//
// EFFECT-SLOT CONTRACT: called from the orchestrator at slot 16 — "after mirror state — 5th" — i.e. immediately after
// `useTacticsAnswerLock` (K15, E21/E22) and immediately before the page's `return`. E23 and E24 therefore remain the
// 23rd and 24th effects, closing out the sequence with unchanged deps and cleanup.
//
// BOARD CONTROLS LOCK: a coach/admin toggle at `boardControlsLocks/{uid}` that hides board-control UI on both Play
// and Tactics Trainer pages. The state drives visibility of board-management controls while the chessboard remains
// playable. The ref is the value read from outside React's render scope.
//
// FAIL-OPEN BEHAVIOR: `const next = locked === true;` means ONLY a literal `true` locks. Any other value resolves to
// UNLOCKED. The signed-out branch explicitly resets to `false`.
import { useEffect } from "react";
import { listenBoardControlsLock } from "../../services/firebase";

export function useTacticsBoardControlsLock({
  user,
  boardControlsLocked,
  setBoardControlsLocked,
  boardControlsLockedRef
}) {
  // Board Controls Lock (admin controlled, synced via boardControlsLocks/{uid}).
  useEffect(() => {
    boardControlsLockedRef.current = boardControlsLocked;
  }, [boardControlsLocked]);

  useEffect(() => {
    if (!user?.uid) {
      setBoardControlsLocked(false);
      boardControlsLockedRef.current = false;
      return;
    }
    const unsub = listenBoardControlsLock(user.uid, (locked) => {
      const next = locked === true;
      boardControlsLockedRef.current = next;
      setBoardControlsLocked(next);
    });
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [user?.uid]);
}
