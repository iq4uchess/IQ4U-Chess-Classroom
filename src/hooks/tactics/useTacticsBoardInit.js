import { useEffect } from "react";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { updateLiveBoard, writeBoardAnnotations } from "../../services/firebase";
import { createTacticsEngine } from "../../components/tactics/TacticsEngine.js";
import { getDests } from "../../components/tactics/puzzleUtils.js";
import { onlyUserBoardShapes } from "../../utils/boardAnnotations.js";

// Tactics page — E05/E06/E07: board + engine bootstrap (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K4 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the fourth Stage-4 phase and the one rated
// **High** risk in §21: it owns the Chessground mount (StrictMode double-init), the
// `events.move` → `handlePlayerMove` closure capture, and the Stockfish engine lifecycle.
//
// OWNS (effects, §10 — one contiguous run, relative order preserved):
//   E05 — `new Chess()` into `chessRef` + `Chessground(boardRef.current, {...})` into `groundRef`,
//         wiring `drawable.onChange` (drawings mirror + `updateLiveBoard` + boardAnnotations write) and
//         `events.move` → `handlePlayerMove`. Deps `[user?.uid]`.
//         Cleanup: `clearTimeout(autoTimerRef.current)`.
//   E06 — `setTimeout(0)` bounds-clear + `redrawAll` + `set({coordinates, drawable})`.
//         Deps `[boardSize]`. Cleanup: `clearTimeout(id)`.
//   E07 — `createTacticsEngine()` → `tacticsEngineRef`. Deps `[]`.
//         Cleanup: `cancelled = true`, `engine.destroy()`, `tacticsEngineRef.current = null`.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 4
// — "after board state" — i.e. immediately after `useTacticsPuzzleSets` (K3, E04) and before the
// live-board push run (E08-E10, still inline until K5). E05/E06/E07 therefore remain the 5th,
// 6th and 7th effects of the 22-effect sequence, in that order, with unchanged dependency arrays
// and unchanged cleanup.
//
// MOUNT-TIME CLOSURE CONTRACT (why `handlePlayerMove` is passed as a function argument):
// `handlePlayerMove` is declared BELOW this call site in the page body (a `const` arrow), so it
// cannot be passed by value. The orchestrator passes a wrapper arrow
// `(orig, dest) => handlePlayerMove(orig, dest)`. React runs the mount effect with the wrapper
// created during the mount render, and that wrapper closes over the mount-render
// `handlePlayerMove` — byte-for-byte the same binding the inline `events.move` handler captured
// before this extraction. No stale/fresh-closure semantics change (see B3 below).
//
// PRESERVED DEFECTS (§22, byte-for-byte — none fixed):
//   B3 — Stale-closure Flip. `events.move` is captured once at the E05 mount (deps `[user?.uid]`)
//        and reaches the mount-render `handlePlayerMove` → `updateGround`, which closes over the
//        mount-render `orientation` ("white"). After a Flip the live-board path keeps applying
//        the stale orientation. Relocated verbatim, NOT fixed; the argument-passing scheme above
//        deliberately reproduces the same capture.
//   B6 — `lastMoveRef` remains declared-but-never-written in useTacticsBoard (H2); nothing here
//        writes it either. Preserved.
// Also preserved verbatim: the `roomId: null` field and the un-prettified line formatting of the
// `updateLiveBoard(...)` call inside `drawable.onChange`, the hard-coded `orientation: "white"`
// at mount (the flip is applied later by `updateGround`), and E06's dependency on `boardSize`
// only (it does not react to `showGuides` — that is E15/K10's job).
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   identity (H1): user
//   board    (H2): boardRef, chessRef, groundRef, tacticsEngineRef, autoTimerRef, drawingsRef,
//                  showGuidesRef, setDrawings, boardSize
//   mirror   (H6): suppressLiveWriteRef
//   page body    : handlePlayerMove (wrapper arrow — see the closure contract above)
//
// OWNS NO STATE and NO REFS.
export function useTacticsBoardInit({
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
  handlePlayerMove,
  onEngineError
}) {
  // E05 — chess.js + Chessground mount, drawable/live-board sync and move wiring.
  useEffect(() => {
    const chess = new Chess();
    chessRef.current = chess;
    groundRef.current = Chessground(boardRef.current, {
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      orientation: "white",
      coordinates: true,
      draggable: {
        enabled: true,
        deleteOnDropOff: false
      },
      movable: {
        free: false,
        color: "both",
        dests: getDests(chess),
        showDests: !!showGuidesRef.current
      },
      selectable: {
        enabled: true
      },
      drawable: {
        enabled: true,
        visible: true,
        onChange: (shapes) => {
          const nextDrawings = shapes || [];
          drawingsRef.current = nextDrawings;
          setDrawings(nextDrawings);
          if (!user?.uid) return;
          if (suppressLiveWriteRef.current) return;
          writeBoardAnnotations({
            scope: "student",
            id: user.uid,
            shapes: onlyUserBoardShapes(nextDrawings),
            by: user.uid
          }).catch((err) => {
            console.warn("[boardAnnotation] Tactics write failed", err?.code || err);
          });
updateLiveBoard(user.uid, { roomId: null,
            fen: chess.fen(),
            drawings: drawingsRef.current,
            source: "student",
            page: "tactics"
          }).catch(() => {});
        }
      },
      events: {
        move: (orig, dest) => {
          handlePlayerMove(orig, dest);
        }
      }
    });

    return () => {
      clearTimeout(autoTimerRef.current);
    };
  }, [user?.uid]);

  // E06 — deferred redraw whenever the board size changes.
  useEffect(() => {
    const id = setTimeout(() => {
      groundRef.current?.state?.dom?.bounds?.clear?.();
      groundRef.current?.redrawAll?.();
      if (groundRef.current?.set) {
        groundRef.current.set({
          coordinates: true,
          drawable: { enabled: true, visible: true }
        });
      }
    }, 0);
    return () => clearTimeout(id);
  }, [boardSize]);

  // E07 — Stockfish tactics engine lifecycle.
  useEffect(() => {
    let cancelled = false;
    let engine = null;
    createTacticsEngine()
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        engine = created;
        tacticsEngineRef.current = created;
      })
      .catch((error) => {
        if (!cancelled) onEngineError?.(error);
      });
    return () => {
      cancelled = true;
      if (engine) engine.destroy();
      tacticsEngineRef.current = null;
    };
  }, []);
}
