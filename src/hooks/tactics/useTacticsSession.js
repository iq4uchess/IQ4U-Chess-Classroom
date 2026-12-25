import { useRef, useState } from "react";
import { TACTICS_STORAGE_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — session-restore refs/state and the stale-restore abandoner (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H5 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§9), the fifth effect-free hook.
//
// OWNS NO EFFECTS. E03 (restore payload read) moves to useTacticsRestorePayload, E17 (persist)
// to useTacticsPersist and E20 (session restore) to useTacticsSessionRestore — all in the later
// K-stages (§12 slots "after session state"). Registering zero effects here keeps the 22-effect
// inventory and its order (§10/§12) provably untouched by this phase.
//
// OWNS (state, §8): sessionRestored.
// OWNS (refs, §9): restoredPayloadRef, sessionRestoredRef, ignoreNextAdminEventRef,
// autoLoadSignatureRef, pendingAutoLoadRef.
// OWNS (function): abandonStaleRestore.
//
// NOT owned (deliberately left in the page for later phases): the E03/E14/E16/E20 effects that
// read/write these refs, and the answer-lock effects E21/E22 (those consume `answerLockedRef`,
// which belongs to useTacticsMirror / H6). So this hook only *holds* the refs; the effects that
// use them stay in tactics.jsx until their K-stage and read the destructured values below.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order):
//   handleLoad — queue (H4). `abandonStaleRestore` calls it to re-initialize the session the
//                 usual way after discarding a stale payload. H4 is called BEFORE this hook per
//                 the §12 effect-free order, so `handleLoad` is in scope as a direct value here —
//                 no deferral needed. `abandonStaleRestore` itself is only ever invoked from the
//                 E20 effect (after render), so the value it closes over is the current render's,
//                 exactly as the original inline closure did.
//
// `TACTICS_STORAGE_KEY` is imported here (§14: H5 owns it); it is also still imported by the page
// for the E03/E17/E20 effects that remain there this phase.
//
// PRESERVED DEFECTS (§22, byte-for-byte — none fixed):
//   B1 — untouched (queue/lichess concern).
//   B2 — untouched (mirror/console concern); the `console.log("ANSWER LOCK =", …)` in E22 stays
//        in the page.
//   Resign double-count and the full-queue localStorage payload are unrelated to this hook and
//   preserved by H3/H4 respectively.
export function useTacticsSession({ handleLoad }) {
  const restoredPayloadRef = useRef(null);
  const sessionRestoredRef = useRef(false);
  const ignoreNextAdminEventRef = useRef(false);
  const autoLoadSignatureRef = useRef("");
  const pendingAutoLoadRef = useRef(false);
  const [sessionRestored, setSessionRestored] = useState(false);

  // Discard a stale/invalid restore payload and load the selected tactic the usual way so
  // queue/currentPuzzle are initialized normally. Verbatim from tactics.jsx (E20 path).
  const abandonStaleRestore = () => {
    restoredPayloadRef.current = null;
    try { localStorage.removeItem(TACTICS_STORAGE_KEY); } catch {}
    sessionRestoredRef.current = true;
    setSessionRestored(true);
    autoLoadSignatureRef.current = "";
    pendingAutoLoadRef.current = true;
    ignoreNextAdminEventRef.current = true;
    handleLoad();
  };

  return {
    restoredPayloadRef,
    sessionRestoredRef,
    ignoreNextAdminEventRef,
    autoLoadSignatureRef,
    pendingAutoLoadRef,
    sessionRestored,
    setSessionRestored,
    abandonStaleRestore
  };
}
