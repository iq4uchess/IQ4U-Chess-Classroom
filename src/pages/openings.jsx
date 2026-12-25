import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";
import "./styles/play.css";

function getDests(chess) {
  const dests = new Map();
  if (!chess) return dests;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const squares =
    chess.SQUARES ||
    Chess.SQUARES ||
    files.flatMap((f) => ranks.map((r) => `${f}${r}`));
  squares.forEach((s) => dests.set(s, []));
  squares.forEach((s) => {
    const moves = chess.moves({ square: s, verbose: true });
    if (moves.length) dests.set(s, moves.map((m) => m.to));
  });
  return dests;
}

export default function Openings() {
  const boardRef = useRef(null);
  const chessRef = useRef(null);
  const groundRef = useRef(null);
  const redoRef = useRef([]);
  const drawingsRef = useRef([]);
  const [boardSize, setBoardSize] = useState(420);
  const [orientation, setOrientation] = useState("white");
  usePlayTouchAnnotations({ boardRef, groundRef, drawingsRef, userUid: "openings-local" });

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
        showDests: true
      },
      selectable: {
        enabled: true
      },
      drawable: { enabled: true, visible: true, shapes: [] },
      events: {
        move: (orig, dest) => {
          const move = chess.move({ from: orig, to: dest, promotion: "q" });
          if (!move) {
            groundRef.current?.set({ fen: chess.fen() });
            return;
          }
          redoRef.current = [];
          groundRef.current?.set({
            fen: chess.fen(),
            turnColor: chess.turn() === "w" ? "white" : "black",
            movable: { dests: getDests(chess) },
            lastMove: [move.from, move.to]
          });
        }
      }
    });
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      groundRef.current?.state?.dom?.bounds?.clear?.();
      groundRef.current?.redrawAll?.();
    }, 0);
    return () => clearTimeout(id);
  }, [boardSize]);

  const handleResize = (e) => {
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

  const handleFlip = () => {
    const next = orientation === "white" ? "black" : "white";
    setOrientation(next);
    groundRef.current?.set({ orientation: next });
  };

  const handleUndo = () => {
    const chess = chessRef.current;
    if (!chess) return;
    const move = chess.undo();
    if (!move) return;
    redoRef.current.push(move);
    groundRef.current?.set({
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      movable: { dests: getDests(chess) }
    });
  };

  const handleRedo = () => {
    const chess = chessRef.current;
    if (!chess) return;
    const move = redoRef.current.pop();
    if (!move) return;
    chess.move(move);
    groundRef.current?.set({
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      movable: { dests: getDests(chess) }
    });
  };

  return (
    <div className="play-page">
      <div className="board-wrapper" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <label style={{ marginBottom: 8 }}>Board Size</label>
        <input
          type="range"
          min="260"
          max="900"
          value={boardSize}
          onChange={handleResize}
          style={{ width: "80%", maxWidth: 900 }}
        />

        <div className="board-controls" style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginBottom: 8, alignItems: "center" }}>
          <button onClick={handleUndo}>Undo</button>
          <button onClick={handleRedo}>Redo</button>
          <button onClick={handleFlip}>Flip</button>
          <button disabled title="No opening list loaded">Previous</button>
          <button disabled title="No opening list loaded">Next</button>
        </div>

        <div
          ref={boardRef}
          className="chessboard-container"
          style={{
            width: boardSize,
            height: boardSize,
            maxWidth: "calc(100vw - 48px)",
            maxHeight: "calc(100vw - 48px)"
          }}
        />
      </div>
    </div>
  );
}
