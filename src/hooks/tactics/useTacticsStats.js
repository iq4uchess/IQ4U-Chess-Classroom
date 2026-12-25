import { useRef, useState } from "react";
import { updateLiveBoard, updateProfilePuzzleStats } from "../../services/firebase";
import { recordTacticsReviewCall } from "../../services/playTrainingService.js";

// Tactics page — session/lifetime puzzle counters and the stats writer (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H3 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§8/§9), called third in the effect-free order
// §12: Identity → Board → Stats → Queue → Session → Mirror.
//
// OWNS NO EFFECTS. E01/E02 (the counter ref mirrors) stay in tactics.jsx until phase K1, E11
// (lifetime seed) until K6, and E18/E19 (stats emit) until K13. Registering zero effects here
// means the 22-effect inventory and its order (§10/§12) are provably untouched by this phase.
//
// OWNS (state, §8): puzzlesCount, incorrectCount, lastRating.
// OWNS (refs, §9): puzzlesCountRef, incorrectCountRef, lifetimeSolvedRef, lifetimeIncorrectRef.
// OWNS (functions): setPuzzlesCountSafe, setIncorrectCountSafe, syncPuzzleStats.
//
// CALL-POSITION CONSTRAINT (important): this hook must be called ABOVE E01/E02, because those
// two effects read `puzzlesCountRef`/`incorrectCountRef`. But `syncPuzzleStats` also reads
// `queueRef`, `queueIndexRef` and `currentPuzzle`, all of which are owned by useTacticsQueue
// (H4), which §12 fixes AFTER this hook. Passing them as ordinary arguments would therefore
// evaluate a `const` in its temporal dead zone and throw at hook-call time.
//
// They are consequently supplied through `getQueueRefs`, a thin arrow created at the call site
// that is only invoked from INSIDE `syncPuzzleStats` — i.e. at call time, long after render,
// exactly when the original inline closure read the very same bindings. This is the same
// deferral technique used for `getQueueApi` in H2. The single added destructuring line is
// additive; the `balance` expression and the `nextRating` expression that reads `currentPuzzle`
// are preserved byte-for-byte, so no behavior is rewritten (§0: relocate, do not rewrite).
//
// OTHER CROSS-HOOK ARGUMENTS: `user` (identity, H1) and `getMirrorRefs` (mirror, H6 — supplies
// `suppressLiveWriteRef`, the `liveBoards/{uid}` write guard). §12 fixes Mirror AFTER this hook,
// so the ref arrives through the same call-time accessor pattern as `getQueueRefs`; it resolves
// to the identical ref object, so the write guard is unchanged.
//
// FIREBASE CONTRACT (§13/§18 — unchanged, consumed by Admin `useAdminWatch` and
// `tests/bugs/live-puzzle-stats.spec.js`): `syncPuzzleStats` still writes
// `liveBoards/{uid}` with exactly `{page:"tactics", puzzlesCount, incorrectCount, rating,
// balance}` and `profiles/{uid}/puzzleStats` with exactly
// `{solved, incorrect, rating, balance}` — same paths, same key names, same `.catch(() => {})`
// swallowing, and the live write still happens only when `!suppressLiveWriteRef.current` while
// the profile write is unconditional. No new service layer is introduced (§13).
//
// The session counters (puzzlesCount/incorrectCount) and the lifetime accumulators
// (lifetimeSolvedRef/lifetimeIncorrectRef) remain deliberately independent, so a new tactic
// session resetting the session counters does not disturb the lifetime record — the original
// comment is preserved below.
export function useTacticsStats({
  user,
  getMirrorRefs,
  getQueueRefs
}) {
  const [puzzlesCount, setPuzzlesCount] = useState(0);
  const [incorrectCount, setIncorrectCount] = useState(0);
  const [lastRating, setLastRating] = useState("");
  const puzzlesCountRef = useRef(0);
  const incorrectCountRef = useRef(0);
  // Lifetime accumulators written to profiles/{uid}/puzzleStats. These are
  // independent of the per-session counters above so the lifetime record is
  // preserved when a new tactic session resets the session counters.
  const lifetimeSolvedRef = useRef(0);
  const lifetimeIncorrectRef = useRef(0);
  const puzzleWrongAttemptsRef = useRef(0);

  const setPuzzlesCountSafe = (updater) => {
    setPuzzlesCount((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      puzzlesCountRef.current = next;
      return next;
    });
  };

  const setIncorrectCountSafe = (updater) => {
    setIncorrectCount((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      incorrectCountRef.current = next;
      return next;
    });
  };

  const syncPuzzleStats = ({ solved, incorrect, rating } = {}) => {
    const { queueRef, queueIndexRef, currentPuzzle } = getQueueRefs();
    const { suppressLiveWriteRef } = getMirrorRefs();
    if (!user?.uid) return;

    const nextSolved = typeof solved === "number" ? solved : puzzlesCountRef.current;
    const nextIncorrect = typeof incorrect === "number" ? incorrect : incorrectCountRef.current;
    const nextRating = typeof rating === "string" ? rating : lastRating || (currentPuzzle?.rating || "");
    const balance = Math.max(0, (queueRef.current?.length || 0) - (queueIndexRef.current || 0));

    if (!suppressLiveWriteRef.current) {
      updateLiveBoard(user.uid, {
        page: "tactics",
        puzzlesCount: nextSolved,
        incorrectCount: nextIncorrect,
        rating: nextRating,
        balance
      }).catch(() => {});
    }

    updateProfilePuzzleStats(user.uid, {
      solved: lifetimeSolvedRef.current,
      incorrect: lifetimeIncorrectRef.current,
      rating: nextRating,
      balance
    }).catch(() => {});
  };

  const recordTacticsAttemptReview = ({
    puzzle,
    moves = [],
    result = "solved",
    solvedDelta = 0,
    incorrectDelta = 0
  } = {}) => {
    if (!user?.uid || !puzzle?.fen) {
      puzzleWrongAttemptsRef.current = 0;
      return;
    }
    const incorrectAttempts = puzzleWrongAttemptsRef.current;
    puzzleWrongAttemptsRef.current = 0;
    const attemptId = `tac_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const moveUcis = (Array.isArray(moves) ? moves : [])
      .map((m) => (typeof m === "string" ? m : `${m?.from || ""}${m?.to || ""}${m?.promotion || ""}`))
      .filter(Boolean);
    const puzzleId = String(puzzle.id || puzzle.PuzzleId || puzzle.puzzleId || puzzle.fen).slice(0, 128);
    recordTacticsReviewCall({
      attemptId,
      puzzleId,
      rating: puzzle.rating ?? null,
      startingFen: puzzle.fen,
      moves: moveUcis,
      result,
      incorrectAttempts,
      solvedDelta,
      incorrectDelta
    }).catch(() => {});
  };

  return {
    puzzlesCount,
    setPuzzlesCount,
    incorrectCount,
    setIncorrectCount,
    lastRating,
    setLastRating,
    puzzlesCountRef,
    incorrectCountRef,
    lifetimeSolvedRef,
    lifetimeIncorrectRef,
    puzzleWrongAttemptsRef,
    setPuzzlesCountSafe,
    setIncorrectCountSafe,
    syncPuzzleStats,
    recordTacticsAttemptReview
  };
}
