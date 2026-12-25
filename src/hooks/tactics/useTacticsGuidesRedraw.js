import { useEffect } from "react";

// Tactics page — E15: mirror the guides toggle into the ref and repaint the board (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K10 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the tenth Stage-4 phase. Not flagged in the §21
// risk table: a small, synchronous, self-contained board update with no Firebase or engine
// involvement.
//
// OWNS (effect, §10):
//   E15 — `showGuidesRef.current = !!showGuides`, then `set({ movable: { showDests } })`,
//         `state.dom.bounds.clear()` and `redrawAll()` on the Chessground instance.
//         Deps `[showGuides]`. No cleanup.
//
// WHAT IT DOES: "Guide Lines" is the student-facing toggle that shows/hides legal-move
// destination dots. Chessground needs both the option change (`movable.showDests`) and a forced
// repaint (bounds clear + `redrawAll`) for the dots to appear/disappear immediately.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 10
// — "after board state — 2nd" — i.e. immediately after `useTacticsAdminBoardListener` (K9, E14)
// and before the auto-load effect (E16, still inline until K11). E15 therefore remains the 15th
// effect of the 22-effect sequence, with the same dependency array and no cleanup.
//
// WHY THE REF MIRROR EXISTS (do NOT drop it): `showGuidesRef` is read inside the E05 Chessground
// construction (`showDests: !!showGuidesRef.current`, K4) and by `updateGround` (H2) — both of
// which run outside React's render scope or from mount-time closures, where the `showGuides`
// STATE value would be stale. The ref is the live value; the state drives the re-render. E15 is
// what keeps the two in sync, and it is the ONLY writer of `showGuidesRef`.
//
// ORDER COUPLING: because this effect runs after E05 (K4) on the initial commit, the mount-time
// Chessground already read `showGuidesRef.current` before E15 first assigns it. On a fresh mount
// the ref's initial value is therefore what the board is built with, and E15 merely re-asserts
// it. That is existing behavior and the relative position is preserved exactly.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The whole board-update block is wrapped in a bare `try {} catch {}`, so any Chessground
//     failure is silently swallowed and the guides toggle appears to do nothing. Preserved.
//   - `showGuidesRef.current` is assigned BEFORE the `if (!groundRef.current) return;` bail, so
//     the ref stays correct even when the board is not mounted yet — the ordering of those two
//     statements is load-bearing and must not be swapped.
//   - `!!showGuides` is re-coerced three times rather than being hoisted into a local. Preserved
//     as written.
//   - Optional chaining on `state?.dom?.bounds?.clear?.()` and `redrawAll?.()` guards against
//     partially-initialized Chessground internals. Preserved.
//   - This effect does NOT re-run on `boardSize`; E06 (K4) owns the resize repaint separately.
//
// PRESERVED DEFECTS (§22): none originate here.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   board (H2): showGuides, showGuidesRef, groundRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsGuidesRedraw({
  showGuides,
  showGuidesRef,
  groundRef
}) {
  useEffect(() => {
    showGuidesRef.current = !!showGuides;
    if (!groundRef.current) return;
    try {
      groundRef.current.set({ movable: { showDests: !!showGuides } });
      groundRef.current.state?.dom?.bounds?.clear?.();
      groundRef.current.redrawAll?.();
    } catch {}
  }, [showGuides]);
}
