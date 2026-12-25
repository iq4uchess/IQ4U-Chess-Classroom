import { useEffect } from "react";
import { TACTICS_STORAGE_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — E03: the one-shot localStorage restore-payload read (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K2 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the second Stage-4 phase.
//
// OWNS (effect, §10):
//   E03 — read `TACTICS_STORAGE_KEY`, seed `restoredPayloadRef`, then seed the individual
//         set/theme/filter/orientation/counter/drawing states. Deps `[]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 2
// — "after session state" — i.e. immediately after `useTacticsCounterMirrors` (K1, E01+E02) and
// before `useTacticsPuzzleSets` (K3, E04). E03 therefore stays the 3rd effect of the 22-effect
// sequence, with its empty dependency array (mount-only) and no cleanup, exactly as before.
//
// WHAT THIS EFFECT IS FOR (and why its ORDER matters — do not move it): E03 is the FIRST half of
// the two-stage session restore. It runs mount-only and does two distinct things:
//   1. It publishes `restoredPayloadRef.current = payload`. That ref is the gate read by E08,
//      E09, E10, E14 and E20 (`if (restoredPayloadRef.current && !sessionRestoredRef.current)
//      return;`), so a restore in progress SUPPRESSES the live-board push and the admin listener
//      until E20 completes the restore. Because E03 is the 3rd effect and those are all later in
//      the sequence, the gate is always set before its first reader runs. Relocating this effect
//      into a hook called at the same source position preserves that guarantee; calling the hook
//      any lower would break it.
//   2. It seeds `selectedSet` LAST (`setSelectedSet(payload.selectedSet)`), after theme/rating,
//      because `selectedSet` is what triggers the E13 CSV load and, in turn, E20. The statement
//      order inside the effect is therefore load-bearing and is preserved byte-for-byte.
// The `if (sessionRestoredRef.current) return;` guard at the top makes the effect a no-op under
// StrictMode's double-invoke once a restore has already been completed.
//
// The bare `catch {}` around `JSON.parse` is preserved: a corrupt localStorage entry silently
// yields no restore rather than throwing (§0 — relocate, do not rewrite).
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). Every value is already in
// scope at the call site because §12 fixes all six effect-free hooks ABOVE this hook, so all are
// passed directly by value; no deferral accessor is needed:
//   session (H5): sessionRestoredRef, restoredPayloadRef
//   queue   (H4): setSelectedTheme, setMinRating, setMinRatingAuto, setSelectedSet
//   board   (H2): setOrientation, setDrawings
//   stats   (H3): setPuzzlesCount, setIncorrectCount, setLastRating
//   page:   setSessionStarted
// The plain (non-"Safe") counter setters are used deliberately — that is what the original wrote.
// The ref reconciliation for them is done by E01/E02 (K1), so the refs still converge exactly as
// before.
//
// `TACTICS_STORAGE_KEY` is imported here from the constants module (§14) rather than passed, so
// this hook reads the identical key the page read.
//
// OWNS NO STATE and NO REFS.
//
// PRESERVED DEFECTS (§22): none apply to this run. B7 (the restore-aware `setSelectedSet("")`
// branch) lives in E04/K3, not here, and is untouched.
export function useTacticsRestorePayload({
  sessionRestoredRef,
  restoredPayloadRef,
  setSelectedTheme,
  setMinRating,
  setMinRatingAuto,
  setOrientation,
  setPuzzlesCount,
  setIncorrectCount,
  setLastRating,
  setDrawings,
  setSelectedSet,
  setSessionStarted
}) {
  // E03 — mount-only restore-payload read.
  useEffect(() => {
    if (sessionRestoredRef.current) return;
    let payload = null;
    try {
      const raw = localStorage.getItem(TACTICS_STORAGE_KEY);
      if (raw) payload = JSON.parse(raw);
    } catch {}
    if (!payload || !payload.selectedSet) return;

    restoredPayloadRef.current = payload;
    if (typeof payload.sessionStarted === "boolean") setSessionStarted(payload.sessionStarted);
    if (typeof payload.selectedTheme === "string") setSelectedTheme(payload.selectedTheme);
    if (typeof payload.minRating === "string") setMinRating(payload.minRating);
    if (typeof payload.minRatingAuto === "boolean") setMinRatingAuto(payload.minRatingAuto);
    if (payload.orientation === "white" || payload.orientation === "black") setOrientation(payload.orientation);
    if (typeof payload.puzzlesCount === "number") setPuzzlesCount(payload.puzzlesCount);
    if (typeof payload.incorrectCount === "number") setIncorrectCount(payload.incorrectCount);
    if (typeof payload.lastRating === "string") setLastRating(payload.lastRating);
    if (Array.isArray(payload.drawings)) setDrawings(payload.drawings);
    setSelectedSet(payload.selectedSet);
  }, []);
}
