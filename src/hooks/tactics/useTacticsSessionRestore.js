import { useEffect } from "react";
import { TACTICS_STORAGE_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — E20: rebuild the previous session from the saved payload (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K14 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the fourteenth Stage-4 phase and the LAST of
// the three **High**-risk phases in §21. Risk drivers per the blueprint: `abandonStaleRestore`
// priority, the requirement that a stale restore must never block initialization, the
// queue/fen/moveIndex rebuild, and `loadPuzzle({ restore: true })`.
//
// OWNS (effect, §10):
//   E20 — read/validate the restore payload, either abandon it or rebuild the session (queue,
//         index, counters, moves, format, puzzle, fen, drawings, moveIndex), then publish and
//         latch the restore. Deps `[selectedSet, puzzles]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 14
// — "after session state — 3rd" — i.e. immediately after `useTacticsStatsEmit` (K13, E18/E19) and
// before the answer-lock run (E21/E22, still inline until K15). E20 therefore remains the 20th
// effect of the 22-effect sequence, with the same dependency array and no cleanup.
//
// WHY IT RUNS ON `[selectedSet, puzzles]`: the payload can only be validated once the CSV for the
// selected set has been parsed (E13/K8 populates `puzzles`). The `sessionRestoredRef` latch makes
// this effectively run-once despite the re-runs that dependency array implies.
//
// THE PAYLOAD READ IS DOUBLE-SOURCED (preserved): it prefers `restoredPayloadRef.current` (seeded
// on mount by E03/K2) and falls back to re-reading `localStorage` directly. The fallback matters
// because E04 (K3) NULLS `restoredPayloadRef` when the restored set is not in the option list
// (defect B7), so without the re-read a recoverable session could be lost.
//
// "STALE RESTORE MUST NEVER BLOCK INIT" — the central safety rule of this effect. Two independent
// validity checks each call `abandonStaleRestore()` and bail:
//   1. `puzzleStillPresent` — the payload's set matches AND its puzzle still exists in the freshly
//      parsed `puzzles` (matched on the composite `${id}::${fen}` key, not on id alone).
//   2. `safeQueue.length` — the saved queue, after filtering to puzzles that still exist, is not
//      empty.
// `abandonStaleRestore` (H5) clears the payload and re-arms `pendingAutoLoadRef`, so E16 (K11)
// takes over and starts a normal session. This is why a stale localStorage entry degrades to a
// fresh load instead of a dead page.
//
// THE COMPLETED-PUZZLE BRANCH (subtle, preserved exactly): if the saved `moveIndex` had reached
// the end of `currentMoves`, the student had finished that puzzle, so the restore ADVANCES to
// `safeQueue[queueIndexRef.current]`, increments the index, and resets `moveIndex` to 0 — it does
// NOT re-present a solved puzzle. Otherwise it restores the exact mid-puzzle position, including
// the saved `fen` (overriding the puzzle's start position), the saved drawings, and the saved
// `moveIndex`. Note the ordering inside the else-branch: `loadPuzzle(restored, { restore: true })`
// runs FIRST and then `chessRef.current?.load(payload.fen)` overwrites the position — reversing
// those two lines would discard the in-progress position.
//
// THE FIVE LATCHES AT THE END (all load-bearing, all preserved in order):
//   `restoredPayloadRef.current = null`      — payload consumed.
//   `sessionRestoredRef.current = true`      — makes this effect a no-op on re-runs.
//   `ignoreNextAdminEventRef.current = true` — one-shot; stops E14 (K9) from applying the echo of
//                                              the `pushLiveBoard` two lines above and clobbering
//                                              the just-restored position.
//   `pendingAutoLoadRef.current = false`     — suppresses E16 so the restore is not immediately
//                                              overwritten by a fresh shuffle.
//   `setSessionRestored(true)`               — STATE, and a dependency of E14, so it re-subscribes
//                                              the admin listener that the restore guard had kept
//                                              disabled.
// Removing or reordering any of these changes which session the student lands in.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - `queueIndexRef` is clamped with `Math.min(..., safeQueue.length)` — i.e. it may legitimately
//     equal `length` (one past the end), which the completed-branch guard then tests against.
//   - `if (!restored) return;` bails AFTER `queueRef`/`setQueue`/`queueIndex` were already
//     written, leaving a partially-applied state and no latch set. Unreachable in practice
//     (`safeQueue[0]` is a guaranteed fallback and `safeQueue.length` was checked), but preserved.
//   - Every payload field is type-guarded individually (`typeof === "string"/"number"/"boolean"`,
//     `Array.isArray`), so a partially corrupt payload restores partially rather than throwing.
//   - Counters are written to BOTH state and ref (`setPuzzlesCount` + `puzzlesCountRef.current`),
//     matching the ref-mirror convention E01/E02 (K1) maintain.
//   - `setLastRating` may be called twice in the completed branch (once from the payload, once
//     from `nextPuzzle.rating`). Preserved.
//   - `pushLiveBoard(chessRef.current?.fen())` can pass `undefined` if the chess instance is
//     missing; the guard lives inside `pushLiveBoard` (H2).
//   - The bare `try {} catch {}` around `JSON.parse` and around `chess.load(payload.fen)` silently
//     ignore corrupt data.
//
// PRESERVED DEFECTS (§22): none originate here, but B7 (K3) is what makes the localStorage
// fallback above necessary, and B3 reaches this path through `updateGround`.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   board   (H2): chessRef, groundRef, drawingsRef, updateGround, pushLiveBoard
//   stats   (H3): setPuzzlesCount, puzzlesCountRef, setIncorrectCount, incorrectCountRef,
//                 setLastRating
//   queue   (H4): selectedSet, puzzles, setQueue, queueRef, setQueueIndex, queueIndexRef,
//                 setCurrentPuzzle, currentPuzzleRef, setCurrentMoves, movesRef, setCurrentFormat,
//                 formatRef, setMoveIndex, moveIndexRef, setMinRating, setMinRatingAuto, loadPuzzle
//   session (H5): restoredPayloadRef, sessionRestoredRef, ignoreNextAdminEventRef,
//                 pendingAutoLoadRef, setSessionRestored, abandonStaleRestore
// `TACTICS_STORAGE_KEY` is imported from the constants module (C1), matching E03 (K2) and E17 (K12).
//
// OWNS NO STATE and NO REFS.
export function useTacticsSessionRestore({
  selectedSet,
  puzzles,
  restoredPayloadRef,
  sessionRestoredRef,
  ignoreNextAdminEventRef,
  pendingAutoLoadRef,
  setSessionRestored,
  abandonStaleRestore,
  queueRef,
  setQueue,
  queueIndexRef,
  setQueueIndex,
  setMinRating,
  setMinRatingAuto,
  setPuzzlesCount,
  puzzlesCountRef,
  setIncorrectCount,
  incorrectCountRef,
  setLastRating,
  setCurrentMoves,
  movesRef,
  setCurrentFormat,
  formatRef,
  loadPuzzle,
  currentPuzzleRef,
  setCurrentPuzzle,
  moveIndexRef,
  setMoveIndex,
  chessRef,
  groundRef,
  drawingsRef,
  updateGround,
  pushLiveBoard
}) {
  useEffect(() => {
    if (!selectedSet || !puzzles.length) return;
    if (sessionRestoredRef.current) return;

    let payload = restoredPayloadRef.current;
    if (!payload) {
      try {
        const raw = localStorage.getItem(TACTICS_STORAGE_KEY);
        if (raw) payload = JSON.parse(raw);
      } catch {}
    }
    // No restore data at all: nothing stale to recover. The normal auto-load
    // path (pendingAutoLoadRef) initializes the session on its own.
    if (!payload) return;

    // A restore payload exists but is invalid for the *current* set — e.g. the
    // stored puzzle/set is no longer present (stale localStorage from a prior
    // session). Such stale state must NEVER block initialization: abandon it
    // and load the selected tactic the usual way so queue/currentPuzzle are
    // initialized normally.
    const setPuzzlesByKey = new Set(puzzles.map((p) => `${p.id}::${p.fen}`));
    const puzzleStillPresent =
      payload.selectedSet === selectedSet &&
      !!payload.puzzle &&
      setPuzzlesByKey.has(`${payload.puzzle.id}::${payload.puzzle.fen}`);
    if (!puzzleStillPresent) {
      abandonStaleRestore();
      return;
    }

    const safeQueue = Array.isArray(payload.queue)
      ? payload.queue.filter((p) => setPuzzlesByKey.has(`${p?.id}::${p?.fen}`))
      : [];
    if (!safeQueue.length) {
      // Set matched and puzzle valid, but the saved queue is empty/garbage.
      abandonStaleRestore();
      return;
    }

    queueRef.current = safeQueue;
    setQueue(safeQueue);

    queueIndexRef.current = Math.max(0, Math.min(payload.queueIndex || 0, safeQueue.length));
    setQueueIndex(queueIndexRef.current);

    const restored =
      safeQueue.find((p) => p.id === payload.puzzle.id && p.fen === payload.puzzle.fen) ||
      safeQueue[0];
    if (!restored) return;

    if (typeof payload.minRating === "string") {
      setMinRating(payload.minRating);
    }
    if (typeof payload.minRatingAuto === "boolean") {
      setMinRatingAuto(payload.minRatingAuto);
    }
    if (typeof payload.puzzlesCount === "number") {
      setPuzzlesCount(payload.puzzlesCount);
      puzzlesCountRef.current = payload.puzzlesCount;
    }
    if (typeof payload.incorrectCount === "number") {
      setIncorrectCount(payload.incorrectCount);
      incorrectCountRef.current = payload.incorrectCount;
    }
    if (typeof payload.lastRating === "string") {
      setLastRating(payload.lastRating);
    }

    if (Array.isArray(payload.currentMoves)) {
      setCurrentMoves(payload.currentMoves);
      movesRef.current = payload.currentMoves;
    }
    if (typeof payload.currentFormat === "string") {
      setCurrentFormat(payload.currentFormat);
      formatRef.current = payload.currentFormat;
    }

    const completed = Array.isArray(payload.currentMoves) &&
      typeof payload.moveIndex === "number" &&
      payload.moveIndex >= payload.currentMoves.length;

    if (completed && queueIndexRef.current < safeQueue.length) {
      const nextPuzzle = safeQueue[queueIndexRef.current];
      queueIndexRef.current += 1;
      setQueueIndex(queueIndexRef.current);
      loadPuzzle(nextPuzzle, { restore: true });
      currentPuzzleRef.current = nextPuzzle;
      setCurrentPuzzle(nextPuzzle);
      setLastRating(nextPuzzle.rating || "");
      moveIndexRef.current = 0;
      setMoveIndex(0);
    } else {
      loadPuzzle(restored, { restore: true });
      if (payload.fen) {
        try {
          chessRef.current?.load(payload.fen);
        } catch {}
      }
      if (Array.isArray(payload.drawings) && groundRef.current) {
        drawingsRef.current = payload.drawings;
        groundRef.current.set({ drawable: { shapes: payload.drawings } });
      }
      if (typeof payload.moveIndex === "number") {
        moveIndexRef.current = payload.moveIndex;
        setMoveIndex(payload.moveIndex);
      }
    }

    updateGround(false);
    pushLiveBoard(chessRef.current?.fen());
    restoredPayloadRef.current = null;
    sessionRestoredRef.current = true;
    ignoreNextAdminEventRef.current = true;
    pendingAutoLoadRef.current = false;
    setSessionRestored(true);
  }, [selectedSet, puzzles]);
}
