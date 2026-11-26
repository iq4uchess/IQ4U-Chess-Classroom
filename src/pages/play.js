import { Chess } from "chess.js";
import { Chessground } from "chessground";

/* ================= INTERNAL STATE ================= */

let chess = null;
let ground = null;
let history = [];
let historyMoves = [];
let redoStack = [];
let currentOrientation = "white";
let onMoveCallback = null;
let onPromotionRequest = null;
let pendingPromotion = null;
let showGuides = false;
let onUpdateNotationRef = null;
let onBoardChange = null;
let onDrawableChange = null;
let playerColor = "local"; // "white" | "black" | "spectator" | "local"
let viewOnly = false;
let previewFen = null;
let editorMode = false;
let selectedEditorPiece = null;

/* ================= HELPERS ================= */

function getSquares() {
  const squares = chess?.SQUARES || Chess?.SQUARES;
  if (Array.isArray(squares) && squares.length) return squares;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const list = [];
  for (const r of ranks) {
    for (const f of files) {
      list.push(`${f}${r}`);
    }
  }
  return list;
}

function getDests() {
  const dests = new Map();
  if (!chess) return dests;
  const squares = getSquares();
  squares.forEach((s) => dests.set(s, []));
  squares.forEach((s) => {
    const moves = chess.moves({ square: s, verbose: true });
    if (moves.length) dests.set(s, moves.map((m) => m.to));
  });
  return dests;
}

function isPromotionMove(orig, dest) {
  const piece = chess.get(orig);
  if (!piece || piece.type !== "p") return false;
  return (piece.color === "w" && dest.endsWith("8")) || (piece.color === "b" && dest.endsWith("1"));
}

function canMoveSide() {
  if (viewOnly || previewFen || editorMode) return false;
  if (playerColor === "spectator") return false;
  return true;
}

function movableColor() {
  if (editorMode) return "both";
  if (playerColor === "white" || playerColor === "black") return playerColor;
  return chess.turn() === "w" ? "white" : "black";
}

function updateGround() {
  if (!ground || !chess) return;
  const allowMoves = !viewOnly && !previewFen;
  ground.set({
    fen: previewFen || chess.fen(),
    orientation: currentOrientation,
    turnColor: chess.turn() === "w" ? "white" : "black",
    viewOnly: !!previewFen || viewOnly,
    draggable: {
      enabled: editorMode || allowMoves,
      deleteOnDropOff: !!editorMode
    },
    movable: {
      free: !!editorMode,
      color: allowMoves ? "both" : "both",
      dests: allowMoves ? getDests() : new Map(),
      showDests: !!showGuides
    },
    selectable: {
      enabled: true
    },
    drawable: {
      enabled: true,
      visible: true
    }
  });
}

function applyMove(orig, dest, promotion) {
  const move = chess.move({
    from: orig,
    to: dest,
    promotion: promotion || "q"
  });

  if (!move) {
    updateGround();
    return false;
  }

  history.push(move.san);
  historyMoves.push({ san: move.san, fen: chess.fen() });
  redoStack = [];
  if (typeof onUpdateNotationRef === "function") {
    try {
      onUpdateNotationRef();
    } catch {}
  }
  updateGround();
  if (typeof onMoveCallback === "function") {
    try {
      onMoveCallback(chess.fen(), move.san);
    } catch {}
  }
  if (typeof onBoardChange === "function") {
    try {
      onBoardChange(chess.fen());
    } catch {}
  }
  return true;
}

/* ================= INIT / DESTROY ================= */

