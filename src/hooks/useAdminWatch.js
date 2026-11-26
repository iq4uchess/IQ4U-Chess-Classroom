import { useRef, useState, useEffect } from "react";
import {
  listenRoomBoard,
  listenLiveBoard,
  addSpectator,
  removeSpectator,
  normalizeFen
} from "../services/firebase.js";
import { getAdminRoomBoardSnapshot } from "../services/adminRealtime.js";
import { inferLastMove } from "../utils/fenUtils.js";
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
  resetMoveHistory,
  unsubscribeMoveHistory,
  setStudentPage,
  updatePuzzleStatsForUid,
  studentPageRef,
  user,
  liveBoardsMap
}) {
  const [watches, setWatches] = useState(
    Array.from({ length: ADMIN_MAX_BOARDS }, () => "")
  );
  const watchUnsubs = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const watchTargets = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const lastFensRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const lastMovesRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => []));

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
      // DEBUG: log incoming room updates
      try {
        console.debug(`[admin.subscribeToRoom] room=${roomId} board=${String(fen)} lastActionBy=${board?.lastActionBy} updatedAt=${board?.updatedAt}`);
      } catch {}
      if (fen) applyWatchedBoard(i, board);
    });

    // Store unsubscribe and set element non-interactive
    watchUnsubs.current[i] = unsub;

    // The domain hook owns canonical history subscription and normalization.
    subscribeMoveHistory(i, { type: "room", id: roomId });

    // add current user as spectator in room (automatic spectating)
    try {
      if (user?.uid) addSpectator(roomId, user.uid);
    } catch {}

    // persist selection
    try {
      localStorage.setItem(`admin_watch_board_${i}`, `room:${roomId}`);
    } catch {}
  };

  const subscribeToStudent = (i, uid, initialBoard = liveBoardsMap?.[uid], { savedPlay = false } = {}) => {
    if (watchUnsubs.current[i]) {
      try {
        watchUnsubs.current[i]();
      } catch {}
      watchUnsubs.current[i] = null;
    }
    watchTargets.current[i] = { type: "student", id: uid };
    applyWatchedBoard(i, savedPlay ? (initialBoard?.savedPlay || initialBoard) : initialBoard);

    const unsub = listenLiveBoard(uid, (board) => {
      const visibleBoard = savedPlay ? (board?.savedPlay || board) : board;
      const fen = visibleBoard?.fen;
      // DEBUG: log incoming live board updates
      try {
        console.debug(`[admin.subscribeToStudent] uid=${uid} fen=${String(fen)} source=${board?.source} updatedAt=${board?.updatedAt}`);
      } catch {}
      // If the student's live board indicates they are in a room, switch
      // the admin watch to the room so we get both players' moves. This keeps
      // Admin in sync with authoritative room state when available.
      const roomId = visibleBoard?.roomId || null;
      if (roomId) {
        try {
          // only auto-switch if the admin currently selected this student
          if (watchTargets.current[i]?.type === "student" && watchTargets.current[i]?.id === uid) {
            setWatches((prev) => {
              const next = [...prev];
              next[i] = `room:${roomId}`;
              return next;
            });
            const canonicalBoard = getAdminRoomBoardSnapshot(roomId) || visibleBoard;
            applyWatchedBoard(i, canonicalBoard);
            subscribeToRoom(i, roomId, canonicalBoard);
            return;
          }
        } catch {}
      }

      // When watching a student's live board we only want to ignore updates
      // originated from this admin client to avoid echoing our own writes.
      if (visibleBoard?.source === "admin") return;

      // Auto-detect the student's current page and reflect it on the board.
      // When the student is on the Tactic Trainer, automatically load puzzle
      // statistics. On any other page (e.g. Play), stay in normal board
      // analysis and do not load/display puzzle progress. Runs on every
      // update (independent of fen) so stats toggle without a board refresh.
      try {
        const page = visibleBoard?.page || null;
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

      if (fen) applyWatchedBoard(i, visibleBoard);
    });

    watchUnsubs.current[i] = unsub;

    // Direct games publish their canonical history alongside the live board.
    subscribeMoveHistory(i, { type: "student", id: uid });

    try {
      localStorage.setItem(`admin_watch_board_${i}`, `student:${uid}`);
    } catch {}
  };

  const unsubscribeWatch = (i, { preserveSelection = false } = {}) => {
    if (watchUnsubs.current[i]) {
      try {
        watchUnsubs.current[i]();
      } catch {}
      watchUnsubs.current[i] = null;
    }
    watchTargets.current[i] = null;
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

    // remove spectator flag (if we were watching a room)
    try {
      const saved = localStorage.getItem(`admin_watch_board_${i}`);
      if (saved && saved.startsWith("room:") && user?.uid) {
        const roomIdToRemove = saved.split(":")[1];
        removeSpectator(roomIdToRemove, user.uid);
      }
    } catch {}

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
      const uid = value.split(":")[1];
      subscribeToStudent(i, uid, liveBoardsMap?.[uid], { savedPlay: true });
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
    setLastMoveHighlight,
    subscribeToRoom,
    subscribeToStudent,
    unsubscribeWatch,
    handleWatchChange
  };
}
