// Play undo-lock effects (extracted from src/pages/play.jsx in refactor phase E20).
//
// Owns two CONTIGUOUS effects:
//   E41 — the `undoLockedRef` mirror (`undoLockedRef.current = undoLocked`; deps `[undoLocked]`).
//   E42 — the `listenUndoLock` subscription to `undoLocks/{uid}` (deps `[user?.uid]`), seeding both
//         `undoLockedRef.current` and `setUndoLocked` from the server value, with a `try/catch`
//         `unsub()` cleanup; when `!user?.uid` it force-clears the lock locally and returns early.
//
// Effect-order contract (blueprint §4 / §7 / §12): E41 and E42 are CONTIGUOUS in the original
// 42-effect sequence and are the FINAL two effects (right after E39/E40 of `usePlayVoiceListener`).
// Because they are contiguous, this hook is called exactly ONCE at the E41 source position (after
// `usePlayVoiceListener`, with no following hook) and both effects are declared inside that single
// call in the same relative order, so the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// `undoLockedRef`, `undoLocked` and `setUndoLocked` are owned by `play.jsx` and passed in via `deps`;
// `listenUndoLock` is imported directly here. All effect bodies, dep arrays and closure captures are
// relocated byte-for-byte. No runtime behavior is changed.
import { useEffect } from "react";
import { listenUndoLock } from "../../services/firebase";

export function usePlayUndoLock(deps) {
  const { undoLockedRef, undoLocked, setUndoLocked, user } = deps;

  useEffect(() => {
    undoLockedRef.current = undoLocked;
  }, [undoLocked]);

  useEffect(() => {
    if (!user?.uid) {
      setUndoLocked(false);
      undoLockedRef.current = false;
      return;
    }
    const unsub = listenUndoLock(user.uid, (locked) => {
      const next = locked === true;
      undoLockedRef.current = next;
      setUndoLocked(next);
    });
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [user?.uid]);
}
