import { useState } from "react";
import { createRoot } from "react-dom/client";
import LazyTrainingPanel from "../../src/components/play/LazyTrainingPanel.jsx";

function Fixture() {
  const initiallyOpen = new URLSearchParams(location.search).has("open");
  const [open, setOpen] = useState(initiallyOpen);
  const [boardMoves, setBoardMoves] = useState(0);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open panel</button>
      <button onClick={() => setOpen(false)}>Close panel</button>
      <button data-testid="board-move" onClick={() => setBoardMoves((n) => n + 1)}>Move board piece ({boardMoves})</button>
      <LazyTrainingPanel open={open} playTraining={{ trainingEnabled: true }} />
    </>
  );
}

createRoot(document.getElementById("root")).render(<Fixture />);
