import { useEffect } from "react";
import { db } from "../../services/firebase";
import { get, ref } from "firebase/database";

// Tactics page — E11: seed the lifetime puzzle accumulators from the profile (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K6 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the sixth Stage-4 phase. Not flagged in the §21
// risk table: a single one-shot read with a `cancelled` guard and no board/engine interaction.
//
// OWNS (effect, §10):
//   E11 — one-shot `get(ref(db, "profiles/{uid}/puzzleStats"))`; on success writes
//         `lifetimeSolvedRef.current` / `lifetimeIncorrectRef.current`. Deps `[user?.uid]`.
//         Cleanup: sets the local `cancelled = true` flag (the read itself is not abortable).
//
// WHY IT EXISTS (preserved intent, from the original inline comment): the lifetime accumulators
// must survive a session reset, so they are re-seeded from the stored profile record rather than
// starting at 0. Without this, `updateProfilePuzzleStats` (E18/E19) would later overwrite a
// student's all-time history with a fresh session's counts.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 6
// — "after stats state, 2nd" — i.e. immediately after `useTacticsLiveBoardPush` (K5, E08-E10)
// and before the unmount-cleanup effect (E12, still inline until K7). E11 therefore remains the
// 11th effect of the 22-effect sequence, with the same dependency array and the same cleanup.
//
// THIS IS THE ONLY DIRECT RTDB READ ON THE TACTICS PAGE: every other Firebase interaction goes
// through the shared helpers in `src/services/firebase.js` (`updateLiveBoard`, `listenLiveBoard`,
// `updateProfilePuzzleStats`, `listenAnswerLock`). §13 explicitly declines to invent a Tactics
// service layer, so the raw `get`/`ref`/`db` imports are relocated here verbatim rather than
// being wrapped in a new helper — wrapping would change the module surface and is out of scope.
// After this phase, `db`, `get` and `ref` are no longer imported by `tactics.jsx` (E11 was their
// only consumer there).
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The read is fire-and-forget with `.catch(() => {})`: a permission or network failure leaves
//     both accumulators at their current in-memory values (0 on a fresh mount), and E18/E19 may
//     then write those zeros over the stored profile totals. That is existing behavior and is NOT
//     corrected here (§0). See the observation logged for this phase.
//   - The `cancelled` flag guards only the `.then` body; the request itself still completes.
//   - Values are accepted only when `typeof v.solved/v.incorrect === "number"`, so a malformed or
//     string-typed record silently leaves the accumulator untouched. Preserved as written.
//   - `snap.exists()` short-circuits before `snap.val()`, and `|| {}` still defends against a
//     null payload. Both preserved.
//   - This effect writes refs ONLY — it never calls a setter, so it triggers no re-render and can
//     land after the first `updateProfilePuzzleStats` write without React noticing.
//
// PRESERVED DEFECTS (§22): none originate here.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook, so all are passed
// directly by value:
//   identity (H1): user
//   stats    (H3): lifetimeSolvedRef, lifetimeIncorrectRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsLifetimeSeed({
  user,
  lifetimeSolvedRef,
  lifetimeIncorrectRef
}) {
  // Seed the lifetime accumulators from the existing profile record so a
  // session reset never wipes a student's all-time puzzle history.
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    get(ref(db, `profiles/${user.uid}/puzzleStats`))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const v = snap.val() || {};
        if (typeof v.solved === "number") lifetimeSolvedRef.current = v.solved;
        if (typeof v.incorrect === "number") lifetimeIncorrectRef.current = v.incorrect;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);
}
