import { useEffect } from "react";
import { listenLiveBoard } from "../../services/firebase";

// Tactics page — E14: apply admin-pushed board state back to the student (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K9 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the ninth Stage-4 phase and one of the three
// **High**-risk phases in §21: it owns the only inbound `liveBoards/{uid}` subscription, the
// re-entrancy guards that stop an admin push from echoing back as a student write, and an exact
// unsubscribe contract.
//
// OWNS (effect, §10):
//   E14 — `listenLiveBoard(user.uid, cb)` storing the unsubscribe in `liveBoardUnsubRef`; the
//         callback applies `data.fen` and `data.drawings` and calls `updateGround(false)`.
//         Deps `[user?.uid, sessionRestored]`. Cleanup: invoke + null the stored unsubscribe.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 9
// — "after mirror state — 3rd" — i.e. immediately after `useTacticsCsvLoad` (K8, E13) and before
// the guides redraw (E15, still inline until K10). E14 therefore remains the 14th effect of the
// 22-effect sequence, with the same dependency array and the same cleanup.
//
// THE THREE GUARDS (all preserved exactly — this is the heart of the phase):
//   1. `data.source !== "admin"` — the student's own writes echo back through the same RTDB path,
//      so anything not stamped "admin" is ignored. Without it the board would fight itself.
//   2. `ignoreNextAdminEventRef` — a ONE-SHOT skip, consumed (set false) the first time it is
//      seen. E20 (session restore, K14) sets it to true after restoring, so the echo of the
//      restore write does not immediately re-apply and clobber the restored position.
//   3. `suppressLiveWriteRef` — held true for the whole apply block and released in a `finally`.
//      `pushLiveBoard` (H2) and the Chessground `drawable.onChange` (E05) both check this ref, so
//      applying an admin push cannot trigger an outbound write. The `try/finally` guarantees the
//      flag is released even if `updateGround` throws — do NOT convert it to a plain sequence.
//
// SUBSCRIPTION HYGIENE (preserved): the effect body defensively tears down any existing
// subscription (`if (liveBoardUnsubRef.current) { ... }`) BEFORE subscribing again, and the
// cleanup repeats the same teardown. Both are wrapped in `try {} catch {}`. Because the deps
// include `sessionRestored`, this effect re-subscribes once when a restore completes — which is
// exactly how the restore guard below is released.
//
// RESTORE GUARD: `if (restoredPayloadRef.current && !sessionRestoredRef.current) return;` means
// no admin listener exists while a restore is pending, so an admin push cannot race the restore.
// Unlike E08/E09 (K5), this effect DOES depend on `sessionRestored`, so it correctly re-runs and
// subscribes once the restore lands.
//
// CLEANUP-ORDER NOTE: React tears down in declaration order, so this unsubscribe runs AFTER E12's
// zeroing write (K7) — i.e. the listener is still live at the moment the live board is cleared.
// That is existing behavior; the `source !== "admin"` guard is what keeps the page's own cleanup
// write from being applied back to a dying component.
//
// PRESERVED DEFECTS (§22, byte-for-byte — NOT fixed):
//   B3 — the stale-closure Flip surfaces through THIS path. `updateGround` reads the `orientation`
//        state from the render that created it; the copy reachable from the mount-time
//        Chessground wiring is the mount render's. Admin pushes therefore keep re-applying the
//        mount orientation ("white") after the student flips. The `updateGround` used here is
//        passed in from useTacticsBoard (H2) and is NOT modified by this phase.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - `chess.load(data.fen)` is wrapped in its own bare `try {} catch {}`, so an invalid FEN is
//     silently ignored and the subsequent `updateGround(false)` still runs, re-rendering the
//     PREVIOUS position. Preserved as written.
//   - Drawings are applied only when `Array.isArray(data.drawings)`, so a push that clears
//     drawings to `null`/absent leaves the student's existing shapes on the board.
//   - `updateGround(false)` is called unconditionally at the end of the guarded block, even when
//     neither `fen` nor `drawings` were present on the payload.
//   - The unsubscribe is stored on a ref rather than in a local, so the pre-subscribe teardown and
//     the cleanup teardown are deliberately duplicated logic. Preserved.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   identity (H1): user
//   board    (H2): chessRef, groundRef, drawingsRef, updateGround
//   session  (H5): restoredPayloadRef, sessionRestoredRef, ignoreNextAdminEventRef, sessionRestored
//   mirror   (H6): liveBoardUnsubRef, suppressLiveWriteRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsAdminBoardListener({
  user,
  chessRef,
  groundRef,
  drawingsRef,
  updateGround,
  restoredPayloadRef,
  sessionRestoredRef,
  ignoreNextAdminEventRef,
  sessionRestored,
  liveBoardUnsubRef,
  suppressLiveWriteRef
}) {
  useEffect(() => {
    if (!user?.uid) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    if (liveBoardUnsubRef.current) {
      try { liveBoardUnsubRef.current(); } catch {}
      liveBoardUnsubRef.current = null;
    }
    liveBoardUnsubRef.current = listenLiveBoard(user.uid, (data) => {
      if (!data) return;
      if (data.source !== "admin") return;
      if (ignoreNextAdminEventRef.current) {
        ignoreNextAdminEventRef.current = false;
        return;
      }
      const chess = chessRef.current;
      if (!chess) return;
      suppressLiveWriteRef.current = true;
      try {
        if (data.fen) {
          try { chess.load(data.fen); } catch {}
        }
        if (Array.isArray(data.drawings) && groundRef.current) {
          groundRef.current.set({ drawable: { shapes: data.drawings } });
          drawingsRef.current = data.drawings;
        }
        updateGround(false);
      } finally {
        suppressLiveWriteRef.current = false;
      }
    });

    return () => {
      if (liveBoardUnsubRef.current) {
        try { liveBoardUnsubRef.current(); } catch {}
        liveBoardUnsubRef.current = null;
      }
    };
  }, [user?.uid, sessionRestored]);
}
