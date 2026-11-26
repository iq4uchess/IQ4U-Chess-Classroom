// Play page — board size slider (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.5 of
// .kilo/plans/play-refactor-plan.md, component §6.5). Zero logic: the `<label>` and the
// range `<input>` keep their exact tag order, JSX prop order (so React serializes the
// attributes in the same order), inline `style` objects and text.
//
// The two elements are direct siblings of `.board-wrapper` in the original markup, so the
// component returns a Fragment — it adds no DOM node and the `.board-wrapper` child count
// (and therefore every `nth`/`.last()` selector in tests/helpers.js) is unchanged.
//
// The only side effect stays in the orchestrator and arrives as a callback:
// `onSizeChange` = the `(e) => setBoardSize(Number(e.target.value))` arrow, still declared
// in play.jsx. `boardSize` is read twice, exactly as before: as the controlled `value` and
// as the inline `width`.
function BoardSizeSlider({ boardSize, onSizeChange, boardControlsLocked }) {
  if (boardControlsLocked) return null;
  return (
    <>
      <label style={{ marginBottom: 8 }}>Board Size</label>
      <input
        type="range"
        min="260"
        max="800"
        value={boardSize}
        onChange={onSizeChange}
        style={{ width: boardSize, maxWidth: "calc(100vw - 48px)" }}
      />
    </>
  );
}

export default BoardSizeSlider;
