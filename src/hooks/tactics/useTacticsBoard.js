import { useRef, useState } from "react";
import { updateLiveBoard } from "../../services/firebase";
import { getDests } from "../../components/tactics/puzzleUtils.js";
import { AUTO_MOVE_DELAY_MS } from "../../constants/tacticsConstants.js";

// Tactics page — board/engine state, refs and board-manipulation functions (effect-free).
// Extracted verbatim from src/pages/tactics.jsx (phase H2 of
// .kilo/plans/tactics-refactor-plan.md, hook §5/§8/§9 — the LARGEST Stage-3 hook, called
// second in the effect-free order §12: Identity → Board → Stats → Queue → Session → Mirror).
//
// OWNS NO EFFECTS. Not one `useEffect` lives here: E05/E06/E07 (board+engine init) stay in
// tactics.jsx until phase K4 and E15 (guides redraw) until K10. Because this hook registers
// zero effects, the 22-effect inventory and its relative order (§10/§12) are provably
// untouched by this phase.
//
// OWNS (state, §8): boardSize, orientation, showSettings, showGuides, drawings,
// promotionRequest.
// OWNS (refs, §9): boardRef, chessRef, groundRef, tacticsEngineRef, autoTimerRef, redoRef,
// drawingsRef, lastMoveRef, showGuidesRef.
// OWNS (functions): updateGround, applyMoveToken, pushLiveBoard, scheduleAutoMove,
// performAutoMove, handlePromotionChoice, cancelPromotion, handleFlip, handleUndo, handleRedo,
// handleResize — all copied byte-for-byte from the page body.
//
// HOOK-SLOT NOTE: these declarations were scattered across the page body (board refs at the
// top, orientation/showSettings/showGuides mid-body, drawings lower still). Consolidating them
// into one hook call changes the relative order of the `useState`/`useRef` slots. That is
// behaviorally inert — React only requires the hook order be identical on EVERY render of the
// component, which it is, and each slot keeps its own initial value. What must not change is
// the `useEffect` order, and this hook adds none. The initial values are preserved exactly:
// boardSize 420, orientation "white", showSettings false, showGuides false, drawings [],
// promotionRequest null, redoRef [], drawingsRef [], lastMoveRef [], showGuidesRef false, and
// null for the four handle refs.
//
// CROSS-HOOK DEPENDENCIES are passed in as arguments (§12/§32: "never via reordered closure
// capture"), because they are owned by other hooks:
//   user                  — identity (H1); read by pushLiveBoard.
//   getMirrorRefs         — mirror (H6): `suppressLiveWriteRef`, the pushLiveBoard write guard,
//                           is owned by useTacticsMirror, which §12 fixes AFTER this hook, so it
//                           arrives through this call-time accessor (invoked only from INSIDE
//                           `pushLiveBoard`). It resolves to the identical ref object, so the
//                           guard behaves exactly as before.
//   getQueueApi           — queue (H4): `movesRef`, `formatRef`, `moveIndexRef` and
//                           `setMoveIndex` live in useTacticsQueue, which §12 fixes AFTER this
//                           hook, so they cannot be passed by value at call time. `getQueueApi`
//                           is a call-site arrow invoked only from INSIDE `applyMoveToken` and
//                           `performAutoMove` — i.e. at call time, after render, reading exactly
//                           the bindings the original inline closures read. The two added
//                           destructuring lines are additive; every statement that follows is
//                           preserved byte-for-byte.
// LAZY CALLBACKS: `finishPuzzle` and `completePlayerMove` are declared LOWER in the page body
// than this hook call, so passing them directly would hit a `const` temporal-dead-zone
// ReferenceError at hook-call time. They are therefore passed as thin arrow wrappers created at
// the call site (`() => finishPuzzle()`), which close over the very same render binding and
// resolve it only when invoked — after render, exactly as the original inline closures did.
// Semantics are identical; only the moment of dereference moves from render-time to call-time.
//
// PRESERVED DEFECTS (§22, byte-for-byte):
//   B3 — `updateGround` still reads the `orientation` STATE closure, not a ref. The mount-time
//        Chessground `events.move` handler (E05, deps `[user?.uid]`) captures the mount-render
//        `handlePlayerMove`, which captures the mount-render `updateGround`, which closes over
//        the mount `orientation` ("white"). After `handleFlip` the live-board path keeps
//        applying the stale "white". Relocating `updateGround` into this hook does NOT change
//        that: it is still a per-render arrow closing over the same per-render `orientation`,
//        and the page still captures it from the same render. NOT fixed — do not add a
//        `orientationRef` here.
//   B6 — `lastMoveRef` is declared and never written. Preserved (do not delete).
// `handleFlip` likewise still writes only `setOrientation` + `ground.set({orientation})`
// without touching a ref, keeping B3 reachable exactly as before.
export function useTacticsBoard({
  user,
  getMirrorRefs,
  getQueueApi,
  finishPuzzle,
  completePlayerMove
}) {
  const boardRef = useRef(null);
  const chessRef = useRef(null);
  const groundRef = useRef(null);
  const tacticsEngineRef = useRef(null);
  const autoTimerRef = useRef(null);
  const redoRef = useRef([]);
  const drawingsRef = useRef([]);
  const lastMoveRef = useRef([]);
  const showGuidesRef = useRef(false);

  const [boardSize, setBoardSize] = useState(420);
  const [promotionRequest, setPromotionRequest] = useState(null);
  const [orientation, setOrientation] = useState("white");
  const [showSettings, setShowSettings] = useState(false);
  const [showGuides, setShowGuides] = useState(false);
  const [drawings, setDrawings] = useState([]);

  const updateGround = (allowUserMove = true) => {
    const chess = chessRef.current;
    const ground = groundRef.current;
    if (!chess || !ground) return;
    ground.set({
      orientation,
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      movable: {
        free: false,
        color: allowUserMove ? (chess.turn() === "w" ? "white" : "black") : "both",
        dests: allowUserMove ? getDests(chess) : new Map(),
        showDests: !!showGuidesRef.current
      }
    });
  };

  const applyMoveToken = (token) => {
    const { formatRef } = getQueueApi();
    const chess = chessRef.current;
    if (!chess) return null;
    if (formatRef.current === "uci") {
      const from = token.slice(0, 2);
      const to = token.slice(2, 4);
      const promotion = token.length >= 5 ? token[4] : undefined;
      const move = chess.move({ from, to, promotion });
      if (move) redoRef.current = [];
      if (move && groundRef.current) {
        groundRef.current.set({ lastMove: [move.from, move.to] });
      }
      return move;
    }
    const move = chess.move(token);
    if (move) redoRef.current = [];
    if (move && groundRef.current) {
      groundRef.current.set({ lastMove: [move.from, move.to] });
    }
    return move;
  };

  const pushLiveBoard = (fen, lastMove = null) => {
    const { suppressLiveWriteRef } = getMirrorRefs();
    if (!user?.uid) return;
    if (suppressLiveWriteRef.current) return;

    const payload = {
      fen,
      drawings: drawingsRef.current || [],
      source: "student",
      page: "tactics"
    };

    // Only include lastMove in the payload if it was explicitly provided.
    // This prevents the useEffect call from sending a stale ref value,
    // as it calls this function with lastMove = null.
    if (Array.isArray(lastMove)) {
      payload.lastMove = lastMove;
    }

    updateLiveBoard(user.uid, payload).catch(() => {});
  };

  const scheduleAutoMove = () => {
    clearTimeout(autoTimerRef.current);
    autoTimerRef.current = setTimeout(() => {
      performAutoMove();
    }, AUTO_MOVE_DELAY_MS);
  };

  const performAutoMove = () => {
    const { movesRef, moveIndexRef, setMoveIndex } = getQueueApi();
    const chess = chessRef.current;
    if (!chess) return;
    const expected = movesRef.current[moveIndexRef.current];
    if (!expected) return;
    const move = applyMoveToken(expected);
    if (!move) return;
    const nextIndex = moveIndexRef.current + 1;
    setMoveIndex(nextIndex);
    moveIndexRef.current = nextIndex;
    updateGround(false);
    pushLiveBoard(chess.fen(), [move.from, move.to]);
    if (nextIndex < movesRef.current.length) {
      if (nextIndex % 2 === 1) {
        updateGround(true);
      } else {
        scheduleAutoMove();
      }
    } else {
      finishPuzzle();
    }
  };

  const handlePromotionChoice = (piece) => {
    const req = promotionRequest;
    setPromotionRequest(null);
    if (!req) return;
    completePlayerMove(req.orig, req.dest, piece, req.expectedMove);
  };

  const cancelPromotion = () => {
    setPromotionRequest(null);
    updateGround(true);
  };

  const handleFlip = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    const ground = groundRef.current;
    const next = orientation === "white" ? "black" : "white";
    setOrientation(next);
    if (ground) ground.set({ orientation: next });
  };

  const handleUndo = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    const chess = chessRef.current;
    if (!chess) return;
    const move = chess.undo();
    if (!move) return;
    redoRef.current.push(move);
    updateGround(true);
  };

  const handleRedo = () => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    const chess = chessRef.current;
    if (!chess) return;
    const move = redoRef.current.pop();
    if (!move) return;
    chess.move(move);
    updateGround(true);
  };

  const handleResize = (e) => {
    if (getMirrorRefs().boardControlsLockedRef.current) return;
    const size = Number(e.target.value);
    setBoardSize(size);
    if (boardRef.current) {
      boardRef.current.style.width = `${size}px`;
      boardRef.current.style.height = `${size}px`;
    }
    requestAnimationFrame(() => {
      groundRef.current?.state?.dom?.bounds?.clear?.();
      groundRef.current?.redrawAll?.();
    });
  };

  return {
    boardRef,
    chessRef,
    groundRef,
    tacticsEngineRef,
    autoTimerRef,
    redoRef,
    drawingsRef,
    lastMoveRef,
    showGuidesRef,
    boardSize,
    setBoardSize,
    promotionRequest,
    setPromotionRequest,
    orientation,
    setOrientation,
    showSettings,
    setShowSettings,
    showGuides,
    setShowGuides,
    drawings,
    setDrawings,
    updateGround,
    applyMoveToken,
    pushLiveBoard,
    scheduleAutoMove,
    performAutoMove,
    handlePromotionChoice,
    cancelPromotion,
    handleFlip,
    handleUndo,
    handleRedo,
    handleResize
  };
}
