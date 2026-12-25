import { Chess } from "chess.js";
import { useEffect, useState } from "react";
import { useTacticsIdentity } from "../hooks/tactics/useTacticsIdentity.js";
import { useTacticsBoard } from "../hooks/tactics/useTacticsBoard.js";
import { useTacticsStats } from "../hooks/tactics/useTacticsStats.js";
import { useTacticsQueue } from "../hooks/tactics/useTacticsQueue.js";
import { useTacticsSession } from "../hooks/tactics/useTacticsSession.js";
import { useTacticsMirror } from "../hooks/tactics/useTacticsMirror.js";
import { useTacticsCounterMirrors } from "../hooks/tactics/useTacticsCounterMirrors.js";
import { useTacticsRestorePayload } from "../hooks/tactics/useTacticsRestorePayload.js";
import { useTacticsPuzzleSets } from "../hooks/tactics/useTacticsPuzzleSets.js";
import { useTacticsBoardInit } from "../hooks/tactics/useTacticsBoardInit.js";
import { useTacticsLiveBoardPush } from "../hooks/tactics/useTacticsLiveBoardPush.js";
import { useTacticsLifetimeSeed } from "../hooks/tactics/useTacticsLifetimeSeed.js";
import { useTacticsUnmountCleanup } from "../hooks/tactics/useTacticsUnmountCleanup.js";
import { useTacticsCsvLoad } from "../hooks/tactics/useTacticsCsvLoad.js";
import { useTacticsAdminBoardListener } from "../hooks/tactics/useTacticsAdminBoardListener.js";
import { useTacticsGuidesRedraw } from "../hooks/tactics/useTacticsGuidesRedraw.js";
import { useTacticsAutoLoad } from "../hooks/tactics/useTacticsAutoLoad.js";
import { useTacticsPersist } from "../hooks/tactics/useTacticsPersist.js";
import { useTacticsStatsEmit } from "../hooks/tactics/useTacticsStatsEmit.js";
import { useTacticsSessionRestore } from "../hooks/tactics/useTacticsSessionRestore.js";
import { useTacticsAnswerLock } from "../hooks/tactics/useTacticsAnswerLock.js";
import { useTacticsBoardControlsLock } from "../hooks/tactics/useTacticsBoardControlsLock.js";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";
import { validatePuzzleMove } from "../components/tactics/PuzzleValidator.js";
import TacticsLayout from "../components/tactics/TacticsLayout.jsx";
import "./styles/play.css";
import "./styles/tactics.css";
import { LICHESS_KEY, AUTO_MOVE_DELAY_MS } from "../constants/tacticsConstants.js";

