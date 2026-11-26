// Play page — Positions card (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.10 of
// .kilo/plans/play-refactor-plan.md, component §6.10). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original
// `.play-card` (`order: 0`, `minWidth: 220`) that is the FIRST child of `.play-options`.
// The `<h3>Positions</h3>` heading, the `marginTop: 8` wrapper `<div>`, the `<select>`
// (`width: "100%"`, `height: 32`), the `-- Select position --` sentinel `<option value={-1}>`
// and the mapped `<option key={i} value={i}>` list (with its
// `${i + 1}. ${p.name || p.id || "Position"}` label and its
// `Array.isArray(positionsList) ? positionsList : []` guard) are all relocated unchanged.
//
// DOM-ORDER ORACLE: this `<select>` is the first `<select>` in the page in document order,
// so it anchors the `select` `nth` contract in tests/helpers.js (`nth(2)` = AI colour,
// `nth(3)` = AI level). The block is a single direct child of `.play-options`, so the
// component returns that one `<div>` (no Fragment) and both the `.play-options` child count
// and every `nth` / `.last()` selector are unchanged.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onSelectPosition` is the original inline `onChange` arrow
// (`const idx = Number(e.target.value); setSelectedPositionIndex(idx); if (idx >= 0) loadPosition(idx);`),
// still declared in play.jsx and handed straight to the `<select>`'s `onChange`. Neither
// `setSelectedPositionIndex` nor `loadPosition` is passed down. `selectedPositionIndex` and
// `positionsList` are values only.

function PositionsCard({ selectedPositionIndex, positionsList, onSelectPosition, boardControlsLocked }) {
  if (boardControlsLocked) return null;
  return (
    <div className="play-card" style={{ order: 0, minWidth: 220 }}>
      <h3 style={{ margin: 0 }}>Positions</h3>
      <div style={{ marginTop: 8 }}>
        <select
          value={selectedPositionIndex}
          onChange={onSelectPosition}
          style={{ width: "100%", height: 32 }}
        >
          <option value={-1}>-- Select position --</option>
          {(Array.isArray(positionsList) ? positionsList : []).map((p, i) => (
            <option key={i} value={i}>{`${i + 1}. ${p.name || p.id || "Position"}`}</option>
          ))}
        </select>

      </div>
    </div>
  );
}

export default PositionsCard;
