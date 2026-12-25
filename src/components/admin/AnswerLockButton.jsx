function AnswerLockButton({ boardIndex, onToggle, disabled, locked, al, setRef }) {
  return (
    <button
      data-testid={boardIndex === 0 ? "answer-lock-toggle" : undefined}
      ref={setRef}
      onClick={(e) => {
        const node = e.currentTarget;
        al("DOM_CLICK_EVENT", {
          ts: Date.now(),
          board: boardIndex,
          domTextBeforeHandler: node.textContent,
          domDisabled: node.disabled,
          domTitle: node.getAttribute("title")
        });
        onToggle(boardIndex);
      }}
      disabled={disabled}
      title={locked ? "Answer Lock ON - student Answer is disabled" : "Answer Lock OFF - student Answer is allowed"}
    >
      {locked ? "Answer \uD83D\uDD12" : "Answer \uD83D\uDD13"}
    </button>
  );
}

export default AnswerLockButton;
