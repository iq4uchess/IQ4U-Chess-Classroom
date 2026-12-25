import { useEffect } from "react";
import { listenAnswerLock } from "../../services/firebase";

// Tactics page — E21/E22: Answer Lock mirror + admin-controlled subscription (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K15 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the FIFTEENTH and FINAL Stage-4 phase. Not
// flagged in the §21 risk table, but it carries defect B2 (§22) and it touches a
// student-protection rule (see the fail-open note below).
//
// OWNS (effects, §10 — one contiguous run, relative order preserved):
//   E21 — `answerLockedRef.current = answerLocked` ref mirror. Deps `[answerLocked]`. No cleanup.
//   E22 — `listenAnswerLock(user.uid, cb)` syncing `answerLocks/{uid}` into both the ref and the
//         state; signed-out branch resets to false. Deps `[user?.uid]`.
//         Cleanup: `try { unsub?.(); } catch {}`.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 15
// — "after mirror state — 4th" — i.e. immediately after `useTacticsSessionRestore` (K14, E20) and
// immediately before the page's `return`. E21 and E22 therefore remain the 21st and 22nd effects
// of the 22-effect sequence, closing it out with unchanged deps and cleanup. With this phase the
// full 22-effect inventory is owned by the 15 effect-owning hooks named in §5/§12.
//
// WHAT ANSWER LOCK IS: a coach/admin toggle at `answerLocks/{uid}` that disables the student's
// "Answer" button so they cannot reveal the solution. The state drives the button's `disabled`
// and its `title="Answer is locked by your coach"`; the ref is the value read from outside React's
// render scope.
//
// WHY BOTH A STATE AND A REF (E21's whole purpose): `answerLocked` STATE re-renders the button,
// while `answerLockedRef` is read by handlers/callbacks that were created in earlier renders (via
// `getMirrorRefs`, H6) and would otherwise see a stale value. E21 is the mirror that keeps them
// in sync; E22 additionally writes BOTH directly inside its callback so the ref is never even one
// render behind when a lock arrives. That belt-and-braces duplication is intentional and preserved.
//
// FAIL-OPEN BEHAVIOR (preserved — AI-RULES Hard DO #5 says a lock must never trap a student):
//   - `const next = locked === true;` means ONLY a literal `true` locks. Any other value —
//     `undefined`, `null`, a missing node, a string, a read failure surfacing as a falsy payload —
//     resolves to UNLOCKED. 
//   - The signed-out branch explicitly resets to `false` rather than leaving the previous lock in
//     place.
//   Both are relocated byte-for-byte; do NOT "tighten" the coercion, as that would convert the
//   fail-open into a fail-closed and could trap a student.
//
// PRESERVED DEFECTS (§22, byte-for-byte — NOT fixed):
//   B2 — `console.log("ANSWER LOCK =", locked)` is a production debug log inside the subscription
//        callback; it fires on every lock event. Preserved verbatim. (Its sibling,
//        `console.log("BUTTON DISABLED =", answerLocked)`, lives mid-JSX in TacticsBoard.jsx from
//        phase U2 and is likewise untouched.) Follow-up belongs in BUG-HISTORY.md, not here.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The signed-out branch calls `setAnswerLocked(false)` unconditionally on every `user?.uid`
//     change to a falsy value, even if it is already false (a harmless redundant state write).
//   - E22 returns its cleanup ONLY on the subscribed path; the signed-out branch returns
//     `undefined`, so there is nothing to tear down there. Preserved as written.
//   - The unsubscribe uses optional call plus `try {} catch {}`, so a throwing/absent unsubscribe
//     is swallowed silently.
//   - E21 mirrors on every `answerLocked` change even though E22's callback already wrote the ref;
//     the redundancy is deliberate (it also covers any non-listener state change).
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   identity (H1): user
//   mirror   (H6): answerLocked, setAnswerLocked, answerLockedRef
//
// OWNS NO STATE and NO REFS.
export function useTacticsAnswerLock({
  user,
  answerLocked,
  setAnswerLocked,
  answerLockedRef
}) {
  // Answer Lock (admin controlled, synced via answerLocks/{uid}).
  useEffect(() => {
    answerLockedRef.current = answerLocked;
  }, [answerLocked]);

  useEffect(() => {
    if (!user?.uid) {
      setAnswerLocked(false);
      answerLockedRef.current = false;
      return;
    }
    const unsub = listenAnswerLock(user.uid, (locked) => {
      console.log("ANSWER LOCK =", locked);
      const next = locked === true;
      answerLockedRef.current = next;
      setAnswerLocked(next);
    });
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [user?.uid]);
}
