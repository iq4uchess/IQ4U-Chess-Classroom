import { useMemo, useRef, useState } from "react";
import {
  parseCsv,
  findColumnIndex,
  parseMoves,
  getMoveHintAtIndex,
  getLineIndexForFen
} from "../../components/tactics/puzzleUtils.js";
import { LICHESS_KEY, DEFAULT_FEN } from "../../constants/tacticsConstants.js";

// Tactics page — puzzle set/theme/queue state and the puzzle-flow functions (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H4 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§8/§9), the fourth effect-free hook.
//
// OWNS NO EFFECTS. E04 (puzzle sets) stays in tactics.jsx until K3, E13 (CSV load) until K8,
// E16 (auto-load) until K11 and E20 (session restore) until K14. Registering zero effects here
// keeps the 22-effect inventory and its order (§10/§12) provably untouched by this phase.
//
// OWNS (state, §8): puzzleSets, selectedSet, themes, selectedTheme, isSetLoading, puzzles,
// queue, queueIndex, currentPuzzle, currentMoves, currentFormat, moveIndex, minRating,
// minRatingAuto.
// OWNS (refs, §9): movesRef, formatRef, moveIndexRef, queueRef, queueIndexRef,
// currentPuzzleRef.
// OWNS (memos): puzzleSetOptions, combinedPuzzleSets.
// OWNS (functions): shuffleArray, loadSelectedSetData, loadPuzzle, loadNextPuzzle, handleLoad,
// handleNext, handlePrevious, handleResign, handleShowAnswer.
//
// NOT owned (deliberately left in the page for later phases): finishPuzzle, handlePlayerMove
// and completePlayerMove are not part of H4's scope per §27, so they stay in tactics.jsx and
// reach `loadNextPuzzle`/`loadPuzzle` through the returned values.
//
// PUZZLE_SOURCES is passed in rather than imported: §14 requires the `import.meta.glob` to stay
// at page module scope so it is still evaluated at import time. `puzzleSetOptions` therefore
// receives it as an argument and keeps its `[]` dependency array (the glob is a stable
// module-level object, so the memo still never recomputes — identical to before).
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order):
//   board (H2): chessRef, groundRef, autoTimerRef, drawingsRef, redoRef, updateGround,
//               pushLiveBoard, scheduleAutoMove.
//   stats (H3): setPuzzlesCount, puzzlesCountRef, setIncorrectCount, incorrectCountRef,
//               setLastRating, setPuzzlesCountSafe, setIncorrectCountSafe, lifetimeSolvedRef,
//               lifetimeIncorrectRef, syncPuzzleStats.
//   session (H5): `restoredPayloadRef`/`sessionRestoredRef` are owned by useTacticsSession,
//               which §12 fixes AFTER this hook, so they arrive through the call-time
//               `getSessionRefs` accessor (see the param note below).
//   mirror (H6): `answerLockedRef` arrives through the call-time `getMirrorRefs` accessor
//               (useTacticsMirror is fixed AFTER this hook by §12).
// All of these are declared ABOVE this hook's call site in the page body, so they are passed
// directly — no deferral is needed here, EXCEPT the session refs (`getSessionRefs`) and the
// mirror refs (`getMirrorRefs`). (The reverse direction, Board/Stats needing this hook's refs,
// is handled by
// the `getQueueApi`/`getQueueRefs` call-time accessors in those two hooks, because §12 fixes
// Board and Stats ahead of Queue.)
//
// PRESERVED DEFECTS (§22, byte-for-byte — none fixed):
//   B1 — `loadSelectedSetData` still resolves `../assets/lichess_db_puzzle.csv` at runtime for
//        LICHESS_KEY, an asset that does not exist, so "All Puzzle file" still fails to load.
//   B2 — the `console.log("HANDLE ANSWER", ...)` in `handleShowAnswer` is preserved verbatim.
//   B7 — `handleLoad` still calls `setQueue(filtered)` while assigning `queueRef.current =
//        finalList`. For a non-LICHESS set these are the SAME array object (`Array.sort` sorts
//        in place and returns the same reference), but for LICHESS_KEY `shuffleArray` also
//        mutates in place, so the two stay in sync there too. The asymmetry is preserved
//        exactly as written — do not "tidy" it to `setQueue(finalList)`.
//   Resign double-counting (`handleResign` increments BOTH solved and incorrect) is preserved.
export function useTacticsQueue({
  PUZZLE_SOURCES,
  // board (H2)
  chessRef,
  groundRef,
  autoTimerRef,
  drawingsRef,
  redoRef,
  updateGround,
  pushLiveBoard,
  scheduleAutoMove,
  // stats (H3)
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
  // session (H5): `restoredPayloadRef`/`sessionRestoredRef` live in useTacticsSession, which
  // §12 fixes AFTER this hook, so they cannot be passed by value at call time. `getSessionRefs`
  // is a call-site arrow invoked only from INSIDE `handleLoad` — i.e. at call time, after
  // render — reading exactly the bindings the original inline closure read (same deferral
  // technique as Board's `getQueueApi` and Stats' `getQueueRefs`). The single added
  // destructuring line inside `handleLoad` is additive; the guard conditions are preserved
  // byte-for-byte.
  getSessionRefs,
  // mirror (H6): `answerLockedRef` lives in useTacticsMirror, which §12 fixes AFTER this hook,
  // so it arrives through this call-time accessor, invoked only from INSIDE `handleShowAnswer`
  // (after render). It resolves to the identical ref object, so the answer gate is unchanged.
  getMirrorRefs
}) {
  const [puzzleSets, setPuzzleSets] = useState([]);
  const [selectedSet, setSelectedSet] = useState("");
  const [themes, setThemes] = useState([]);
  const [selectedTheme, setSelectedTheme] = useState("");
  const [isSetLoading, setIsSetLoading] = useState(false);
  const [puzzles, setPuzzles] = useState([]);
  const [queue, setQueue] = useState([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [currentPuzzle, setCurrentPuzzle] = useState(null);
  const [currentMoves, setCurrentMoves] = useState([]);
  const [currentFormat, setCurrentFormat] = useState("san");
  const [moveIndex, setMoveIndex] = useState(0);
  const [minRating, setMinRating] = useState("");
  const [minRatingAuto, setMinRatingAuto] = useState(true);

  const movesRef = useRef([]);
  const formatRef = useRef("san");
  const moveIndexRef = useRef(0);
  const queueRef = useRef([]);
  const queueIndexRef = useRef(0);
  const currentPuzzleRef = useRef(null);

  const shuffleArray = (arr) => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };


  const puzzleSetOptions = useMemo(() => {
    return Object.keys(PUZZLE_SOURCES).map((path) => {
      const parts = path.split("/");
      const file = parts[parts.length - 1] || path;
      const name = file.replace(".csv", "");
      return { path, name };
    });
  }, []);

  const combinedPuzzleSets = useMemo(() => {
    const base = puzzleSetOptions;
    // add lichess db as a special source (runtime fetch)
    return [...base, { path: LICHESS_KEY, name: "All Puzzle file" }];
  }, [puzzleSetOptions]);

  // load and parse a selected set on demand (used for large lichess file)
  const loadSelectedSetData = async (setKey) => {
    if (!setKey) return [];
    setIsSetLoading(true);
    try {
      let loader = PUZZLE_SOURCES[setKey];
      if (setKey === LICHESS_KEY) {
        const url = new URL(/* @vite-ignore */ "../assets/lichess_db_puzzle.csv", import.meta.url).href;
        loader = () => fetch(url).then((r) => r.text());
      }
      if (!loader) return [];
      const raw = await loader();
      const rows = parseCsv(raw);
      if (!rows.length) {
        setPuzzles([]);
        return [];
      }
      const headers = rows[0];
      const themesIdx = findColumnIndex(headers, ["themes", "theme"]);
      if (setKey === LICHESS_KEY && themesIdx >= 0) {
        try {
          const themeSet = new Set();
          const dataRowsForThemes = rows.slice(1);
          for (const r of dataRowsForThemes) {
            const val = r[themesIdx] || "";
            if (!val) continue;
            const parts = val.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
            for (const p of parts) themeSet.add(p);
          }
          const list = Array.from(themeSet).sort();
          setThemes(list);
        } catch (e) {}
      }
      const fenIdx = findColumnIndex(headers, ["fen"]);
      const movesIdx = findColumnIndex(headers, ["moves", "line", "solution"]);
      const ratingIdx = findColumnIndex(headers, ["rating", "elo"]);
      const nameIdx = findColumnIndex(headers, ["name", "title", "id", "puzzle"]);
      let dataRows = rows.slice(1);
      if (setKey === LICHESS_KEY && selectedTheme) {
        if (themesIdx >= 0) {
          dataRows = dataRows.filter((r) => {
            const val = (r[themesIdx] || "").toString();
            if (!val) return false;
            const parts = val.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
            return parts.includes(selectedTheme);
          });
        }
      }
      const parsed = dataRows
        .map((row, idx) => {
          const fen = fenIdx >= 0 ? row[fenIdx] : row[0];
          const moves = movesIdx >= 0 ? row[movesIdx] : row[1];
          if (!fen || !moves) return null;
          return {
            id: row[nameIdx] || `${idx + 1}`,
            name: row[nameIdx] || `${idx + 1}`,
            fen,
            moves,
            rating: ratingIdx >= 0 ? row[ratingIdx] : "",
            sourceSet: setKey
          };
        })
        .filter(Boolean);
      setPuzzles(parsed);
      const ratings = parsed.map((p) => Number(p.rating)).filter((n) => !Number.isNaN(n));
      if (ratings.length) {
        const min = Math.min(...ratings);
        if (minRatingAuto || minRating === "") {
          setMinRating(String(min));
          setMinRatingAuto(true);
        }
      }
      return parsed;
    } catch (e) {
      setPuzzles([]);
      return [];
    } finally {
      setIsSetLoading(false);
    }
  };

  const loadPuzzle = (puzzle, options = {}) => {
    const chess = chessRef.current;
    if (!chess) return;
    clearTimeout(autoTimerRef.current);
    if (groundRef.current) {
      groundRef.current.set({ drawable: { shapes: [] } });
    }
    drawingsRef.current = [];
    redoRef.current = [];
    try {
      chess.load(puzzle.fen);
    } catch {
      chess.load(DEFAULT_FEN);
    }
    const parsed = parseMoves(puzzle.moves);
    setCurrentFormat(parsed.format);
    setCurrentMoves(parsed.moves);
    setMoveIndex(0);
    moveIndexRef.current = 0;
    movesRef.current = parsed.moves;
    formatRef.current = parsed.format;
    setCurrentPuzzle(puzzle);
    currentPuzzleRef.current = puzzle;
    setLastRating(puzzle.rating || "");
    updateGround(false);
    if (!options.restore) {
      // A newly loaded puzzle must clear the previous puzzle's highlight.
      pushLiveBoard(chess.fen(), []);
      scheduleAutoMove();
    }
  };

  const loadNextPuzzle = () => {
    if (!queueRef.current.length) return;
    const nextIdx = queueIndexRef.current >= queueRef.current.length ? 0 : queueIndexRef.current;
    const puzzle = queueRef.current[nextIdx];
    queueIndexRef.current = nextIdx + 1;
    setQueueIndex(queueIndexRef.current);
    loadPuzzle(puzzle);
  };

  const handleLoad = async () => {
    const { restoredPayloadRef, sessionRestoredRef } = getSessionRefs();
    if (!selectedSet || isSetLoading) return;
    if (restoredPayloadRef.current && !sessionRestoredRef.current) return;
    // New tactic session begins: reset the live-session counters only.
    // Lifetime stats in profiles/{uid}/puzzleStats are preserved via
    // lifetimeSolvedRef / lifetimeIncorrectRef and are never reset here.
    setPuzzlesCount(0);
    puzzlesCountRef.current = 0;
    setIncorrectCount(0);
    incorrectCountRef.current = 0;
    setLastRating("");
    let available = puzzles;
    if ((!available || available.length === 0) && selectedSet === LICHESS_KEY) {
      // load large lichess file on demand
      available = await loadSelectedSetData(selectedSet);
      if (!available || available.length === 0) return;
    }
    const min = minRating ? Number(minRating) : -Infinity;
    const filtered = available
      .filter((p) => {
        if (!p.rating) return true;
        const value = Number(p.rating);
        return value >= min;
      })
      .slice();
    // if lichess source, shuffle (mixed order); otherwise sort by rating
    let finalList = filtered;
    if (selectedSet === LICHESS_KEY) {
      finalList = shuffleArray(filtered);
    } else {
      finalList = filtered.sort((a, b) => {
        const ra = Number(a.rating);
        const rb = Number(b.rating);
        const aVal = Number.isNaN(ra) ? Number.POSITIVE_INFINITY : ra;
        const bVal = Number.isNaN(rb) ? Number.POSITIVE_INFINITY : rb;
        return aVal - bVal;
      });
    }
    setQueue(filtered);
    queueRef.current = finalList;
    queueIndexRef.current = 0;
    setQueueIndex(0);
    const restorePending = restoredPayloadRef.current && !sessionRestoredRef.current;
    if (finalList.length && !restorePending) {
      loadPuzzle(finalList[0]);
      queueRef.current = finalList;
      queueIndexRef.current = 1;
      setQueueIndex(1);
    }
  };

  const handleNext = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    loadNextPuzzle();
  };

  const handlePrevious = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    if (!queueRef.current.length) return;
    const prevIdx = Math.max(0, queueIndexRef.current - 2);
    const puzzle = queueRef.current[prevIdx];
    if (!puzzle) return;
    queueIndexRef.current = prevIdx + 1;
    setQueueIndex(queueIndexRef.current);
    loadPuzzle(puzzle);
  };

  const handleResign = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    if (!currentPuzzleRef.current) return;
    setPuzzlesCountSafe((c) => c + 1);
    lifetimeSolvedRef.current += 1;
    setIncorrectCountSafe((c) => c + 1);
    lifetimeIncorrectRef.current += 1;
    syncPuzzleStats({ solved: puzzlesCountRef.current, incorrect: incorrectCountRef.current, rating: currentPuzzleRef.current?.rating || "" });
    recordTacticsAttemptReview?.({
      puzzle: currentPuzzleRef.current,
      moves: chessRef.current?.history?.({ verbose: true }) || [],
      result: "resigned",
      solvedDelta: 1,
      incorrectDelta: 1
    });
    if (puzzleWrongAttemptsRef) puzzleWrongAttemptsRef.current = 0;
    loadPuzzle(currentPuzzleRef.current);
  };

  const handleShowAnswer = () => {
    const { answerLockedRef } = getMirrorRefs();
    console.log("HANDLE ANSWER", answerLockedRef.current);
    if (answerLockedRef.current) return;
    if (!currentPuzzle) return;
    const parsed = parseMoves(currentPuzzle.moves);
    if (!parsed.moves.length) {
      if (groundRef.current) {
        groundRef.current.set({ drawable: { shapes: [] } });
      }
      drawingsRef.current = [];
      return;
    }

    const currentFen = chessRef.current?.fen?.() || currentPuzzle.fen;
    const currentIndex = getLineIndexForFen(
      currentPuzzle.fen,
      parsed.moves,
      parsed.format,
      currentFen
    );

    if (currentIndex < 0) {
      if (groundRef.current) {
        groundRef.current.set({ drawable: { shapes: [] } });
      }
      drawingsRef.current = [];
      return;
    }

    const nextIndex = Math.max(currentIndex, 1);
    if (nextIndex >= parsed.moves.length) {
      if (groundRef.current) {
        groundRef.current.set({ drawable: { shapes: [] } });
      }
      drawingsRef.current = [];
      return;
    }

    const hint = getMoveHintAtIndex(currentPuzzle.fen, parsed.moves, parsed.format, nextIndex);
    if (!hint) return;
    const shapes = hint.shape ? [hint.shape] : [];
    if (groundRef.current) {
      groundRef.current.set({ drawable: { shapes } });
    }
    drawingsRef.current = shapes;
    const chess = chessRef.current;
    if (chess) pushLiveBoard(chess.fen());
  };

  return {
    puzzleSets,
    setPuzzleSets,
    selectedSet,
    setSelectedSet,
    themes,
    setThemes,
    selectedTheme,
    setSelectedTheme,
    isSetLoading,
    setIsSetLoading,
    puzzles,
    setPuzzles,
    queue,
    setQueue,
    queueIndex,
    setQueueIndex,
    currentPuzzle,
    setCurrentPuzzle,
    currentMoves,
    setCurrentMoves,
    currentFormat,
    setCurrentFormat,
    moveIndex,
    setMoveIndex,
    minRating,
    setMinRating,
    minRatingAuto,
    setMinRatingAuto,
    movesRef,
    formatRef,
    moveIndexRef,
    queueRef,
    queueIndexRef,
    currentPuzzleRef,
    puzzleSetOptions,
    combinedPuzzleSets,
    shuffleArray,
    loadSelectedSetData,
    loadPuzzle,
    loadNextPuzzle,
    handleLoad,
    handleNext,
    handlePrevious,
    handleResign,
    handleShowAnswer
  };
}
