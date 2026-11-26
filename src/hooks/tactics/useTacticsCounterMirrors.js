import { useEffect } from "react";

// Tactics page — E01 + E02: the session-counter ref mirrors (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K1 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the FIRST effect-owning hook and therefore the
// first Stage-4 phase.
//
// OWNS (effects, §10 — a contiguous run, in this exact order):
//   E01 — `puzzlesCountRef.current = puzzlesCount`   deps `[puzzlesCount]`   no cleanup
//   E02 — `incorrectCountRef.current = incorrectCount` deps `[incorrectCount]` no cleanup
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): this hook is called from the
// orchestrator at slot 1 — "after stats state" — i.e. immediately below the `useTacticsStats`
// (H3) call and ABOVE every other hook call and effect in the page body. Because a custom hook's
// `useEffect` registrations are appended to the component's effect list at the position of the
// hook CALL, E01 and E02 remain the 1st and 2nd effects of the 22-effect sequence, in the same
// relative order, with the same dependency arrays and the same absence of cleanup. Nothing else
// in the sequence shifts.
//
// The two effects are kept as two SEPARATE `useEffect` blocks with their own single-value
// dependency arrays. They are deliberately NOT merged into one effect with
// `[puzzlesCount, incorrectCount]`: merging would change both the effect count (22 → 21) and the
// re-run pattern (each counter would re-run the other's assignment), which §0/§12 forbid.
//
// WHY THESE MIRRORS EXIST (do not "simplify" them away): `puzzlesCountRef`/`incorrectCountRef`
// are read from inside Chessground `events.move` / Firebase `onValue` / timer callbacks — see
// `finishPuzzle` and `completePlayerMove` in the page and `syncPuzzleStats` in H3 — which capture
// mount-time state. The refs are the stale-closure escape hatch (AI-DEBUGGING.md "Stale
// closures"). Note that `setPuzzlesCountSafe`/`setIncorrectCountSafe` (H3) ALSO write these refs
// synchronously inside the state updater; these two effects are the additional post-commit
// reconciliation for the plain `setPuzzlesCount`/`setIncorrectCount` writes (used by E03 and
// E20). That redundancy is original behavior and is preserved.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order): all four values are
// owned by `useTacticsStats` (H3), which §12 fixes immediately BEFORE this hook, so they are in
// scope at the call site and passed directly by value. No deferral accessor is needed.
//
// OWNS NO STATE and NO REFS — it only mirrors values it is given.
//
// PRESERVED DEFECTS (§22): none apply to this run. B1/B2/B3/B5/B6/B7 are untouched by K1.
export function useTacticsCounterMirrors({
  puzzlesCount,
  puzzlesCountRef,
  incorrectCount,
  incorrectCountRef
}) {
  // E01 — mirror the session solved counter into its ref.
  useEffect(() => {
    puzzlesCountRef.current = puzzlesCount;
  }, [puzzlesCount]);

  // E02 — mirror the session incorrect counter into its ref.
  useEffect(() => {
    incorrectCountRef.current = incorrectCount;
  }, [incorrectCount]);
}
