// Tactics page — board region (presentational only).
// Extracted verbatim from src/pages/tactics.jsx (phase U2 of
// .kilo/plans/tactics-refactor-plan.md). Zero logic: DOM, className, inline style,
// `title`, the preserved `console.log("BUTTON DISABLED =", answerLocked)` debug call
// (defect B2) and element ordering are byte-identical to the original JSX block
// (`:1283-1335`). `boardRef` is created in the orchestrator and arrives here as a prop;
// it is attached directly to the Chessground mount node (`.chessboard-container`) exactly
// as before. All handlers/state arrive as props so no behavior changes.
function TacticsBoard({
  boardSize,
  handleResize,
  handleUndo,
  handleRedo,
  handleFlip,
  handlePrevious,
  handleNext,
  handleResign,
  answerLocked,
  currentPuzzle,
  handleShowAnswer,
  setShowSettings,
  showSettings,
  showGuides,
  setShowGuides,
  boardControlsLocked,
  boardClickLocked,
  handleBoardClick,
  boardRef
}) {
  return (
    <div className="board-wrapper">
      {!boardControlsLocked && !boardClickLocked && (
        <>
          <label style={{ marginBottom: 8 }}>Board Size</label>
          <input
            type="range"
            min="260"
            max="900"
            value={boardSize}
            onChange={handleResize}
            style={{ width: "80%", maxWidth: 900 }}
          />
        </>
      )}
      <div className="board-controls" style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginBottom: 8, alignItems: "center" }}>
        {!boardControlsLocked && !boardClickLocked && (
          <>
            <button onClick={handleUndo}>Undo</button>
            <button onClick={handleRedo}>Redo</button>
            <button onClick={handleFlip}>Flip</button>
            <button onClick={handlePrevious}>Previous</button>
            <button onClick={handleNext}>Next</button>
            <button onClick={handleResign}>Resign</button>
          </>
        )}
        {console.log("BUTTON DISABLED =", answerLocked)}
        <button onClick={handleShowAnswer} disabled={!currentPuzzle || answerLocked} title={answerLocked ? "Answer is locked by your coach" : undefined}>Answer</button>
        {!boardControlsLocked && !boardClickLocked && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setShowSettings((v) => !v)} title="Settings" aria-label="Settings">
              Settings
            </button>
            {showSettings && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 6, padding: "6px 8px", border: "1px solid #ddd", borderRadius: 6, background: "#fafafa" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12, minWidth: 110 }}>Guide Lines</span>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={showGuides}
                      onChange={(e) => setShowGuides(e.target.checked)}
                    />
                    {showGuides ? "On" : "Off"}
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div
        ref={boardRef}
        onClick={handleBoardClick}
        className={`chessboard-container${showGuides ? "" : " no-guides"}`}
        style={{
          width: boardSize,
          height: boardSize,
          maxWidth: "calc(100vw - 48px)",
          maxHeight: "calc(100vw - 48px)"
        }}
      />
    </div>
  );
}

export default TacticsBoard;
