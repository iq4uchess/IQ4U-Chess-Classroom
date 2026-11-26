import { useEffect } from "react";

// Tactics page — E08/E09/E10: student→admin live-board push (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K5 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the fifth Stage-4 phase. Not flagged in the §21
// risk table: the three effects are thin, share one guard shape, and delegate every write to
// `pushLiveBoard` (owned by useTacticsBoard, H2), which is NOT moved by this phase.
//
// OWNS (effects, §10 — one contiguous run, relative order preserved):
//   E08 — mount push of the current FEN. Deps `[user?.uid]`. No cleanup.
//   E09 — 5s `setInterval` heartbeat re-pushing the current FEN. Deps `[user?.uid]`.
//         Cleanup: `clearInterval(tick)`.
//   E10 — push on puzzle/set/move changes.
//         Deps `[currentPuzzle, selectedSet, moveIndex, user?.uid]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 5
// — "after mirror state" — i.e. immediately after `useTacticsBoardInit` (K4, E05-E07) and before
// the lifetime-seed effect (E11, still inline until K6). E08/E09/E10 therefore remain the 8th,
// 9th and 10th effects of the 22-effect sequence, in that order, with unchanged dependency
// arrays and unchanged cleanup.
//
// ORDER COUPLING (why this must stay directly after the board-init run): all three effects read
// `chessRef.current`, which E05 assigns during the same initial commit. E05 runs first, so on
// mount `chessRef.current` is already populated and E08's `if (!chess ...) return` guard does not
// short-circuit. Hoisting this hook above K4 would make the mount push silently dead. The
// relative position is preserved exactly.
//
// RESTORE GUARD (preserved verbatim in all three effects):
//   `if (restoredPayloadRef.current && !sessionRestoredRef.current) return;`
// While a restore payload is pending, no live-board write happens, so the admin never sees the
// pre-restore board flash. E20 (session restore, K14) clears `restoredPayloadRef` and sets
// `sessionRestoredRef`, then pushes once itself. Note the asymmetry preserved here: E08/E09/E10
// depend on `user?.uid` only (plus E10's puzzle deps) and NOT on `sessionRestored` state, so
// after a restore E08/E09 do not re-run — recovery relies on E10 and on E20's own push. That is
// existing behavior and is NOT "fixed" here (§0).
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - E09's `5000` interval is an inline literal, not `AUTO_MOVE_DELAY_MS` or a named constant;
//     §14 does not list a heartbeat constant, so it is relocated as a literal.
//   - E08 and E10 have byte-identical bodies and differ only in their dependency arrays. They are
//     deliberately kept as two separate effects: merging them would change both the effect count
//     (22 is the invariant) and the re-run pattern.
//   - E09 re-reads `chessRef.current` inside the interval callback, while E08/E10 read it once at
//     effect time. Preserved as written.
//   - E09 checks `!user?.uid` but not `chessRef.current` at effect time (the null check is inside
//     the tick). Preserved as written.
//
// PRESERVED DEFECTS (§22): none originate here. `pushLiveBoard` itself (H2) carries the
// `suppressLiveWriteRef` suppression and the payload shape consumed by Admin `useAdminWatch`
// (§18); this phase does not touch it.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook, so all are passed
// directly by value:
//   identity (H1): user
//   board    (H2): chessRef, pushLiveBoard
//   queue    (H4): currentPuzzle, selectedSet, moveIndex  (dependency values only)
//   session  (H5): restoredPayloadRef, sessionRestoredRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsLiveBoardPush({
  user,
  chessRef,
  pushLiveBoard,
  restoredPayloadRef,
  sessionRestoredRef,
  currentPuzzle,
  selectedSet,
  moveIndex
}) {
  // E08 — push the current position once the student session is identified.
  useEffect(() => {
    const chess = chessRef.current;
    if (!chess || !user?.uid) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    pushLiveBoard(chess.fen());
  }, [user?.uid]);

  // E09 — 5s heartbeat so the Admin view never goes stale.
  useEffect(() => {
    if (!user?.uid) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    const tick = setInterval(() => {
      const chess = chessRef.current;
      if (!chess) return;
      pushLiveBoard(chess.fen());
    }, 5000);
    return () => clearInterval(tick);
  }, [user?.uid]);

  // E10 — push whenever the puzzle, the set or the move pointer changes.
  useEffect(() => {
    const chess = chessRef.current;
    if (!chess || !user?.uid) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    pushLiveBoard(chess.fen());
  }, [currentPuzzle, selectedSet, moveIndex, user?.uid]);
}
