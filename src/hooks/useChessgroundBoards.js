import { useRef, useMemo, useState, useLayoutEffect } from "react";
import { Chessground } from "chessground";
import { Chess } from "chess.js";
import { BOARD_INIT_RETRY_MS, BOARD_INIT_MAX_RETRIES, ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";
import { ENGINE_ARROW_BRUSHES } from "../constants/engineArrows.js";
import { updateRoomBoard, updateRoomDrawings, writeBoardAnnotations } from "../services/firebase.js";
import { setTeacherStudentBoard } from "../services/authorizationClient.js";
import { onlyUserBoardShapes } from "../utils/boardAnnotations.js";

export function useChessgroundBoards(options = {}) {
  const { user, boardDepsRef, boardCount = 4 } = options;

  const boardRefs = useRef([]);
  const boardRefSetters = useMemo(
    () => Array.from({ length: ADMIN_MAX_BOARDS }, (_, i) => (el) => { boardRefs.current[i] = el; }),
    []
  );
  const grounds = useRef([]);
  const games = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => new Chess()));
  const [sizes, setSizes] = useState(Array.from({ length: ADMIN_MAX_BOARDS }, () => 520));
  const [syncError, setSyncError] = useState("");
  const suppressRemote = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => false));
  const reportSyncError = (operation, error) => {
    const code = error?.code || error?.message || "unknown error";
    console.error(`[adminBoard] ${operation} failed`, code);
    setSyncError(`${operation} could not sync (${error?.code || "unknown error"}).`);
  };

  // Keep a live ref of sizes so the board-init retry (which fires via setTimeout)
  // reads the latest size at call time, matching the original closure behavior.
  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;
  const boardCountRef = useRef(boardCount);
  boardCountRef.current = boardCount;

  const resize = (i, v) => {
    const next = [...sizes];
    next[i] = v;
    setSizes(next);

    const el = boardRefs.current[i];
    const g = grounds.current[i];
    if (!el || !g) return;

    const parentWidth = el.parentElement?.clientWidth || v;
    const applied = Math.min(v, parentWidth);
    el.style.width = `${applied}px`;
    el.style.height = `${applied}px`;
    g.redrawAll();
  };

  const flip = (i) => {
    const g = grounds.current[i];
    if (!g) return;
    g.set({
      orientation:
        g.state.orientation === "white"
          ? "black"
          : "white"
    });
  };

  useLayoutEffect(() => {
    if (!user) {
      grounds.current.forEach((ground, i) => {
        if (ground) ground.destroy();
        grounds.current[i] = null;
      });
      return;
    }

    // Late-bound deps (refs/fns declared later in Admin; populated during render).
    const deps = boardDepsRef?.current || {};
    const {
      watchTargets,
      getDests,
      appendMoveHistory,
      getMoveHistory,
      getHistoryState,
      scheduleAnalyze,
      lastFensRef,
      lastMovesRef
    } = deps;

    const initBoard = (i, attempt = 0) => {
      const el = boardRefs.current[i];
      if (!el || i >= boardCountRef.current || grounds.current[i]) return;

      const initialParentWidth = el.parentElement?.clientWidth || sizesRef.current[i];
      const initialApplied = Math.min(sizesRef.current[i], initialParentWidth);
      el.style.width = `${initialApplied}px`;
      el.style.height = `${initialApplied}px`;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (i >= boardCountRef.current || boardRefs.current[i] !== el) return;
          if (el.offsetWidth === 0 || el.offsetHeight === 0) {
            if (attempt < BOARD_INIT_MAX_RETRIES) {
              setTimeout(() => initBoard(i, attempt + 1), BOARD_INIT_RETRY_MS);
            }
            return;
          }

          grounds.current[i] = Chessground(el, {
            fen: games.current[i].fen(),
            coordinates: true,
            orientation: "white",
            movable: { free: false, color: "both", dests: getDests(games.current[i]) },
            draggable: { enabled: true },
            selectable: { enabled: true },
            drawable: {
              enabled: true,
              visible: true,
              brushes: {
                enginePv1Green: ENGINE_ARROW_BRUSHES.enginePv1Green,
                enginePvPly2Blue: ENGINE_ARROW_BRUSHES.enginePvPly2Blue,
                enginePvPly3Blue: ENGINE_ARROW_BRUSHES.enginePvPly3Blue,
                enginePvPly4Blue: ENGINE_ARROW_BRUSHES.enginePvPly4Blue,
                enginePv1Red: ENGINE_ARROW_BRUSHES.enginePv1Red,
                enginePv2Orange: ENGINE_ARROW_BRUSHES.enginePv2Orange,
                enginePv3Orange: ENGINE_ARROW_BRUSHES.enginePv3Orange,
                enginePv4Orange: ENGINE_ARROW_BRUSHES.enginePv4Orange
              },
              onChange: (shapes) => {
                const target = watchTargets.current[i];
                if (!target) return;
                if (suppressRemote.current[i]) return;
                const userShapes = onlyUserBoardShapes(shapes);
                const by = user?.uid || null;
                let scope = target.type;
                let id = target.id;
                // When watching a student who is in a room, the student's BoardAnnotationSync
                // listens to boardAnnotations/rooms/<roomId>. Route annotations there so
                // Admin->Student drawing sync works regardless of watch mode.
                if (target.type === "student") {
                  const live = deps.liveBoardsMap?.[target.id];
                  if (live?.roomId) {
                    scope = "room";
                    id = live.roomId;
                  }
                }
                writeBoardAnnotations({
                  scope, id, shapes: userShapes, by,
                }).catch((err) => {
                  reportSyncError("Board annotation", err);
                });
                // Keep rooms/<roomId>/board.drawings as the canonical fast path so
                // applyRemoteBoardState can apply drawings on the receiving end.
                if (scope === "room") {
                  updateRoomDrawings(id, userShapes, by).catch((error) => reportSyncError("Room annotation mirror", error));
                }
              }
            },
            events: {
              move: (orig, dest) => {
                const chess = games.current[i];
                const move = chess.move({ from: orig, to: dest, promotion: "q" });
                if (!move) {
                  grounds.current[i]?.set({ fen: chess.fen(), movable: { dests: getDests(chess) } });
                  return;
                }
                appendMoveHistory(i, {
                  san: move.san,
                  fen: move.after || chess.fen(),
                  from: move.from,
                  to: move.to
                });
                grounds.current[i]?.set({ lastMove: [move.from, move.to] });
                grounds.current[i]?.set({ fen: chess.fen(), turnColor: chess.turn() === "w" ? "white" : "black", movable: { dests: getDests(chess) } });
                lastFensRef.current[i] = chess.fen();
                lastMovesRef.current[i] = [move.from, move.to];
                scheduleAnalyze(i);
                const target = watchTargets.current[i];
                const drawings = grounds.current[i]?.state?.drawable?.shapes || [];
                if (target?.type === "room") {
                  updateRoomBoard(target.id, chess.fen(), user?.uid || null, drawings, null, [move.from, move.to])
                    .catch((error) => reportSyncError("Room board move", error));
                } else if (target?.type === "student") {
                  setTeacherStudentBoard({
                    studentUid: target.id,
                    expectedGeneration: deps.liveBoardsMap?.[target.id]?._generation,
                    fen: chess.fen(),
                    drawings,
                    lastMove: [move.from, move.to],
                    lastSan: move.san,
                    moveHistory: getMoveHistory(i),
                    state: getHistoryState(i)
                  }).catch((error) => reportSyncError("Student board move", error));
                }
              }
            }
          });
          // Ensure pieces are painted after any layout jitter — explicitly set fen and redraw.
          try {
            const g = grounds.current[i];
            if (g) {
              // ensure fen applied and force a redraw after a short delay
              g.set({
                fen: games.current[i].fen(),
                lastMove: Array.isArray(lastMovesRef.current[i]) ? lastMovesRef.current[i] : []
              });
               setTimeout(() => {
                  try {
                    g.set({ lastMove: Array.isArray(lastMovesRef.current[i]) ? lastMovesRef.current[i] : [] });
                    g.redrawAll && g.redrawAll();
                  } catch {}
                }, 50);
            }
          } catch {}
        });
      });
    };

    for (let i = boardCount; i < ADMIN_MAX_BOARDS; i += 1) {
      if (grounds.current[i]) grounds.current[i].destroy();
      grounds.current[i] = null;
    }
    boardRefs.current.forEach((el, i) => {
      if (!el || i >= boardCount || grounds.current[i]) return;
      initBoard(i, 0);
    });
  }, [user, boardCount]); // Initialize added boards and remove only hidden boards

  useLayoutEffect(() => {
    const syncBoardWidths = () => {
      for (let i = 0; i < boardCountRef.current; i += 1) {
        const el = boardRefs.current[i];
        if (!el) continue;
        const parentWidth = el.parentElement?.clientWidth;
        if (!parentWidth) continue;
        const applied = Math.min(sizesRef.current[i], parentWidth);
        const dimension = `${applied}px`;
        if (el.style.width === dimension && el.style.height === dimension) continue;
        el.style.width = dimension;
        el.style.height = dimension;
        grounds.current[i]?.redrawAll();
      }
    };

    const observer = typeof ResizeObserver === "function"
      ? new ResizeObserver(syncBoardWidths)
      : null;
    for (let i = 0; i < boardCount; i += 1) {
      const parent = boardRefs.current[i]?.parentElement;
      if (parent) observer?.observe(parent);
    }
    window.addEventListener("resize", syncBoardWidths);
    syncBoardWidths();

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncBoardWidths);
    };
  }, [boardCount]);

  useLayoutEffect(() => () => {
    grounds.current.forEach((ground, i) => {
      if (ground) ground.destroy();
      grounds.current[i] = null;
    });
  }, []);

  return {
    boardRefs,
    boardRefSetters,
    grounds,
    games,
    sizes,
    setSizes,
    syncError,
    clearSyncError: () => setSyncError(""),
    resize,
    flip,
    suppressRemoteRef: suppressRemote,
    sizesRef
  };
}