export function initChess(boardRef, size, onUpdateNotation, onMoveSync) {
  if (ground?.destroy) {
    try {
      ground.destroy();
    } catch {}
  }
  ground = null;
  chess = new Chess();
  history = [];
  historyMoves = [];
  redoStack = [];
  onMoveCallback = onMoveSync || null;
  onUpdateNotationRef = onUpdateNotation || null;
  pendingPromotion = null;
  showGuides = false;
  viewOnly = false;
  previewFen = null;
  editorMode = false;
  selectedEditorPiece = null;

  ground = Chessground(boardRef.current, {
    fen: chess.fen(),
    turnColor: chess.turn() === "w" ? "white" : "black",
    orientation: currentOrientation,
    coordinates: true,
    draggable: {
      enabled: true,
      deleteOnDropOff: false
    },
    movable: {
      free: false,
      color: chess.turn() === "w" ? "white" : "black",
      dests: getDests(),
      showDests: !!showGuides
    },
    selectable: {
      enabled: true
    },
    drawable: {
      enabled: true,
      visible: true,
      onChange: (shapes) => {
        if (typeof onDrawableChange === "function") {
          try {
            onDrawableChange(shapes || []);
          } catch {}
        }
      }
    },
    events: {
      move: (orig, dest) => {
        if (editorMode) {
          const piece = chess.get(orig);
          if (!piece) return;
          chess.remove(orig);
          chess.remove(dest);
          chess.put(piece, dest);
          history = [];
          historyMoves = [];
          redoStack = [];
          updateGround();
          if (typeof onUpdateNotationRef === "function") onUpdateNotationRef();
          return;
        }
        if (viewOnly || previewFen || playerColor === "spectator") {
          updateGround();
          return;
        }
        if (isPromotionMove(orig, dest)) {
          pendingPromotion = { orig, dest };
          if (typeof onPromotionRequest === "function") {
            try {
              onPromotionRequest({ orig, dest, color: chess.turn() === "w" ? "white" : "black" });
            } catch {}
          }
          updateGround();
          return;
        }
        applyMove(orig, dest, "q");
      },
      dropOff: (orig) => {
        if (!editorMode) return;
        if (!chess) return;
        chess.remove(orig);
        history = [];
        historyMoves = [];
        redoStack = [];
        updateGround();
        if (typeof onUpdateNotationRef === "function") onUpdateNotationRef();
      },
      select: (square) => {
        if (!editorMode) return;
        handleEditorSquare(square);
      }
    }
  });

  updateGround();
}

export function destroyBoard() {
  if (ground?.destroy) {
    try {
      ground.destroy();
    } catch {}
  }
  ground = null;
}

/* ================= BOARD ACTIONS ================= */

export function undoMove() {
  if (!chess) return;
  const move = chess.undo();
  if (!move) return;
  redoStack.push(move);
  history.pop();
  historyMoves.pop();
  updateGround();
}

export function redoMove() {
  if (!chess) return;
  const move = redoStack.pop();
  if (!move) return;
  chess.move(move);
  history.push(move.san);
  historyMoves.push({ san: move.san, fen: chess.fen() });
  updateGround();
}

export function resetBoard() {
  if (!chess) return;
  chess.reset();
  history = [];
  historyMoves = [];
  redoStack = [];
  pendingPromotion = null;
  previewFen = null;
  updateGround();
}

export function clearBoard() {
  if (!chess) return;
  chess.clear();
  history = [];
  historyMoves = [];
  redoStack = [];
  pendingPromotion = null;
  previewFen = null;
  updateGround();
  if (typeof onUpdateNotationRef === "function") onUpdateNotationRef();
}

export function loadFen(fen) {
  if (!chess) return;
  try {
    chess.load(fen);
    history = [];
    historyMoves = [];
    redoStack = [];
    pendingPromotion = null;
    previewFen = null;
    updateGround();
  } catch {
    alert("Invalid FEN");
  }
}

export function applyUciMove(uci) {
  if (!chess || !uci || uci.length < 4) return false;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return applyMove(from, to, promotion);
}

export function flipBoardSide() {
  currentOrientation = currentOrientation === "white" ? "black" : "white";
  if (ground) ground.set({ orientation: currentOrientation });
}

/* ================= DATA ================= */

export function getSanHistory() {
  return [...history];
}

export function getMoveHistory() {
  return [...historyMoves];
}

export function getFen() {
  return chess ? chess.fen() : null;
}

export function getTurn() {
  return chess ? chess.turn() : "w";
}

