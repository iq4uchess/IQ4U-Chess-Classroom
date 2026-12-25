import { useEffect } from "react";
import { updateLiveBoard, updateProfilePuzzleStats } from "../../services/firebase";

// Tactics page — E18/E19: broadcast puzzle stats to Admin and to the profile (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K13 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the thirteenth Stage-4 phase. Rated **Med**
// risk in §21 because the two payload shapes written here are consumed by Admin
// (`useAdminWatch`) and asserted by `tests/bugs/live-puzzle-stats.spec.js` — see §18/§20.
//
// OWNS (effects, §10 — one contiguous run, relative order preserved):
//   E18 — build the live-board stats payload and (unless suppressed) `updateLiveBoard`, then
//         ALSO `updateProfilePuzzleStats` with the lifetime accumulators.
//         Deps `[user?.uid, puzzlesCount, incorrectCount, lastRating, queueIndex]`. No cleanup.
//   E19 — `updateProfilePuzzleStats` again with the same lifetime shape, on identity only.
//         Deps `[user?.uid]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 13
// — "after stats state — 3rd" — i.e. immediately after `useTacticsPersist` (K12, E17) and before
// the session-restore effect (E20, still inline until K14). E18 and E19 therefore remain the 18th
// and 19th effects of the 22-effect sequence, in that order, with unchanged deps and no cleanup.
//
// THE TWO PAYLOAD SHAPES ARE CROSS-MODULE CONTRACTS (do NOT reshape — §18/§20):
//   liveBoards/{uid}            : { page: "tactics", puzzlesCount, incorrectCount, rating, balance }
//   profiles/{uid}/puzzleStats  : { solved, incorrect, rating, balance }
// Admin's `useAdminWatch` auto-detects the Tactics page via `page === "tactics"` and renders
// `puzzlesCount`/`incorrectCount`/`rating`/`balance` from the first shape. Note the deliberate
// naming divergence between the two: the live board uses `puzzlesCount`/`incorrectCount` (SESSION
// counters) while the profile uses `solved`/`incorrect` (LIFETIME accumulators). They are not
// interchangeable and must not be unified.
//
// SESSION vs LIFETIME (the key distinction in this hook): E18's live-board payload reports the
// current SESSION (`puzzlesCount`/`incorrectCount` state), whereas BOTH profile writes report
// LIFETIME totals (`lifetimeSolvedRef`/`lifetimeIncorrectRef`, seeded by E11/K6 and incremented
// by `finishPuzzle`/`completePlayerMove`). This is why E12 (K7) can zero the live board on
// unmount without touching the profile.
//
// WHY E19 EXISTS ALONGSIDE E18 (preserved as-is): E19 fires once per identity change and writes
// the same lifetime shape E18 already writes. On mount both run, so the profile is written twice
// in a row with identical content. E19 is effectively a mount-time re-assert. It is NOT merged
// into E18 — that would change both the effect count (22 is the invariant) and the write count.
//
// SUPPRESSION ASYMMETRY (preserved — this is deliberate-looking but worth flagging): only the
// `updateLiveBoard` call is guarded by `suppressLiveWriteRef`. Both `updateProfilePuzzleStats`
// calls run even while an admin push is being applied. Since the profile write is not part of the
// echo loop that the suppression flag exists to break, this does not cause feedback — but the
// asymmetry is real and is relocated exactly as written.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - `balance` is computed identically in three places via
//     `Math.max(0, (queueRef.current?.length || 0) - (queueIndexRef.current || 0))`, never
//     hoisted into a local. Preserved verbatim in all three.
//   - `rating: lastRating || (currentPuzzle?.rating || "")` is likewise repeated three times.
//   - The deps watch STATE (`puzzlesCount`, `incorrectCount`, `queueIndex`) while `balance` reads
//     REFS (`queueRef`/`queueIndexRef`) — the same state-schedules/ref-supplies asymmetry as E17.
//   - E18's profile write is wrapped in BOTH a synchronous `try {} catch {}` and `.catch(() => {})`,
//     while E19's identical call has only `.catch(() => {})` and no `try`. Preserved as written.
//   - `Number(puzzlesCount || 0)` coercion is applied to the live-board counters but NOT to the
//     profile's `solved`/`incorrect` (which come from refs and are already numbers).
//   - Neither effect has cleanup, so an in-flight write is never cancelled on unmount; a late
//     write can land after E12 (K7) has already zeroed the live board.
//
// PRESERVED DEFECTS (§22): none originate here. Note the interaction with the K6 observation: if
// E11's async seed has not resolved yet, the lifetime refs are still 0 and these writes can push
// zeros over a student's stored profile totals. That ordering hazard is pre-existing, was logged
// during K6, and is NOT addressed here.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   identity (H1): user
//   stats    (H3): puzzlesCount, incorrectCount, lastRating, lifetimeSolvedRef, lifetimeIncorrectRef
//   queue    (H4): currentPuzzle, queueIndex, queueRef, queueIndexRef
//   mirror   (H6): suppressLiveWriteRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsStatsEmit({
  user,
  puzzlesCount,
  incorrectCount,
  lastRating,
  currentPuzzle,
  queueIndex,
  queueRef,
  queueIndexRef,
  lifetimeSolvedRef,
  lifetimeIncorrectRef,
  suppressLiveWriteRef
}) {
  // Emit puzzle stats to liveBoard so Admin can observe when toggled
  useEffect(() => {
    if (!user?.uid) return;

    const payload = {
      page: "tactics",
      puzzlesCount: Number(puzzlesCount || 0),
      incorrectCount: Number(incorrectCount || 0),
      rating: lastRating || (currentPuzzle?.rating || ""),
      balance: Math.max(0, (queueRef.current?.length || 0) - (queueIndexRef.current || 0))
    };

    if (!suppressLiveWriteRef.current) {
      updateLiveBoard(user.uid, payload).catch(() => {});
    }

    try {
      updateProfilePuzzleStats(user.uid, {
        solved: lifetimeSolvedRef.current,
        incorrect: lifetimeIncorrectRef.current,
        rating: lastRating || (currentPuzzle?.rating || ""),
        balance: Math.max(0, (queueRef.current?.length || 0) - (queueIndexRef.current || 0))
      }).catch(() => {});
    } catch {}
  }, [user?.uid, puzzlesCount, incorrectCount, lastRating, queueIndex]);

  useEffect(() => {
    if (!user?.uid) return;
    updateProfilePuzzleStats(user.uid, {
      solved: lifetimeSolvedRef.current,
      incorrect: lifetimeIncorrectRef.current,
      rating: lastRating || (currentPuzzle?.rating || ""),
      balance: Math.max(0, (queueRef.current?.length || 0) - (queueIndexRef.current || 0))
    }).catch(() => {});
  }, [user?.uid]);
}