const PUZZLE_CSV_URLS = import.meta.glob("../assets/tactics/*.csv", {
  query: "?url",
  import: "default",
  eager: true
});
const PUZZLE_SOURCES = Object.fromEntries(
  Object.entries(PUZZLE_CSV_URLS).map(([path, url]) => [
    path,
    async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to load puzzle set (${response.status})`);
      return response.text();
    }
  ])
);

export default function Tactics() {
  const { user, navigate } = useTacticsIdentity();

  const [sessionStarted, setSessionStarted] = useState(false);
  const [engineError, setEngineError] = useState("");

  // Mirror refs/state (phase H6) are owned by useTacticsMirror, which §12 fixes LAST in the
  // effect-free order — see its call below, just above E03. The three hooks that need
  // `suppressLiveWriteRef`/`answerLockedRef` are called ahead of it and therefore receive the
  // call-time `getMirrorRefs` accessor instead of the ref objects.
  const getMirrorRefs = () => ({ liveBoardUnsubRef, suppressLiveWriteRef, answerLockedRef, boardControlsLockedRef });

  // Session/lifetime puzzle counters + the stats writer (phase H3).
  // Called HERE — above E01/E02, which read `puzzlesCountRef`/`incorrectCountRef` — so those
  // two effects keep their original source positions as the 1st and 2nd effects of the page.
  // `queueRef`/`queueIndexRef`/`currentPuzzle` belong to useTacticsQueue, which §12 fixes after
  // this hook, so they are handed over through `getQueueRefs`, which `syncPuzzleStats` invokes
  // at call time (after render), reading the same bindings the original inline closure read.
  // The hook registers no effect, so the 22-effect order is unchanged.
  const {
    puzzlesCount, setPuzzlesCount,
    incorrectCount, setIncorrectCount,
    lastRating, setLastRating,
    puzzlesCountRef, incorrectCountRef, lifetimeSolvedRef, lifetimeIncorrectRef, puzzleWrongAttemptsRef,
    setPuzzlesCountSafe, setIncorrectCountSafe, syncPuzzleStats, recordTacticsAttemptReview
  } = useTacticsStats({
    user,
    getMirrorRefs,
    getQueueRefs: () => ({ queueRef, queueIndexRef, currentPuzzle })
  });

  // E01, E02 — session-counter ref mirrors (phase K1). §12 slot 1: "after stats state".
  // Called at the exact source position the two inline effects occupied, so they remain the 1st
  // and 2nd effects of the 22-effect sequence with unchanged deps and no cleanup.
  useTacticsCounterMirrors({
    puzzlesCount,
    puzzlesCountRef,
    incorrectCount,
    incorrectCountRef
  });

  // Board/engine state, refs and board-manipulation functions (phase H2).
  // Called before useTacticsQueue per the §12 effect-free order, so the queue-owned
  // `movesRef`/`formatRef`/`moveIndexRef`/`setMoveIndex` arrive through `getQueueApi`, which
  // `applyMoveToken`/`performAutoMove` invoke at call time (after render). Likewise
  // `finishPuzzle`/`completePlayerMove` are wrapped in arrows because they are declared further
  // down this body. The hook registers no effect, so the 22-effect order is unchanged.
  const {
    boardRef, chessRef, groundRef, tacticsEngineRef, autoTimerRef, redoRef, drawingsRef,
    lastMoveRef, showGuidesRef,
    boardSize, setBoardSize,
    promotionRequest, setPromotionRequest,
    orientation, setOrientation,
    showSettings, setShowSettings,
    showGuides, setShowGuides,
    drawings, setDrawings,
    updateGround, applyMoveToken, pushLiveBoard, scheduleAutoMove, performAutoMove,
    handlePromotionChoice, cancelPromotion, handleFlip, handleUndo, handleRedo, handleResize
  } = useTacticsBoard({
    user,
    getMirrorRefs,
    getQueueApi: () => ({ movesRef, formatRef, moveIndexRef, setMoveIndex }),
    finishPuzzle: () => finishPuzzle(),
    completePlayerMove: (orig, dest, promotion, expectedMove) =>
      completePlayerMove(orig, dest, promotion, expectedMove)
  });

  // Puzzle set/theme/queue state + the puzzle-flow functions (phase H4).
  // Called after Board and Stats per the §12 effect-free order and BEFORE the first effect that
  // reads its return values (E03 uses setSelectedTheme/setMinRating/setMinRatingAuto/
  // setSelectedSet), so every identifier is in scope at its original use site. PUZZLE_SOURCES
  // stays at page module scope (§14) and is passed in. The hook registers no effect, so the
  // 22-effect order is unchanged.
  const {
    puzzleSets, setPuzzleSets,
    selectedSet, setSelectedSet,
    themes, setThemes,
    selectedTheme, setSelectedTheme,
    isSetLoading, setIsSetLoading,
    puzzles, setPuzzles,
    queue, setQueue,
    queueIndex, setQueueIndex,
    currentPuzzle, setCurrentPuzzle,
    currentMoves, setCurrentMoves,
    currentFormat, setCurrentFormat,
    moveIndex, setMoveIndex,
    minRating, setMinRating,
    minRatingAuto, setMinRatingAuto,
    movesRef, formatRef, moveIndexRef, queueRef, queueIndexRef, currentPuzzleRef,
    puzzleSetOptions, combinedPuzzleSets,
    shuffleArray, loadSelectedSetData, loadPuzzle, loadNextPuzzle, handleLoad: queueHandleLoad,
    handleNext, handlePrevious, handleResign, handleShowAnswer
  } = useTacticsQueue({
    PUZZLE_SOURCES,
    chessRef,
    groundRef,
    autoTimerRef,
    drawingsRef,
    redoRef,
    updateGround,
    pushLiveBoard,
    scheduleAutoMove,
    setPuzzlesCount,
    puzzlesCountRef,
    setIncorrectCount,
    incorrectCountRef,
    setLastRating,
    setPuzzlesCountSafe,
    setIncorrectCountSafe,
    lifetimeSolvedRef,
    lifetimeIncorrectRef,
    syncPuzzleStats,
    recordTacticsAttemptReview,
    puzzleWrongAttemptsRef,
    getSessionRefs: () => ({ restoredPayloadRef, sessionRestoredRef }),
    getMirrorRefs
  });

  // Wrapped handleLoad: marks the session as started once the student loads a tactic set.
  const handleLoad = async () => {
    setSessionStarted(true);
    await queueHandleLoad();
  };

  // Session-restore refs/state + the stale-restore abandoner (phase H5).
  // Called AFTER useTacticsQueue per the §12 effect-free order (Queue → Session → Mirror) and
  // BEFORE the first effect that reads its values (E03 reads `restoredPayloadRef`/`sessionRestoredRef`).
  // The hook registers no effect, so the 22-effect order is unchanged. `handleLoad` is passed
  // directly because Queue (H4) is called ahead of this hook, so it is already in scope.
  const {
    restoredPayloadRef,
    sessionRestoredRef,
    ignoreNextAdminEventRef,
    autoLoadSignatureRef,
    pendingAutoLoadRef,
    sessionRestored,
    setSessionRestored,
    abandonStaleRestore
  } = useTacticsSession({
    handleLoad
  });

  // liveBoard/answerLock mirror refs + answerLocked state (phase H6).
  // Called LAST of the six effect-free hooks per the §12 order (Identity → Board → Stats →
  // Queue → Session → Mirror) and still ABOVE E03, the first effect of the remaining page body,
  // so every in-page effect (E05, E08-E10, E12, E14, E18, E21, E22) reads the same bindings from
  // the same source position as before. Stats/Board/Queue are called earlier, so they reach
  // these refs through the `getMirrorRefs` accessor declared at the top of this body. The hook
  // registers no effect, so the 22-effect order is unchanged.
  const {
    liveBoardUnsubRef,
    suppressLiveWriteRef,
    answerLockedRef,
    boardControlsLockedRef,
    answerLocked,
    setAnswerLocked,
    boardControlsLocked,
    setBoardControlsLocked
  } = useTacticsMirror();

  // E03 — mount-only localStorage restore-payload read (phase K2). §12 slot 2: "after session
  // state". Called at the exact source position the inline effect occupied, so E03 remains the
  // 3rd effect of the 22-effect sequence and still publishes `restoredPayloadRef` before its
  // first reader (E08) runs.
  useTacticsRestorePayload({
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
  });

  // E04 — publish puzzle-set options + restore-aware initial set (phase K3). §12 slot 3: "after
  // queue state". Called at the exact source position the inline effect occupied, so E04 remains
  // the 4th effect of the 22-effect sequence and still runs directly AFTER E03, which is what
  // makes its `restoredPayloadRef` branch reachable on mount. The `[puzzleSetOptions]` dependency
  // (while the body reads `combinedPuzzleSets`) is preserved verbatim per §0.
  useTacticsPuzzleSets({
    setPuzzleSets,
    setSelectedSet,
    combinedPuzzleSets,
    puzzleSetOptions,
    restoredPayloadRef
  });

  // E05, E06, E07 — Chessground/chess.js mount, board-size redraw and engine lifecycle
  // (phase K4). §12 slot 4: "after board state". Called at the exact source position the three
  // inline effects occupied, so they remain the 5th, 6th and 7th effects of the 22-effect
  // sequence with unchanged deps and cleanup. `handlePlayerMove` is declared further down this
  // body, so it is passed as a wrapper arrow; React captures the mount-render wrapper, which
  // closes over the mount-render `handlePlayerMove` exactly as the inline `events.move` handler
  // did (this deliberately preserves defect B3, the stale-closure Flip).
  useTacticsBoardInit({
    user,
    boardRef,
    chessRef,
    groundRef,
    tacticsEngineRef,
    autoTimerRef,
    drawingsRef,
    showGuidesRef,
    setDrawings,
    suppressLiveWriteRef,
    boardSize,
    handlePlayerMove: (orig, dest) => handlePlayerMove(orig, dest),
    onEngineError: (error) => {
      const detail = error?.message || "Stockfish could not initialize.";
      setEngineError(error?.name === "StockfishMemoryAllocationError"
        ? "The Tactics engine could not allocate browser memory. Engine-validated moves are paused and are not counted as wrong."
        : `The Tactics engine is unavailable (${detail}). Engine-validated moves are paused and are not counted as wrong.`);
    }
  });

  // E08, E09, E10 — student→admin live-board push: mount push, 5s heartbeat and
  // puzzle/set/move push (phase K5). §12 slot 5: "after mirror state". Called at the exact source
  // position the three inline effects occupied, so they remain the 8th, 9th and 10th effects of
  // the 22-effect sequence with unchanged deps and cleanup. Kept directly BELOW the board-init
  // run because all three read `chessRef.current`, which E05 assigns on the same commit.
  useTacticsLiveBoardPush({
    user,
    chessRef,
    pushLiveBoard,
    restoredPayloadRef,
    sessionRestoredRef,
    currentPuzzle,
    selectedSet,
    moveIndex
  });

  // E11 — seed the lifetime puzzle accumulators from `profiles/{uid}/puzzleStats` (phase K6).
  // §12 slot 6: "after stats state — 2nd". Called at the exact source position the inline effect
  // occupied, so E11 remains the 11th effect of the 22-effect sequence with unchanged deps and
  // cleanup. The hook now owns the page's only direct RTDB read (`db`/`get`/`ref`), which is why
  // those imports left this file.
  useTacticsLifetimeSeed({
    user,
    lifetimeSolvedRef,
    lifetimeIncorrectRef
  });

  // E12 — zero the live board when leaving Tactics (phase K7). §12 slot 7: "after mirror state —
  // 2nd". Called at the exact source position the inline effect occupied, so E12 remains the 12th
  // effect of the 22-effect sequence with unchanged deps. Position also fixes cleanup order:
  // React tears down in declaration order, so this write happens after E05's clearTimeout and
  // E09's clearInterval (heartbeat already stopped) and before the E14/E22 listener unsubscribes.
  // Carries preserved defect B5 (`page: "play"`) verbatim — see the hook header.
  useTacticsUnmountCleanup({ user });

  // E13 — load/parse/filter the selected puzzle CSV (phase K8). §12 slot 8: "after queue state —
  // 2nd". Called at the exact source position the inline effect occupied, so E13 remains the 13th
  // effect of the 22-effect sequence with unchanged deps and cleanup. PUZZLE_SOURCES stays at this
  // module's scope per §14 (the `import.meta.glob` must be evaluated at page-import time) and is
  // passed in. Carries preserved defect B1 and its unreachable lichess loader — see the hook header.
  useTacticsCsvLoad({
    PUZZLE_SOURCES,
    selectedSet,
    selectedTheme,
    autoLoadSignatureRef,
    setPuzzles,
    setIsSetLoading,
    setQueue,
    queueRef,
    queueIndexRef,
    setQueueIndex,
    setCurrentPuzzle,
    currentPuzzleRef,
    setCurrentMoves,
    movesRef,
    setMoveIndex,
    moveIndexRef,
    autoTimerRef,
    setThemes,
    minRating,
    minRatingAuto,
    setMinRating,
    setMinRatingAuto
  });


  // E14 — inbound admin board push listener (phase K9, High risk). §12 slot 9: "after mirror
  // state — 3rd". Called at the exact source position the inline effect occupied, so E14 remains
  // the 14th effect of the 22-effect sequence with unchanged deps and unsubscribe cleanup. It
  // owns the three re-entrancy guards (source==="admin", the one-shot ignoreNextAdminEventRef,
  // and the suppressLiveWriteRef try/finally) — see the hook header. `updateGround` is passed in
  // from useTacticsBoard unchanged, so defect B3 continues to surface through this path verbatim.
  useTacticsAdminBoardListener({
    user,
    chessRef,
    groundRef,
    drawingsRef,
    updateGround,
    restoredPayloadRef,
    sessionRestoredRef,
    ignoreNextAdminEventRef,
    sessionRestored,
    liveBoardUnsubRef,
    suppressLiveWriteRef
  });

  // E15 — guides toggle: mirror into `showGuidesRef` and repaint the board (phase K10). §12 slot
  // 10: "after board state — 2nd". Called at the exact source position the inline effect occupied,
  // so E15 remains the 15th effect of the 22-effect sequence with unchanged deps and no cleanup.
  // This is the only writer of `showGuidesRef`, which E05 and `updateGround` read from outside
  // React's render scope.
  useTacticsGuidesRedraw({
    showGuides,
    showGuidesRef,
    groundRef
  });

  const finishPuzzle = () => {
    setPuzzlesCountSafe((c) => c + 1);
    lifetimeSolvedRef.current += 1;
    const rating = currentPuzzle?.rating || "";
    setLastRating(rating);
    syncPuzzleStats({ solved: puzzlesCountRef.current, incorrect: incorrectCountRef.current, rating });
    recordTacticsAttemptReview?.({
      puzzle: currentPuzzleRef.current || currentPuzzle,
      moves: chessRef.current?.history?.({ verbose: true }) || [],
      result: "solved",
      solvedDelta: 1,
      incorrectDelta: 0
    });
    clearTimeout(autoTimerRef.current);
    setTimeout(() => {
      loadNextPuzzle();
    }, AUTO_MOVE_DELAY_MS);
  };

  const handlePlayerMove = async (orig, dest) => {
    const chess = chessRef.current;
    if (!chess) return;
    if (moveIndexRef.current % 2 === 0) {
      updateGround(false);
      return;
    }
    const expected = movesRef.current[moveIndexRef.current];
    if (!expected) {
      updateGround(true);
      return;
    }

    let expectedMove = null;
    if (formatRef.current === "uci") {
      const from = expected.slice(0, 2);
      const to = expected.slice(2, 4);
      const promotion = expected.length >= 5 ? expected[4] : undefined;
      expectedMove = { from, to, promotion };
    } else {
      const clone = new Chess();
      try {
        clone.load(chess.fen());
      } catch {
        updateGround(true);
        return;
      }
      const parsed = clone.move(expected);
      if (!parsed) {
        updateGround(true);
        return;
      }
      expectedMove = {
        from: parsed.from,
        to: parsed.to,
        promotion: parsed.promotion
      };
    }

    // A pawn reaching the last rank requires a promotion choice. Do NOT
    // auto-select the promotion piece from the puzzle solution. Instead, show
    // the standard promotion dialog and wait for the user to choose.
    const legalMoves = chess.moves({ square: orig, verbose: true });
    const needsPromotion = legalMoves.some((m) => m.to === dest && m.promotion);
    if (needsPromotion) {
      setPromotionRequest({
        orig,
        dest,
        expectedMove,
        color: chess.turn() === "w" ? "white" : "black"
      });
      // Chessground has already rendered the drop. Keep the canonical chess.js
      // position visible while the student chooses a promotion piece.
      updateGround(false);
      return;
    }

    await completePlayerMove(orig, dest, expectedMove.promotion, expectedMove);
  };

  const completePlayerMove = async (orig, dest, promotion, expectedMove) => {
    const chess = chessRef.current;
    if (!chess) return;
    const currentFen = chess.fen();
    const candidate = new Chess();
    try {
      candidate.load(currentFen);
    } catch {
      updateGround(true);
      return;
    }
    const candidateMove = candidate.move({
      from: orig,
      to: dest,
      promotion
    });
    if (!candidateMove) {
      updateGround(true);
      return;
    }

    // Chessground optimistically moves the piece before emitting events.move.
    // Restore the canonical position and disable moves while asynchronous
    // alternative-move validation runs. The live chess model stays untouched.
    updateGround(false);
    let result;
    try {
      result = await validatePuzzleMove({
        game: chess,
        expectedMove,
        studentMove: {
          from: orig,
          to: dest,
          promotion
        },
        currentFen,
        engine: tacticsEngineRef.current
      });
    } catch {
      updateGround(true);
      return;
    }

    if (result.reason === "engine_unavailable") {
      const detail = result.error?.message || "Stockfish analysis failed.";
      setEngineError(result.error?.name === "StockfishMemoryAllocationError"
        ? "The Tactics engine could not allocate browser memory. This move was not counted as wrong."
        : `The Tactics engine is unavailable (${detail}). This move was not counted as wrong.`);
      updateGround(true);
      return;
    }

    if (!result.accepted) {
      setIncorrectCountSafe((c) => c + 1);
      lifetimeIncorrectRef.current += 1;
      if (puzzleWrongAttemptsRef) puzzleWrongAttemptsRef.current += 1;
      syncPuzzleStats({ solved: puzzlesCountRef.current, incorrect: incorrectCountRef.current, rating: currentPuzzle?.rating || "" });
      updateGround(true);
      return;
    }

    // Commit to the real game only after the validator accepts the move.
    const attempted = chess.move({ from: orig, to: dest, promotion });
    if (!attempted) {
      updateGround(true);
      return;
    }

    redoRef.current = [];
    if (groundRef.current) {
      groundRef.current.set({ lastMove: [attempted.from, attempted.to] });
    }
    const nextIndex = moveIndexRef.current + 1;
    setMoveIndex(nextIndex);
    moveIndexRef.current = nextIndex;
    updateGround(false);
    pushLiveBoard(chess.fen(), [attempted.from, attempted.to]);
    if (nextIndex < movesRef.current.length) {
      if (nextIndex % 2 === 0) {
        scheduleAutoMove();
      } else {
        updateGround(true);
      }
    } else {
      finishPuzzle();
    }
  };

  // E16 — debounced auto-load after a set/theme/rating change (phase K11, Med risk). §12 slot 11:
  // "after queue state — 3rd". Called at the exact source position the inline effect occupied, so
  // E16 remains the 16th effect of the 22-effect sequence with unchanged deps and clearTimeout
  // cleanup. Part of the E13 ⇄ E16 ⇄ E20 interlock: E13 clears the dedup signature, E16 waits for
  // `isSetLoading` to settle, and E20 suppresses the load via `pendingAutoLoadRef` after a
  // successful restore — see the hook header.
  useTacticsAutoLoad({
    selectedSet,
    selectedTheme,
    minRating,
    puzzles,
    isSetLoading,
    handleLoad,
    restoredPayloadRef,
    sessionRestoredRef,
    pendingAutoLoadRef,
    autoLoadSignatureRef
  });

  // E17 — persist the live session to localStorage (phase K12). §12 slot 12: "after session state
  // — 2nd". Called at the exact source position the inline effect occupied, so E17 remains the
  // 17th effect of the 22-effect sequence with its 15-entry dep array and no cleanup. The payload
  // shape is a contract shared with E03 (reader) and E20 (applier); the deps watch state while the
  // payload reads the matching refs — both preserved deliberately. See the hook header.
  useTacticsPersist({
    selectedSet,
    selectedTheme,
    queue,
    queueRef,
    queueIndex,
    queueIndexRef,
    currentPuzzle,
    currentPuzzleRef,
    currentMoves,
    currentFormat,
    moveIndex,
    moveIndexRef,
    chessRef,
    orientation,
    puzzlesCount,
    incorrectCount,
    lastRating,
    minRating,
    minRatingAuto,
    drawings,
    sessionStarted
  });

  // E18, E19 — broadcast session stats to `liveBoards/{uid}` and lifetime stats to
  // `profiles/{uid}/puzzleStats` (phase K13, Med risk). §12 slot 13: "after stats state — 3rd".
  // Called at the exact source position the two inline effects occupied, so they remain the 18th
  // and 19th effects of the 22-effect sequence with unchanged deps and no cleanup. Both payload
  // shapes are consumed by Admin `useAdminWatch` (§18) and are preserved exactly — see the hook
  // header for the session-vs-lifetime distinction.
  useTacticsStatsEmit({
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
  });

  // E20 - rebuild the previous session from the saved payload (phase K14, High risk). Section 12
  // slot 14: "after session state - 3rd". Called at the exact source position the inline effect
  // occupied, so E20 remains the 20th effect of the 22-effect sequence with unchanged deps and no
  // cleanup. Owns the "stale restore must never block init" rule (abandonStaleRestore) and the
  // five closing latches, including `ignoreNextAdminEventRef` (stops E14 re-applying the restore
  // echo) and `pendingAutoLoadRef = false` (stops E16 overwriting the restore) - see hook header.
  useTacticsSessionRestore({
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
  });

  // E21, E22 - Answer Lock ref mirror + `answerLocks/{uid}` subscription (phase K15). Section 12
  // slot 15: "after mirror state - 4th". Called at the exact source position the two inline
  // effects occupied, so they remain the 21st and 22nd effects of the 22-effect sequence with
  // unchanged deps and cleanup. Fail-open coercion (`locked === true`) and preserved defect B2
  // (the "ANSWER LOCK =" debug log) are relocated verbatim - see the hook header.
  useTacticsAnswerLock({
    user,
    answerLocked,
    setAnswerLocked,
    answerLockedRef
  });

  // E23, E24 - Board Controls Lock ref mirror + `boardControlsLocks/{uid}` subscription.
  // Section 12 slot 16: "after mirror state - 5th". Called immediately after useTacticsAnswerLock
  // so E23/E24 remain the 23rd and 24th effects with unchanged deps and cleanup. Fail-open
  // coercion (`locked === true`) and signed-out → false are preserved verbatim.
  useTacticsBoardControlsLock({
    user,
    boardControlsLocked,
    setBoardControlsLocked,
    boardControlsLockedRef
  });

  // Close the settings popover when Board Controls Lock turns ON, and keep it closed
  // while locked (the settings gear is hidden, but this guards any alternate reopen path).
  useEffect(() => {
    if (boardControlsLocked) {
      setShowSettings(false);
    }
  }, [boardControlsLocked]);

  // Stage 5, F1: the presentational tree is now owned by TacticsLayout (behavior-preserving thin
  // compose — identical DOM/props, no logic). The page is a pure orchestrator: imports + the six
  // effect-free hook calls (dependency order) + the 15 effect-owning hook calls (§12 order) +
  // this render. No state/ref/effect is declared inline.
  usePlayTouchAnnotations({ boardRef, groundRef, drawingsRef, userUid: user?.uid });

  return (
    <TacticsLayout
      user={user}
      navigate={navigate}
      engineError={engineError}
      boardSize={boardSize}
      handleResize={handleResize}
      handleUndo={handleUndo}
      handleRedo={handleRedo}
      handleFlip={handleFlip}
      handlePrevious={handlePrevious}
      handleNext={handleNext}
      handleResign={handleResign}
      answerLocked={answerLocked}
      boardControlsLocked={boardControlsLocked}
      currentPuzzle={currentPuzzle}
      handleShowAnswer={handleShowAnswer}
      setShowSettings={setShowSettings}
      showSettings={showSettings}
      showGuides={showGuides}
      setShowGuides={setShowGuides}
      boardRef={boardRef}
      groundRef={groundRef}
      drawingsRef={drawingsRef}
      setDrawings={setDrawings}
      suppressLiveWriteRef={suppressLiveWriteRef}
      selectedSet={selectedSet}
      puzzleSets={puzzleSets}
      setSelectedSet={setSelectedSet}
      LICHESS_KEY={LICHESS_KEY}
      selectedTheme={selectedTheme}
      setSelectedTheme={setSelectedTheme}
      themes={themes}
      minRating={minRating}
      setMinRating={setMinRating}
      setMinRatingAuto={setMinRatingAuto}
      puzzlesCount={puzzlesCount}
      incorrectCount={incorrectCount}
      queue={queue}
      queueIndex={queueIndex}
      pendingAutoLoadRef={pendingAutoLoadRef}
      promotionRequest={promotionRequest}
      cancelPromotion={cancelPromotion}
      handlePromotionChoice={handlePromotionChoice}
    />
  );
}
