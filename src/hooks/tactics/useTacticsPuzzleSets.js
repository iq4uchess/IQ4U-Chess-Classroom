import { useEffect } from "react";

// Tactics page — E04: publish the puzzle-set option list and pick the initial set (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K3 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the third Stage-4 phase. Rated **Med** risk in
// §21 because of its restore-aware `setSelectedSet` and its interaction with E13/E20.
//
// OWNS (effect, §10):
//   E04 — `setPuzzleSets(combinedPuzzleSets)` + the restore-aware initial `setSelectedSet`.
//         Deps `[puzzleSetOptions]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 3
// — "after queue state" — i.e. immediately after `useTacticsRestorePayload` (K2, E03) and before
// the board-init run (E05, still inline until K4). E04 therefore stays the 4th effect of the
// 22-effect sequence, with the same dependency array and no cleanup.
//
// ORDER COUPLING (why this must stay directly after E03): E04 reads `restoredPayloadRef.current`,
// which E03 populates. Both run on the same initial commit, E03 first, so on mount E04 already
// sees the restored payload and re-asserts `setSelectedSet(payload.selectedSet)`. Moving E04
// above E03 would make the restore branch dead on mount and silently fall into the
// "no restore → setSelectedSet("")" branch. The relative position is preserved exactly.
//
// PRESERVED QUIRK — DEPENDENCY/BODY MISMATCH (do NOT "fix"): the dependency array is
// `[puzzleSetOptions]` while the body reads `combinedPuzzleSets`. Both are `useMemo` values owned
// by useTacticsQueue (H4) and both are stable for the component's lifetime (the underlying
// `import.meta.glob` object never changes), so today the effect runs exactly once and the
// mismatch is inert. It is nevertheless a real inconsistency: if `combinedPuzzleSets` ever gained
// a changing input, this effect would not re-run. Per §0 the dependency array is relocated
// byte-for-byte — it must NOT be "corrected" to `[combinedPuzzleSets]`, since that could change
// the re-run count and therefore behavior.
//
// PRESERVED DEFECTS (§22, byte-for-byte — none fixed):
//   B7 — the restore branch clears `restoredPayloadRef.current` and sets `selectedSet("")` when
//        the restored set is no longer present in the option list, WITHOUT re-triggering the
//        auto-load; it relies on later effects to recover. Relocated verbatim, not fixed.
//        Note also the asymmetry preserved here: the no-restore branch guards the reset with
//        `if (combinedPuzzleSets.length > 0)`, whereas the invalid-restore branch calls
//        `setSelectedSet("")` unconditionally. Preserved as written.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook, so all are passed
// directly by value:
//   queue   (H4): setPuzzleSets, setSelectedSet, combinedPuzzleSets, puzzleSetOptions
//   session (H5): restoredPayloadRef
// `puzzleSetOptions` is passed solely to serve as the dependency value, exactly as before.
//
// OWNS NO STATE and NO REFS.
export function useTacticsPuzzleSets({
  setPuzzleSets,
  setSelectedSet,
  combinedPuzzleSets,
  puzzleSetOptions,
  restoredPayloadRef
}) {
  // E04 — publish the option list, then pick the initial set (restore-aware).
  useEffect(() => {
    setPuzzleSets(combinedPuzzleSets);
    if (!restoredPayloadRef.current) {
      if (combinedPuzzleSets.length > 0) {
        setSelectedSet("");
      }
      return;
    }
    const payload = restoredPayloadRef.current;
    if (!combinedPuzzleSets.some((opt) => opt.path === payload.selectedSet)) {
      restoredPayloadRef.current = null;
      setSelectedSet("");
      return;
    }
    setSelectedSet(payload.selectedSet);
  }, [puzzleSetOptions]);
}
