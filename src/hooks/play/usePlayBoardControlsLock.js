// Play board-controls-lock effects (extracted from src/pages/play.jsx).
//
// Owns two CONTIGUOUS effects:
//   E43 — the `boardControlsLockedRef` mirror (`boardControlsLockedRef.current = boardControlsLocked`; deps `[boardControlsLocked]`).
//   E44 — the `listenBoardControlsLock` subscription to `boardControlsLocks/{uid}` (deps `[user?.uid]`), seeding both
//         `boardControlsLockedRef.current` and `setBoardControlsLocked` from the server value, with a `try/catch`
//         `unsub()` cleanup; when `!user?.uid` it force-clears the lock locally and returns early.
//
// Effect-order contract: E43 and E44 are CONTIGUOUS and are the FINAL two effects of the Play 42-effect sequence
// (right after E41/E42 of `usePlayUndoLock`). Because they are contiguous, this hook is called exactly ONCE at the
// E43 source position (after `usePlayUndoLock`, with no following hook) and both effects are declared inside that single
// call in the same relative order, so the effect sequence is byte-identical.
//
// `boardControlsLockedRef`, `boardControlsLocked` and `setBoardControlsLocked` are owned by `play.jsx` and passed in via `deps`;
// `listenBoardControlsLock` is imported directly here. All effect bodies, dep arrays and closure captures are
// relocated byte-for-byte. No runtime behavior is changed.
//
// FAIL-OPEN: listener error → `false` (never traps the student with board controls disabled).
import { useEffect } from "react";
import { listenBoardControlsLock } from "../../services/firebase";

export function usePlayBoardControlsLock(deps) {
  const { boardControlsLockedRef, boardControlsLocked, setBoardControlsLocked, user } = deps;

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
