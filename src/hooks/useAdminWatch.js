import { useRef, useState, useEffect } from "react";
import {
  listenRoomBoard,
  listenAdminStudentSummary,
  getLegacyLiveBoardSummary,
  getSavedPlayGame,
  listenSavedPlayGameScores,
  getTacticsReviewAttempt,
  normalizeFen
} from "../services/firebase.js";
import { getAdminRoomBoardSnapshot } from "../services/adminRealtime.js";
import { claimTeachingSession, setTeacherWatch } from "../services/authorizationClient.js";
import { normalizeAdminHistory } from "../services/adminHistoryNormalization.js";
import { inferLastMove, fenPositionKey } from "../utils/fenUtils.js";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";

// WATCH MODE (READ-ONLY) container (P27a + P27b).
//
// P27a relocated ONLY the watch state/refs (`watches`, `watchUnsubs`,
// `watchTargets`, `lastFensRef`, `lastMovesRef`).
//
// P27b relocates the watch subscription functions (`subscribeToRoom`,
// `subscribeToStudent`, `unsubscribeWatch`, `handleWatchChange`) and the
// `setLastMoveHighlight` helper out of admin.jsx, preserving their exact
// bodies and Firebase/Stockfish/presence behavior.
//
// The hook is called at the E2 slot in `Admin` (immediately after
// `useAdminEngine`, which owns E1, and before the E2 watch-cleanup effect) so
// the later sub-phases can absorb E2/E10/E11 without shifting the global
// effect order L1 -> E1 -> E2 -> E3 ... No effects are moved in P27b.
//
// `setLastMoveHighlight` is exposed back to `Admin` and re-pointed into
// `boardDepsRef.current` (consumed only by the L1 layout effect which runs
// after render), so the timing/Render-free invariant is preserved.
export function useAdminWatch({
  grounds,
  games,
  suppressRemote,
  scheduleAnalyze,
  syncNotationToFenRef,
  subscribeMoveHistory,
  setMoveHistory,
  resetMoveHistory,
  unsubscribeMoveHistory,
  setStudentPage,
  updatePuzzleStatsForUid,
  studentPageRef,
  user,
  liveBoardsMap,
  savedGamesMap,
  tacticsReviewsMap,
  profileMap
}) {
  const [watches, setWatches] = useState(
    Array.from({ length: ADMIN_MAX_BOARDS }, () => "")
  );
  const watchUnsubs = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const watchTargets = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const lastFensRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const lastMovesRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => []));
  const historySchedulesRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const watchSessionPromisesRef = useRef(new Map());
  const watchSessionChainsRef = useRef(new Map());

  const ensureStudentWatchSession = (uid) => {
    if (!uid || !user?.uid || uid === user.uid) return null;
    const existing = watchSessionPromisesRef.current.get(uid);
    if (existing) return existing;
    const previousChain = watchSessionChainsRef.current.get(uid) || Promise.resolve();
    const task = previousChain.catch(() => {}).then(async () => {
      try {
        await setTeacherWatch({ studentUid: uid, enabled: true });
      } catch (e) {
        console.warn("[watch] setTeacherWatch failed", uid, e);
        return false;
      }
      try {
        await claimTeachingSession({ studentUid: uid });
      } catch (e) {
        console.warn("[watch] claimTeachingSession failed", uid, e);
        return false;
      }
      return true;
    }).then((result) => {
      // Always release the cached task so the next ensureStudentWatchSession(uid)
      // re-invokes the callables (a resolved `false` must not permanently cache failure).
      if (watchSessionPromisesRef.current.get(uid) === task) {
        watchSessionPromisesRef.current.delete(uid);
      }
      return result;
    }).catch((e) => {
      console.warn("[watch] ensureStudentWatchSession failed", uid, e);
      if (watchSessionPromisesRef.current.get(uid) === task) {
        watchSessionPromisesRef.current.delete(uid);
      }
      return false;
    });
    watchSessionChainsRef.current.set(uid, task);
    watchSessionPromisesRef.current.set(uid, task);
    return task;
  };
  const [selectedSavedGames, setSelectedSavedGames] = useState(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const [selectedTacticsReviews, setSelectedTacticsReviews] = useState(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));

  const cancelScheduledHistory = (i) => {
    const scheduled = historySchedulesRef.current[i];
    if (!scheduled) return;
    if (scheduled.frame != null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduled.frame);
    if (scheduled.timer != null) clearTimeout(scheduled.timer);
    historySchedulesRef.current[i] = null;
  };

  const scheduleMoveHistory = (i, target) => {
    cancelScheduledHistory(i);
    const run = () => {
      const timer = setTimeout(() => {
        historySchedulesRef.current[i] = null;
        if (watchTargets.current[i]?.id !== target.id || watchTargets.current[i]?.type !== target.type
          || watchTargets.current[i]?.gameId !== target.gameId) return;
        subscribeMoveHistory(i, target);
      }, 0);
      historySchedulesRef.current[i] = { frame: null, timer };
    };
    if (typeof requestAnimationFrame === "function") {
      historySchedulesRef.current[i] = { frame: requestAnimationFrame(run), timer: null };
    } else run();
  };

  const setSavedGameForBoard = (i, game) => {
    setSelectedSavedGames((previous) => {
      const next = [...previous];
      next[i] = game;
      return next;
    });
  };

  const setTacticsReviewForBoard = (i, review) => {
    setSelectedTacticsReviews((previous) => {
      const next = [...previous];
      next[i] = review;
      return next;
    });
  };

  const subscribeToTacticsReview = (i, uid, attemptId, summary) => {
    watchTargets.current[i] = { type: "tactics", id: `${uid}:${attemptId}` };
    studentPageRef.current[i] = null;
    setStudentPage((previous) => {
      if (previous[i] == null) return previous;
      const next = [...previous];
      next[i] = null;
      return next;
    });
    setSavedGameForBoard(i, null);
    setTacticsReviewForBoard(i, summary ? { ...summary, attemptId, uid } : null);
    let cancelled = false;
    (async () => {
      try {
        const detail = await getTacticsReviewAttempt(uid, attemptId);
        if (cancelled || watchTargets.current[i]?.id !== `${uid}:${attemptId}`) return;
        const expiresAt = Number(detail?.expiresAt || summary?.reviewExpiresAt || 0);
        if (!detail || (expiresAt > 0 && expiresAt <= Date.now())) {
          setTacticsReviewForBoard(i, null);
          return;
        }
        setTacticsReviewForBoard(i, { ...detail, attemptId, uid });
        const moves = await normalizeAdminHistory({
          moves: detail.moves || "",
          startingFen: detail.startingFen || null
        });
        if (cancelled || watchTargets.current[i]?.id !== `${uid}:${attemptId}`) return;
        const targetFen = moves.length ? moves[moves.length - 1].fen : detail.startingFen;
        const lastMove = moves.length ? [moves[moves.length - 1].from, moves[moves.length - 1].to] : [];
        if (targetFen) applyWatchedBoard(i, { fen: targetFen, lastMove });
        setMoveHistory(i, moves, moves.length - 1, { clearRedo: true });
      } catch (error) {
        console.warn("[admin] Selected tactics review could not be loaded", error?.code || error?.message || error);
      }
    })();
    watchUnsubs.current[i] = () => { cancelled = true; };
    try { localStorage.setItem(`admin_watch_board_${i}`, `tactics:${uid}:${attemptId}`); } catch {}
  };

  const setLastMoveHighlight = (i, prevFen, nextFen, boardLastMove) => {
    const lastMove = Array.isArray(boardLastMove)
      ? boardLastMove
      : (inferLastMove(prevFen, nextFen) || []);
    lastMovesRef.current[i] = lastMove;
    const g = grounds.current[i];
    if (!g) return;
    g.set({ lastMove });
  };

  const applyWatchedBoard = (i, board) => {
    const fen = board?.fen;
    if (!fen || !grounds.current[i] || !games.current[i]) return;
    const previousFen = lastFensRef.current[i];
    const liveLastMove = board?.lastMove || board?.state?.lastMove || null;
    if (previousFen !== fen) {
      try { games.current[i].load(normalizeFen(fen)); } catch {}
      suppressRemote.current[i] = true;
      try { grounds.current[i].set({ fen }); } catch {}
      suppressRemote.current[i] = false;
      if (syncNotationToFenRef.current) syncNotationToFenRef.current(i, fen);
      lastFensRef.current[i] = fen;
      scheduleAnalyze(i);
    }
    setLastMoveHighlight(i, previousFen, fen, liveLastMove);
  };

  // Subscribe to a room's board.fen and update the corresponding board visually.
  // WATCH MODE (READ-ONLY): no writes, teacher is spectator-only.
  const subscribeToRoom = (i, roomId, initialBoard = getAdminRoomBoardSnapshot(roomId)) => {
    // Unsubscribe previous
    if (watchUnsubs.current[i]) {
      try {
        watchUnsubs.current[i]();
      } catch {}
      watchUnsubs.current[i] = null;
    }
    watchTargets.current[i] = { type: "room", id: roomId };
    // Rooms are always Play (never Tactic Trainer), so clear auto-detected page.
    studentPageRef.current[i] = null;
    setStudentPage((prev) => {
      if (prev[i] == null) return prev;
      const next = [...prev];
      next[i] = null;
      return next;
    });

    // Seed from the room-list snapshot immediately; the focused board listener
    // will correct it with the latest canonical value as soon as it arrives.
    applyWatchedBoard(i, initialBoard);

    const unsub = listenRoomBoard(roomId, (board) => {
      const fen = board?.fen;
      if (fen) applyWatchedBoard(i, board);
    });

    // Store unsubscribe and set element non-interactive
    watchUnsubs.current[i] = unsub;

    // The domain hook owns canonical history subscription and normalization.
    scheduleMoveHistory(i, { type: "room", id: roomId });

    // persist selection
    try {
      localStorage.setItem(`admin_watch_board_${i}`, `room:${roomId}`);
    } catch {}
  };

  const subscribeToStudent = (i, uid, initialBoard = liveBoardsMap?.[uid]) => {
    if (watchUnsubs.current[i]) {
      try {
        watchUnsubs.current[i]();
      } catch {}
      watchUnsubs.current[i] = null;
    }
    watchTargets.current[i] = { type: "student", id: uid, gameId: initialBoard?.gameId || null };
    if (!user?.uid) return;
    setSavedGameForBoard(i, null);
    setTacticsReviewForBoard(i, null);
    ensureStudentWatchSession(uid);
    const leaseRenewTimer = setInterval(() => {
      if (watchTargets.current[i]?.type === "student" && watchTargets.current[i]?.id === uid) {
        setTeacherWatch({ studentUid: uid, enabled: true }).catch(() => {});
      }
    }, 60 * 60 * 1000);
    const applyStudentSummary = (board) => {
      if (!board) return;
      const gameId = typeof board.gameId === "string" && board.gameId ? board.gameId : null;
      if (watchTargets.current[i]?.id === uid && watchTargets.current[i]?.gameId !== gameId) {
        const target = { type: "student", id: uid, gameId };
        watchTargets.current[i] = target;
        scheduleMoveHistory(i, target);
      }
      const fen = board?.fen;
      // Auto-detect the board source page and reflect tactic stats when present.
      try {
        const page = board?.page || null;
        studentPageRef.current[i] = page;
        setStudentPage((prev) => {
          if (prev[i] === page) return prev;
          const next = [...prev];
          next[i] = page;
          return next;
        });

        if (page === "tactics") {
          const stats = {
            puzzles: Number(board?.puzzlesCount || 0),
            incorrect: Number(board?.incorrectCount || 0),
            rating: board?.rating || "—",
            balance: Number(board?.balance || 0)
          };
          updatePuzzleStatsForUid(uid, stats);
        } else {
          // Not on the Tactic Trainer — ensure puzzle stats are cleared so the
          // Admin returns to normal board analysis automatically.
          updatePuzzleStatsForUid(uid, null);
        }
      } catch {}
      if (fen) applyWatchedBoard(i, board);
    };
    if (initialBoard?.fen) applyStudentSummary(initialBoard);
    let legacyTimer = null;
    const unsub = listenAdminStudentSummary(uid, (board) => {
      if (board) {
        if (legacyTimer) {
          clearTimeout(legacyTimer);
        }
        legacyTimer = null;
        applyStudentSummary(board);
      }
    });
    if (!initialBoard?.fen) {
      legacyTimer = setTimeout(async () => {
        try {
          if (watchTargets.current[i]?.id !== uid) return;
          const legacySummary = await getLegacyLiveBoardSummary(uid);
          if (watchTargets.current[i]?.id === uid && legacySummary?.fen) applyStudentSummary(legacySummary);
        } catch (error) {
          console.warn("[admin] Selected board summary fallback failed", error?.code || error?.message || error);
        }
      }, 800);
    }
    watchUnsubs.current[i] = () => {
      clearInterval(leaseRenewTimer);
      if (legacyTimer) clearTimeout(legacyTimer);
      unsub();
    };

    // Subscribe immediately even when the compact student summary has not yet
    // exposed a gameId. The history service uses the legacy live-board path in
    // that case; applyStudentSummary switches to the canonical game path as soon
    // as a gameId arrives. This avoids leaving notation detached for older or
    // still-starting student sessions.
    scheduleMoveHistory(i, { type: "student", id: uid, gameId: initialBoard?.gameId || null });

    try {
      localStorage.setItem(`admin_watch_board_${i}`, `student:${uid}`);
    } catch {}
  };

  const subscribeToSavedGame = (i, uid, gameId, summary) => {
    watchTargets.current[i] = { type: "saved", id: `${uid}:${gameId}` };
    studentPageRef.current[i] = null;
    setStudentPage((previous) => {
      if (previous[i] == null) return previous;
      const next = [...previous];
      next[i] = null;
      return next;
    });
    setSavedGameForBoard(i, null);
    if (summary?.fen) applyWatchedBoard(i, summary);
    let latestScores = null;
    const unsubscribeScores = listenSavedPlayGameScores(uid, gameId, (scoresByPly) => {
      latestScores = scoresByPly || {};
      setSelectedSavedGames((previous) => {
        const current = previous[i];
        if (!current || current.gameId !== gameId) return previous;
        const next = [...previous];
        next[i] = { ...current, scoresByPly: latestScores };
        return next;
      });
    });
    const hasAnimationFrame = typeof requestAnimationFrame === "function";
    const frame = hasAnimationFrame ? requestAnimationFrame : (callback) => setTimeout(callback, 0);
    let timeout = null;
    const frameId = frame(() => {
      timeout = setTimeout(async () => {
        try {
          const detail = await getSavedPlayGame(uid, gameId);
          if (watchTargets.current[i]?.id !== `${uid}:${gameId}` || !detail) return;
          setSavedGameForBoard(i, { ...detail, gameId, scoresByPly: latestScores ?? detail.scoresByPly ?? {} });
          const rawHistory = detail.moves !== undefined
            ? { moves: detail.moves, startingFen: detail.startingFen || null }
            : (detail.moveHistory || []);
          const moves = await normalizeAdminHistory(rawHistory);
          if (watchTargets.current[i]?.id !== `${uid}:${gameId}`) return;
          // Stale-notation guard: drop the result if the board has since moved to
          // a different position (e.g. the teacher navigated notation or the live
          // FEN changed) so late worker output cannot paint against the wrong FEN.
          const currentFenKey = fenPositionKey(games.current[i]?.fen?.() || "");
          const detailFenKey = fenPositionKey(detail.fen || summary?.fen || "");
          if (currentFenKey && detailFenKey && currentFenKey !== detailFenKey) return;
          setMoveHistory(i, moves, moves.length - 1, { clearRedo: true });
        } catch (error) {
          console.warn("[admin] Selected game notation could not be loaded", error?.code || error?.message || error);
        }
      }, 0);
    });
    watchUnsubs.current[i] = () => {
      if (hasAnimationFrame) cancelAnimationFrame(frameId);
      else clearTimeout(frameId);
      if (timeout != null) clearTimeout(timeout);
      unsubscribeScores();
    };
    try { localStorage.setItem(`admin_watch_board_${i}`, `saved:${uid}:${gameId}`); } catch {}
  };

  const unsubscribeWatch = (i, { preserveSelection = false } = {}) => {
    const previousTarget = watchTargets.current[i];
    if (watchUnsubs.current[i]) {
      try {
        watchUnsubs.current[i]();
      } catch {}
      watchUnsubs.current[i] = null;
    }
    cancelScheduledHistory(i);
    watchTargets.current[i] = null;
    if (previousTarget?.type === "student" && previousTarget.id) {
      const stillWatchedElsewhere = Object.entries(watchTargets.current || {})
        .some(([idx, target]) => Number(idx) !== i && target?.type === "student" && target.id === previousTarget.id);
      if (!stillWatchedElsewhere) {
        const previousChain = watchSessionChainsRef.current.get(previousTarget.id) || Promise.resolve();
        watchSessionPromisesRef.current.delete(previousTarget.id);
        if (user?.uid && previousTarget.id !== user.uid) {
          const disableTask = previousChain.catch(() => {}).then(() => (
            setTeacherWatch({ studentUid: previousTarget.id, enabled: false }).catch(() => {})
          ));
          watchSessionChainsRef.current.set(previousTarget.id, disableTask);
        }
      }
    }
    resetMoveHistory(i);
    lastMovesRef.current[i] = [];
    studentPageRef.current[i] = null;
    setStudentPage((prev) => {
      if (prev[i] == null) return prev;
      const next = [...prev];
      next[i] = null;
      return next;
    });

    unsubscribeMoveHistory(i);
    setSavedGameForBoard(i, null);
    setTacticsReviewForBoard(i, null);

    if (!preserveSelection) {
      try {
        localStorage.removeItem(`admin_watch_board_${i}`);
      } catch {}
    }
  };

  const handleWatchChange = async (i, value) => {
    // value format: '' | 'student:{uid}' | 'room:{roomId}'
    setWatches((prev) => {
      const next = [...prev];
      next[i] = value;
      return next;
    });

    // Clear previous
    unsubscribeWatch(i);

    if (!value) return;

    if (value.startsWith("room:")) {
      const roomId = value.split(":")[1];
      subscribeToRoom(i, roomId);
      return;
    }

    if (value.startsWith("student:")) {
      const uid = value.split(":")[1];
      subscribeToStudent(i, uid, liveBoardsMap?.[uid]);
      // Puzzle stats are auto-detected from the student's live board page
      // ("tactics") via the realtime listener in subscribeToStudent — no
      // separate reads/seeding required.
      return;
    }

    if (value.startsWith("saved:")) {
      const [, uid, gameId] = value.split(":");
      subscribeToSavedGame(i, uid, gameId, savedGamesMap?.[uid]?.[gameId]);
      return;
    }

    if (value.startsWith("tactics:")) {
      const [, uid, attemptId] = value.split(":");
      subscribeToTacticsReview(i, uid, attemptId, tacticsReviewsMap?.[uid]?.[attemptId]);
    }
  };

  // Cleanup any lingering Firebase listeners on unmount — E2.
  // Moved here from admin.jsx (P27d). Declared first inside the hook so the
  // internal effect order is E2 -> E10 -> E11, matching the global effect order
  // L1 -> E1 -> E2 -> E3 ... -> E10 -> E11. The cleanup body is byte-identical
  // to the original (only runs on unmount).
  useEffect(() => {
    return () => {
      try {
        watchUnsubs.current.forEach((u) => { try { if (u) u(); } catch {} });
      } catch {}
    };
  }, []);

  // Start each Admin visit with unassigned boards. Teachers select students or
  // games manually; stale browser selections are never restored automatically.
  // Keep this at E10 so the documented effect ordering remains intact.
  useEffect(() => {
    try {
      for (let i = 0; i < ADMIN_MAX_BOARDS; i += 1) {
        localStorage.removeItem(`admin_watch_board_${i}`);
      }
    } catch {}
  }, []);

  // Cleanup all watches when unmounting — E11.
  // Moved here from admin.jsx (P27d). Declared after E10 so the internal
  // effect order is E2 -> E10 -> E11, and the global effect order
  // L1 -> E1 -> E2 -> E3 ... -> E10 -> E11 stays intact. The cleanup body is
  // byte-identical to the original (unsubscribeWatch with preserveSelection).
  useEffect(() => {
    return () => {
      for (let i = 0; i < ADMIN_MAX_BOARDS; i++) {
        try {
          unsubscribeWatch(i, { preserveSelection: true });
        } catch {}
      }
    };
  }, []);

  return {
    watches,
    setWatches,
    watchUnsubs,
    watchTargets,
    lastFensRef,
    lastMovesRef,
    selectedSavedGames,
    selectedTacticsReviews,
    setLastMoveHighlight,
    subscribeToRoom,
    subscribeToStudent,
    unsubscribeWatch,
    handleWatchChange,
    ensureStudentWatchSession,
    invalidateStudentWatchSession: (uid) => {
      watchSessionPromisesRef.current.delete(uid);
    }
  };
}
