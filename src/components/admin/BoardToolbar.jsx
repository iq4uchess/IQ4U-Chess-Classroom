import AnswerLockButton from "./AnswerLockButton.jsx";

function BoardToolbar({ boardIndex, size, onResize, onToggleUndoLock, onFlip, onReset, undoLocked, undoDisabled, onToggleAnswerLock, answerLocked, answerDisabled, onToggleBoardControlsLock, boardControlsLocked, boardControlsDisabled, boardControlsPending = false, boardControlsLockError = null, onClearBoardControlsLockError = null, al, setAnswerBtnRef }) {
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
        disabled={boardControlsDisabled || boardControlsPending}
        title={boardControlsPending ? "Applying Board Controls Lock..." : boardControlsLocked ? "Board Controls Lock ON - student board controls are disabled" : "Board Controls Lock OFF - student board controls are allowed"}
      >
        {boardControlsPending ? "Board Controls \u23F3" : boardControlsLocked ? "Board Controls \uD83D\uDD12" : "Board Controls \uD83D\uDD13"}
      </button>
      {boardControlsLockError && (
        <div role="alert" aria-live="assertive" style={{ marginLeft: 8, padding: "4px 8px", borderRadius: 6, border: "1px solid #dc2626", background: "#fee2e2", color: "#991b1b", fontSize: 12, whiteSpace: "nowrap" }}>
          {boardControlsLockError}
          {onClearBoardControlsLockError && (
            <button type="button" onClick={onClearBoardControlsLockError} style={{ marginLeft: 6, padding: "0 6px", fontSize: 11, cursor: "pointer" }}>Dismiss</button>
          )}
        </div>
      )}
      <button onClick={onFlip}>Flip</button>
      <button onClick={onReset}>Reset</button>
    </div>
  );
}

export default BoardToolbar;
