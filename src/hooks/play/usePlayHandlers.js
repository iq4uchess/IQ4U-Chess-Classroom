// Play board/UI handlers (extracted from src/pages/play.jsx in refactor phase H9).
//
// Owns the EFFECT-FREE board/UI action functions: handleUndo, handleRedo, handleClear,
// handleFlip, handleNotationSelect, handleLoadFen, loadPosition, handleBoardDrop.
// It is EFFECT-FREE. The cross-hook functions it calls (updateNotation, updateGround,
// pushLive, syncRoomBoard, resetPositionPlayState from usePlayBoardCore; triggerAiMoveSoon
// from usePlayAiEngine; requestAction from firebase) are passed through the single `deps`
// object captured by the render in which each function is created. Because the functions are
// recreated every render and are only invoked from event handlers / the JSX render (never from a
// mount-only effect), they read the current-render values — identical to the original
// `const fn = () => {}` closures that were also recreated each render. No value is read through a
// depsRef indirection, so no behavior is "fixed" by accident. Known defects D9 (Undo/Redo inert
// after game end) and D14 (sentinel re-select inert) are preserved verbatim.
import { requestAction } from "../../services/firebase";
import { DEFAULT_FEN } from "../../constants/playConstants.js";

export function usePlayHandlers(deps) {
  const handleUndo = () => {
    if (deps.boardControlsLockedRef.current) return;
    if (deps.undoLockedRef.current) return;
    if (deps.gameEndedRef.current) return;
    if (typeof deps.trainingDiscardIncompleteDraft === 'function') deps.trainingDiscardIncompleteDraft({ reason: 'undo', notice: '' });
    const chess = deps.chessRef.current;
    if (!chess) return;
    if (deps.currentRoom && deps.isParticipant && deps.paired) {
      if (deps.roomRequests?.undo) return;
      if (deps.moveHistory.length === 0) return;
      requestAction(deps.currentRoom, "undo", deps.user?.uid).catch((err) => {
        console.error("[play] failed to request undo", err?.code || err);
      });
      return;
    }
    const history = chess.history({ verbose: true });
    const humanColor = deps.aiHumanColor === "black" ? "b" : "w";
    const lastMove = history[history.length - 1];
    const previousMove = history[history.length - 2];
    const undoCount = deps.aiMode === "vs"
      && lastMove?.color !== humanColor
      && previousMove?.color === humanColor
      ? 2
      : 1;
    let undone = 0;
    for (let i = 0; i < undoCount; i += 1) {
      const move = chess.undo();
      if (!move) break;
      deps.redoRef.current.push(move);
      undone += 1;
    }
    if (!undone) return;
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    deps.syncRoomBoard(chess.fen(), deps.drawingsRef.current || []);
  };

  const handleRedo = () => {
    if (deps.boardControlsLockedRef.current) return;
    if (deps.gameEndedRef.current) return;
    if (typeof deps.trainingDiscardIncompleteDraft === 'function') deps.trainingDiscardIncompleteDraft({ reason: 'redo', notice: '' });
    const chess = deps.chessRef.current;
    if (!chess) return;
    if (deps.currentRoom && deps.isParticipant && deps.paired) {
      requestAction(deps.currentRoom, "redo", deps.user?.uid).catch(() => {});
      return;
    }
    const redoStack = deps.redoRef.current;
    const humanColor = deps.aiHumanColor === "black" ? "b" : "w";
    const topMove = redoStack[redoStack.length - 1];
    const nextMove = redoStack[redoStack.length - 2];
    const redoCount = deps.aiMode === "vs"
      && topMove?.color === humanColor
      && !!nextMove
      && nextMove.color !== humanColor
      ? 2
      : 1;
    let redone = 0;
    for (let i = 0; i < redoCount; i += 1) {
      const move = redoStack.pop();
      if (!move) break;
      try { chess.move(move); } catch { redoStack.push(move); break; }
      redone += 1;
    }
    if (!redone) return;
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    deps.syncRoomBoard(chess.fen(), deps.drawingsRef.current || []);
  };

  const handleClear = () => {
    if (deps.boardControlsLockedRef.current) return;
    if (typeof deps.trainingDiscardIncompleteDraft === 'function') deps.trainingDiscardIncompleteDraft({ reason: 'clear', notice: '' });
    const chess = deps.chessRef.current;
    if (!chess) return;
    chess.clear();
    deps.redoRef.current = [];
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess.fen();
    deps.resetPositionPlayState();
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    try { if (typeof window !== 'undefined' && window.__playTrainingResetForNewGame) window.__playTrainingResetForNewGame({ fenLoadedStart: false, keepIdentity: true }); } catch {}
  };

  const handleFlip = () => {
    if (deps.boardControlsLockedRef.current) return;
    const next = deps.orientation === "white" ? "black" : "white";
    deps.setOrientation(next);
    deps.groundRef.current?.set({ orientation: next });
  };

  const handleNotationSelect = (index) => {
    if (!deps.gameEndedRef.current) return;
    const chess = deps.chessRef.current;
    if (!chess) return;
    if (index < 0) {
      try { chess.load(DEFAULT_FEN); } catch {}
      if (deps.groundRef.current) deps.groundRef.current.set({ lastMove: [] });
      deps.setSelectedMoveIndex(-1);
      deps.updateGround();
      return;
    }
    const item = deps.moveHistory[index];
    if (!item?.fen) return;
    try { chess.load(item.fen); } catch { return; }
    if (deps.groundRef.current) {
      if (item.from && item.to) deps.groundRef.current.set({ lastMove: [item.from, item.to] });
      else deps.groundRef.current.set({ lastMove: [] });
    }
    deps.setSelectedMoveIndex(index);
    deps.updateGround();
  };

  const handleLoadFen = () => {
    if (deps.boardControlsLockedRef.current) return;
    const chess = deps.chessRef.current;
    if (!chess) return;
    try {
      chess.load(deps.fenInput);
      } catch {
      alert("Invalid FEN");
      return;
    }
    deps.redoRef.current = [];
    deps.resetPositionPlayState();
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess.fen();
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    if (typeof deps.trainingOnFenLoaded === 'function') deps.trainingOnFenLoaded(chess.fen());
    if (deps.aiMode !== "none") deps.triggerAiMoveSoon();
  };

  const loadPosition = (idx) => {
    if (deps.boardControlsLockedRef.current) return;
    if (!Array.isArray(deps.positionsList)) return;
    const p = deps.positionsList[idx];
    if (!p || !p.fen) return;
    const chess = deps.chessRef.current;
    if (!chess) return;
    try {
      chess.load(p.fen);
      } catch {
      try { chess.load(DEFAULT_FEN); } catch {}
    }
    deps.redoRef.current = [];
    deps.resetPositionPlayState();
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess.fen();
    deps.aiThinkingRef.current = false;
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    if (typeof deps.trainingOnFenLoaded === 'function') deps.trainingOnFenLoaded(chess.fen());
    if (deps.aiMode !== "none") deps.triggerAiMoveSoon();
    deps.setFenInput(p.fen || "");
    deps.setSelectedPositionIndex(idx);
  };

  const handleBoardDrop = (e) => {
    if (deps.boardControlsLockedRef.current) return;
    if (!deps.editorMode) return;
    e.preventDefault();
    const chess = deps.chessRef.current;
    if (!chess || !deps.boardRef.current) return;
    const data = e.dataTransfer.getData("text/plain");
    const pieceCode = data || deps.editorDragPieceRef.current;
    if (!pieceCode) return;
    const rect = deps.boardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
    const fileIndex = Math.min(7, Math.max(0, Math.floor((x / rect.width) * 8)));
    const rankIndex = Math.min(7, Math.max(0, Math.floor((y / rect.height) * 8)));
    let file = fileIndex;
    let rank = rankIndex;
    if (deps.orientation === "white") {
      rank = 7 - rankIndex;
    } else {
      file = 7 - fileIndex;
    }
    const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
    const square = `${files[file]}${ranks[rank]}`;
    if (pieceCode === "x") {
      chess.remove(square);
    } else {
      const color = pieceCode[0] === "w" ? "w" : "b";
      const typeMap = { P: "p", N: "n", B: "b", R: "r", Q: "q", K: "k" };
      const type = typeMap[pieceCode[1]];
      if (type) {
        chess.remove(square);
        chess.put({ type, color }, square);
      }
    }
    deps.redoRef.current = [];
    deps.resetPositionPlayState();
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess.fen();
    deps.updateNotation();
    deps.updateGround();
    deps.pushLive(chess.fen());
    if (deps.aiMode !== "none") deps.triggerAiMoveSoon();
  };

  return {
    handleUndo,
    handleRedo,
    handleClear,
    handleFlip,
    handleNotationSelect,
    handleLoadFen,
    loadPosition,
    handleBoardDrop
  };
}
