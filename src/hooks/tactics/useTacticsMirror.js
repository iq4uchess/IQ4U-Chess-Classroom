import { useRef, useState } from "react";

// Tactics page — liveBoard/answerLock mirror state and refs (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H6 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§8/§9), the SIXTH and LAST effect-free hook,
// closing Stage 3 of the §12 order: Identity → Board → Stats → Queue → Session → Mirror.
//
// OWNS NO EFFECTS. Every effect that touches these values stays in tactics.jsx until its
// K-stage: E08/E09/E10 (live-board push) → K5, E12 (unmount cleanup) → K7, E14 (admin board
// listener) → K9, E18 (stats emit) → K13, E21/E22 (answer lock) → K15. Registering zero effects
// here keeps the 22-effect inventory and its relative order (§10/§12) provably untouched by this
// phase.
//
// OWNS (state, §8): answerLocked, boardControlsLocked.
// OWNS (refs, §9): answerLockedRef, boardControlsLockedRef, liveBoardUnsubRef, suppressLiveWriteRef.
//
// CALL-POSITION / DEPENDENCY-INVERSION NOTE (the one thing that matters in this phase):
// these three refs and the `answerLocked` state used to be declared at the very TOP of the page
// body, above every other hook call, because Stats (H3), Board (H2) and Queue (H4) receive
// `suppressLiveWriteRef` / `answerLockedRef` as arguments. §12 nevertheless fixes Mirror LAST in
// the effect-free order, so this hook is now called after useTacticsSession — still ABOVE the
// first effect that reads any of these values (E03 at the top of the remaining page body), so
// every in-page effect keeps reading the identical bindings from the identical source position.
//
// The three earlier hooks therefore can no longer be handed the refs by value (that would
// dereference a `const` in its temporal dead zone at hook-call time). They receive the
// call-site accessor `getMirrorRefs` instead — the same deferral technique already used for
// `getQueueApi` (H2), `getQueueRefs` (H3) and `getSessionRefs` (H4). `getMirrorRefs` is invoked
// only from INSIDE `pushLiveBoard` / `syncPuzzleStats` / `handleShowAnswer`, i.e. at call time
// after render, so each reads exactly the same ref OBJECT the original inline declaration
// produced. Ref identity is stable for the component's lifetime, so the guard semantics
// (`suppressLiveWriteRef.current` short-circuits, `answerLockedRef.current` answer gate) are
// byte-for-byte unchanged.
//
// FAIL-OPEN CONTRACT (AI-RULES Hard DO #5, `answerLocks/{uid}`): the lock still defaults to
// `false` for both the state and the ref, so a missing/failed lock read can never trap a
// student. Initial values preserved exactly: liveBoardUnsubRef null, suppressLiveWriteRef false,
// answerLockedRef false, answerLocked false.
//
// PRESERVED DEFECTS (§22, byte-for-byte — none fixed):
//   B2 — the answer-lock debug logs stay where they are: `console.log("ANSWER LOCK =", locked)`
//        in E22 (still in the page this phase), `console.log("HANDLE ANSWER", …)` in H4's
//        `handleShowAnswer`, and `console.log("BUTTON DISABLED =", answerLocked)` inside
//        TacticsBoard. None are removed.
//   B5 — the E12 unmount write of `page:"play"` is untouched (still in the page until K7).
export function useTacticsMirror() {
  const liveBoardUnsubRef = useRef(null);
  const suppressLiveWriteRef = useRef(false);
  const answerLockedRef = useRef(false);
  const boardControlsLockedRef = useRef(false);

  const [answerLocked, setAnswerLocked] = useState(false);
  const [boardControlsLocked, setBoardControlsLocked] = useState(false);

  return {
    liveBoardUnsubRef,
    suppressLiveWriteRef,
    answerLockedRef,
    boardControlsLockedRef,
    answerLocked,
    setAnswerLocked,
    boardControlsLocked,
    setBoardControlsLocked
  };
}