export function isGameOver() {
  if (!chess) return false;
  if (typeof chess.isGameOver === "function") return chess.isGameOver();
  return chess.isCheckmate() || chess.isDraw();
}

/* ================= SETTINGS ================= */

export function setMoveCallback(callback) {
  onMoveCallback = callback;
}

export function setPlayerColor(color) {
  playerColor = color || "local";
  updateGround();
}

export function setPromotionCallback(callback) {
  onPromotionRequest = callback;
}

export function promotePending(piece) {
  if (!pendingPromotion) return;
  const { orig, dest } = pendingPromotion;
  pendingPromotion = null;
  applyMove(orig, dest, piece);
}

export function cancelPromotion() {
  if (!pendingPromotion) return;
  pendingPromotion = null;
  updateGround();
}

export function setShowGuides(value) {
  showGuides = !!value;
  updateGround();
}

export function setEditorMode(value) {
  editorMode = !!value;
  updateGround();
}

export function setEditorPiece(pieceCode) {
  selectedEditorPiece = pieceCode || null;
}

export function setPieceAt(square, pieceCode) {
  if (!chess || !square) return;
  history = [];
  historyMoves = [];
  redoStack = [];

  if (!pieceCode || pieceCode === "x") {
    chess.remove(square);
    updateGround();
    if (typeof onUpdateNotationRef === "function") onUpdateNotationRef();
    return;
  }

  const color = pieceCode[0] === "w" ? "w" : "b";
  const typeMap = { P: "p", N: "n", B: "b", R: "r", Q: "q", K: "k" };
  const type = typeMap[pieceCode[1]];
  if (!type) return;
  chess.remove(square);
  chess.put({ type, color }, square);
  updateGround();
  if (typeof onUpdateNotationRef === "function") onUpdateNotationRef();
}

export function handleEditorSquare(square) {
  if (!editorMode || !square || !selectedEditorPiece) return;
  setPieceAt(square, selectedEditorPiece);
}

export function setViewOnly(value) {
  viewOnly = !!value;
  updateGround();
}

export function setPreviewFen(fen) {
  previewFen = fen || null;
  updateGround();
}

export function clearPreviewFen() {
  previewFen = null;
  updateGround();
}

export function setBoardChangeCallback(callback) {
  onBoardChange = callback;
}

export function setDrawableCallback(callback) {
  onDrawableChange = callback;
}

export function setDrawings(shapes) {
  if (!ground) return;
  ground.set({
    drawable: {
      shapes: shapes || []
    }
  });
}

export function redrawBoard() {
  if (!ground) return;
  try {
    ground.redrawAll();
  } catch {}
}

export function refreshBoardBounds() {
  if (!ground) return;
  try {
    ground.state?.dom?.bounds?.clear?.();
  } catch {}
  try {
    ground.redrawAll();
  } catch {}
}

export function getSquareFromClient(boardEl, clientX, clientY) {
  if (!boardEl) return null;
  const target = boardEl.querySelector(".cg-board") || boardEl;
  const rect = target.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return null;
  }
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const boardX = (x / rect.width) * 8;
  const boardY = (y / rect.height) * 8;
  const fileIndex = Math.min(7, Math.max(0, Math.floor(boardX)));
  const rankIndex = Math.min(7, Math.max(0, Math.floor(boardY)));
  const fileFrac = boardX - fileIndex;
  const rankFrac = boardY - rankIndex;
  if (fileFrac < 0.25 || fileFrac > 0.75 || rankFrac < 0.25 || rankFrac > 0.75) {
    return null;
  }

  let file = fileIndex;
  let rank = rankIndex;
  if (currentOrientation === "white") {
    rank = 7 - rankIndex;
  } else {
    file = 7 - fileIndex;
  }

  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  return `${files[file]}${ranks[rank]}`;
}

export function getDebugState() {
  return {
    playerColor,
    editorMode,
    viewOnly,
    previewFen: !!previewFen,
    turn: chess ? chess.turn() : null
  };
}
