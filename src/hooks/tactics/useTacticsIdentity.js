// Tactics page — identity/navigation accessors (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H1 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§11 — the FIRST Stage-3 hook and the top of
// the effect-free call order §12: Identity → Board → Stats → Queue → Session → Mirror).
//
// Relocated unchanged, in the SAME order as the original page body:
//   const { user } = useAuth();      (tactics.jsx, first statement of Tactics())
//   const navigate = useNavigate();  (tactics.jsx, second statement)
// Hook call order inside a component is itself load-bearing for React's hook slots, so
// `useAuth()` MUST stay before `useNavigate()` here. Because this hook is called as the very
// first statement of the orchestrator, the global hook sequence of the page is byte-identical
// to before: `useAuth` slot, then `useNavigate` slot, then everything that followed.
//
// This hook owns NO state, NO ref and NO useEffect — it declares none of the 22 effects, so
// the §10/§12 effect inventory and its relative order are untouched by this phase.
//
// `user` is consumed page-wide (every `user?.uid` dependency array, the Firebase
// `liveBoards/{uid}` / `profiles/{uid}/puzzleStats` / `answerLocks/{uid}` paths, and the
// TacticsHeader email badge); `navigate` is consumed only by the TacticsHeader Back button
// (`navigate("/")`). Both are returned by reference — no memoization is added, matching the
// original inline behavior exactly (`useAuth`/`useNavigate` identity semantics are unchanged).
//
// Mirrors the existing `src/hooks/play/usePlayIdentity.js` convention (same shape, same
// return object) so Play and Tactics stay navigable side-by-side.
import { useAuth } from "../../auth/AuthProvider";
import { useNavigate } from "react-router-dom";

export function useTacticsIdentity() {
  const { user } = useAuth();
  const navigate = useNavigate();
  return { user, navigate };
}
