import AnswerLockButton from "./AnswerLockButton.jsx";

function BoardToolbar({ boardIndex, size, onResize, onToggleUndoLock, onFlip, onReset, undoLocked, undoDisabled, onToggleAnswerLock, answerLocked, answerDisabled, onToggleBoardControlsLock, boardControlsLocked, boardControlsDisabled, al, setAnswerBtnRef }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
      <input type="range" min="260" max="760" step="10" value={size} onChange={(e) => onResize(Number(e.target.value))} />
      <button
        data-testid={boardIndex === 0 ? "undo-lock-toggle" : undefined}
        onClick={onToggleUndoLock}
        disabled={undoDisabled}
        title={undoLocked ? "Undo Lock ON - student Undo is disabled" : "Undo Lock OFF - student Undo is allowed"}
      >
        {undoLocked ? "Undo \uD83D\uDD12" : "Undo \uD83D\uDD13"}
      </button>
      <AnswerLockButton
        boardIndex={boardIndex}
        onToggle={onToggleAnswerLock}
        disabled={answerDisabled}
        locked={answerLocked}
        al={al}
        setRef={setAnswerBtnRef}
      />
      <button
        data-testid={boardIndex === 0 ? "board-controls-lock-toggle" : undefined}
        onClick={onToggleBoardControlsLock}
        disabled={boardControlsDisabled}
        title={boardControlsLocked ? "Board Controls Lock ON - student board controls are disabled" : "Board Controls Lock OFF - student board controls are allowed"}
      >
        {boardControlsLocked ? "Board Controls \uD83D\uDD12" : "Board Controls \uD83D\uDD13"}
      </button>
      <button onClick={onFlip}>Flip</button>
      <button onClick={onReset}>Reset</button>
    </div>
  );
}

export default BoardToolbar;
