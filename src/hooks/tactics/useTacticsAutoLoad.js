import { useEffect } from "react";
import { LICHESS_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — E16: debounced automatic puzzle load after a set/theme/rating change
// (effect-owning). Extracted verbatim from src/pages/tactics.jsx (phase K11 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the eleventh Stage-4 phase. Rated **Med** risk
// in §21 because of its signature dedup plus 250ms timer and its interaction with E13/E20
// ordering.
//
// OWNS (effect, §10):
//   E16 — five sequential bail-outs, then a signature dedup, then a 250ms `setTimeout` that
//         stamps the signature, clears `pendingAutoLoadRef` and calls `handleLoad()`.
//         Deps `[selectedSet, selectedTheme, minRating, puzzles, isSetLoading]`.
//         Cleanup: `clearTimeout(timer)`.
//
// WHAT IT DOES: the student never presses a "Load" button in the normal flow — picking a tactic
// set (or changing theme/min-rating) is expected to start a session by itself. This effect is
// that automation: it waits until a set's CSV has finished loading, then fires `handleLoad()`
// once.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 11
// — "after queue state — 3rd" — i.e. immediately after `useTacticsGuidesRedraw` (K10, E15) and
// before the localStorage persist effect (E17, still inline until K12). E16 therefore remains the
// 16th effect of the 22-effect sequence, with the same dependency array and the same cleanup.
//
// THE THREE-WAY INTERLOCK (E13 ⇄ E16 ⇄ E20) — the reason this phase is Med risk:
//   - E13 (CSV load, K8) sets `autoLoadSignatureRef.current = ""` at the top of every set change,
//     which deliberately INVALIDATES the dedup so the new set is allowed to auto-load once.
//   - E16 (here) refuses to run while `isSetLoading` is true, so it always fires AFTER E13 has
//     populated `puzzles`.
//   - E20 (session restore, K14) sets `pendingAutoLoadRef.current = false` when it successfully
//     restores, which SUPPRESSES the auto-load so a restored session is not immediately
//     overwritten by a fresh shuffle. Conversely `abandonStaleRestore` (H5) sets it back to true.
//   Changing the relative order of these three effects, or the value of any of these two refs,
//   changes which session the student ends up in. All preserved exactly.
//
// THE TWO GUARD REFS (distinct roles — do not conflate):
//   - `pendingAutoLoadRef`  : "is an auto-load still wanted?" — a one-shot intent flag, consumed
//                             inside the timer and re-armed by the set picker / abandonStaleRestore.
//   - `autoLoadSignatureRef`: "has THIS exact combination already been auto-loaded?" — dedup
//                             keyed on `${selectedSet}|${selectedTheme}|${minRating}`.
//   Both must be satisfied for a load to happen, and both are written INSIDE the timer callback,
//   not at effect time — see the debounce note below.
//
// THE 250ms DEBOUNCE (preserved exactly): the guards are evaluated synchronously but the state
// mutations and `handleLoad()` happen 250ms later. Because the cleanup clears the timer, a rapid
// change to any dependency cancels the pending load and restarts the delay — this is what stops
// a burst of `minRating` keystrokes from firing many loads. It also means the signature is only
// stamped for the load that actually survives the debounce.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The LICHESS_KEY carve-out `if (selectedSet !== LICHESS_KEY && (!puzzles || puzzles.length
//     === 0)) return;` lets the lichess source through with an EMPTY puzzle list, on the
//     assumption that the auto-load flow fetches it. Because of defect B1 (§22) that fetch never
//     succeeds, so this branch just calls `handleLoad()` against no puzzles. Preserved verbatim.
//   - `minRating` is part of the dedup signature but `minRatingAuto` is not, so an automatic
//     rating-floor change (written by E13) produces a NEW signature and can trigger a second
//     auto-load pass for the same set. Preserved as written.
//   - `puzzles` (an array identity) is a dependency, so any new array from E13 re-runs this
//     effect; the signature dedup is what prevents a duplicate load, not the dependency list.
//   - `handleLoad` is intentionally NOT in the dependency array; the timer calls whichever
//     closure the surviving render captured. Adding it would change the re-run pattern.
//
// PRESERVED DEFECTS (§22, byte-for-byte — NOT fixed):
//   B1 — reachable through the LICHESS_KEY carve-out described above (auto-load proceeds for a
//        source that can never provide puzzles).
//   B7 — the E04 restore branch (K3) can leave `selectedSet` as "" without re-arming the
//        auto-load; this effect's first guard then simply returns. Preserved; recovery still
//        relies on later effects exactly as before.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   queue   (H4): selectedSet, selectedTheme, minRating, puzzles, isSetLoading, handleLoad
//   session (H5): restoredPayloadRef, sessionRestoredRef, pendingAutoLoadRef, autoLoadSignatureRef
// `LICHESS_KEY` is imported from the constants module (C1), matching the other extracted hooks.
//
// OWNS NO STATE and NO REFS.
export function useTacticsAutoLoad({
  selectedSet,
  selectedTheme,
  minRating,
  puzzles,
  isSetLoading,
  handleLoad,
  restoredPayloadRef,
  sessionRestoredRef,
  pendingAutoLoadRef,
  autoLoadSignatureRef
}) {
  useEffect(() => {
    if (!selectedSet || isSetLoading) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    if (!pendingAutoLoadRef.current) return;
    if (selectedSet !== LICHESS_KEY && (!puzzles || puzzles.length === 0)) return;

    const signature = `${selectedSet}|${selectedTheme}|${minRating}`;
    if (autoLoadSignatureRef.current === signature) return;

    const timer = setTimeout(() => {
      autoLoadSignatureRef.current = signature;
      pendingAutoLoadRef.current = false;
      handleLoad();
    }, 250);

    return () => clearTimeout(timer);
  }, [selectedSet, selectedTheme, minRating, puzzles, isSetLoading]);
}
