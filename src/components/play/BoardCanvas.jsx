// Play page — board canvas (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.8 of
// .kilo/plans/play-refactor-plan.md, component §6.8). Zero logic: DOM, `className`,
// inline `style`, `onDragOver`, `onDrop`, text and element ordering are byte-identical to the
// original board container `<div ref={boardRef} className="chessboard-container...">` and the
// conditional `noLegalMoves` warning that immediately follows it in the render tree.
//
// The component renders as a SINGLE child of `.board-wrapper`, at the board container's original
// position, and returns a React Fragment so the board `<div>` and the (optional) `noLegalMoves`
// warning stay as two SEPARATE children of the wrapper — exactly as they are today — so every
// `nth`/`.last()` selector in tests/helpers.js is unchanged. The board container is always
// rendered; the warning is conditional on `noLegalMoves && !editorMode` with the same guard
// expression, so its presence/absence is identical before and after.
//
// `boardRef` is the SAME ref object owned by play.jsx (the Chessground mount target, read by
// `initBoard` via `Chessground(boardRef.current, ...)` and by `handleBoardDrop` via
// `boardRef.current.getBoundingClientRect()`). It is passed in as a plain prop and attached with
// `ref={boardRef}` here — no `forwardRef`, no new ref created — so `boardRef.current` still
// resolves to this exact `<div>` and all existing readers keep working. `showGuides`, `boardSize`,
// `editorMode` and `noLegalMoves` are values; `onDrop` is `handleBoardDrop` (passed straight
// through — the original `onDrop={handleBoardDrop}`), and `onDragOver` is the original arrow that
// early-returns unless `editorMode`. No side-effecting logic moves into the component.
function BoardCanvas({ boardRef, showGuides, boardSize, editorMode, noLegalMoves, onDrop }) {
  return (
    <>
      <div
        ref={boardRef}
        className={`chessboard-container${showGuides ? "" : " no-guides"}`}
        style={{
          width: boardSize,
          height: boardSize,
          maxWidth: "calc(100vw - 48px)",
          maxHeight: "calc(100vw - 48px)",
          WebkitTouchCallout: "none",
          WebkitUserSelect: "none",
          userSelect: "none"
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => {
          if (!editorMode) return;
          e.preventDefault();
        }}
        onDrop={onDrop}
      />
      {noLegalMoves && !editorMode && (
        <div style={{ marginTop: 8, fontSize: 12, color: "#c0392b" }}>
          No legal moves available (checkmate/stalemate or invalid position). Reset or use Editor Mode.
        </div>
      )}
    </>
  );
}

export default BoardCanvas;
