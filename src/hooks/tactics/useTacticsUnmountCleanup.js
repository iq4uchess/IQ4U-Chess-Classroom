import { useEffect } from "react";
import { updateLiveBoard } from "../../services/firebase";

// Tactics page — E12: clear the live board when leaving Tactics (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K7 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the seventh Stage-4 phase. Not flagged in the
// §21 risk table, but it is the phase that carries preserved defect B5 (§22) — see below.
//
// OWNS (effect, §10):
//   E12 — cleanup-only effect: the setup body does nothing; the returned teardown writes the
//         zeroing payload to `liveBoards/{uid}`. Deps `[user?.uid]`. Cleanup: the write itself.
//
// WHY IT EXISTS (preserved intent, from the original inline comment): when the student leaves the
// Tactics page the Admin must stop showing stale puzzle stats, so the live session row is zeroed.
// Lifetime profile stats (`profiles/{uid}/puzzleStats`) are deliberately NOT touched here.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 7
// — "after mirror state — 2nd" — i.e. immediately after `useTacticsLifetimeSeed` (K6, E11) and
// before the CSV-load effect (E13, still inline until K8). E12 therefore remains the 12th effect
// of the 22-effect sequence with the same dependency array and the same cleanup.
//
// CLEANUP-TIMING CONTRACT (why the slot still matters for a teardown-only effect): React runs
// cleanups in the same order the effects were declared, so E12's teardown fires AFTER E05's
// `clearTimeout` (K4) and AFTER E09's `clearInterval` (K5), and BEFORE E14's `listenLiveBoard`
// unsubscribe (E14 is still inline) and before E22's `listenAnswerLock` unsubscribe. That means
// the heartbeat is already stopped when the zeroing write is issued, so no 5s tick can re-populate
// the row afterwards. Moving this hook up or down the call list would change that interleaving.
// Because deps are `[user?.uid]`, the teardown ALSO runs on every uid change, not only on unmount
// — the zeroing write is issued against the OLD uid at that point (the closure's `user`), which is
// the existing behavior and is preserved.
//
// PRESERVED DEFECTS (§22, byte-for-byte — NOT fixed):
//   B5 — the payload writes `page: "play"` instead of `page: "tactics"` (copy-paste from the Play
//        page). Admin watch auto-detects `page === "tactics"` for puzzle stats, so this write
//        mislabels the cleared board as a Play session. This is the defining quirk of this effect
//        and it is relocated EXACTLY as written. Do NOT "correct" the string to "tactics": that
//        would change what Admin observes after a student leaves Tactics, which is a behavioral
//        change and is out of scope per §0. Recorded in §22; follow-up belongs in BUG-HISTORY.md.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The `if (!user?.uid) return;` guard lives INSIDE the teardown, not in the setup body, so the
//     effect is always registered and only the write is conditional. Preserved as written.
//   - Double error suppression: a synchronous `try {} catch {}` wraps the call AND `.catch(() => {})`
//     swallows the rejection. A failed cleanup write is therefore completely silent.
//   - The payload zeroes `puzzlesCount`/`incorrectCount`/`balance` and blanks `rating`, but does
//     NOT clear `fen`, `drawings` or `source`; those keys are left at their last-pushed values on
//     the live row. Preserved as written.
//   - `updateLiveBoard` is a merge/update (not a set), so unlisted keys survive by design.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). In scope at the call site
// because §12 fixes the six effect-free hooks above this hook:
//   identity (H1): user
//
// OWNS NO STATE and NO REFS.
export function useTacticsUnmountCleanup({ user }) {
  // Cleanup on leaving the Tactics page: clear the live session so the Admin
  // stops showing stale puzzle stats. Lifetime profile stats are untouched.
  useEffect(() => {
    return () => {
      if (!user?.uid) return;
      try {
        updateLiveBoard(user.uid, {
          page: "play",
          fen: null,
          drawings: null,
          source: null,
          lastMove: null,
          puzzlesCount: 0,
          incorrectCount: 0,
          rating: "",
          balance: 0
        }).catch(() => {});
      } catch {}
    };
  }, [user?.uid]);
}
