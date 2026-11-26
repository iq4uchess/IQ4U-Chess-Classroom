// Tactics page — set picker / controls / stats cards (presentational only).
// Extracted verbatim from src/pages/tactics.jsx (phase U3 of
// .kilo/plans/tactics-refactor-plan.md). Zero logic: DOM, className, inline style
// and element ordering are byte-identical to the original JSX block (`:1337-1401`).
// `pendingAutoLoadRef` is created in the orchestrator and arrives here as a prop so the
// inline `onChange` handlers can keep setting `pendingAutoLoadRef.current = true` exactly
// as before. All state/setters/refs arrive as props; no behavior changes.
function TacticsSetPicker({
  boardControlsLocked,
  sessionStarted,
  selectedSet,
  puzzleSets,
  setSelectedSet,
  LICHESS_KEY,
  selectedTheme,
  setSelectedTheme,
  themes,
  minRating,
  setMinRating,
  setMinRatingAuto,
  puzzlesCount,
  incorrectCount,
  currentPuzzle,
  queue,
  queueIndex,
  pendingAutoLoadRef
}) {
  return (
    <div className="play-options" style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "flex-start", gap: 16, marginTop: 20 }}>
      <div className="play-card" style={{ minWidth: 300 }}>
        <h3 style={{ margin: 0 }}>Tactic Set</h3>
          <div className="card-row" style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
            {!boardControlsLocked && (
            <select
              value={selectedSet}
              onChange={(e) => {
                pendingAutoLoadRef.current = true;
                setSelectedSet(e.target.value);
              }}
              style={{ width: "100%", height: 36 }}
            >
              <option value="" disabled>Select Tactic</option>
              {puzzleSets.map((opt, idx) => (
                <option key={opt.path} value={opt.path}>{`${idx + 1}. ${opt.name}`}</option>
              ))}
            </select>
          )}
          {selectedSet === LICHESS_KEY && (
            <select
              value={selectedTheme}
              onChange={(e) => {
                pendingAutoLoadRef.current = true;
                setSelectedTheme(e.target.value);
              }}
              style={{ width: "100%", height: 36 }}
            >
              <option value="">All Themes</option>
              {themes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="play-card" style={{ minWidth: 280 }}>
        <h3 style={{ margin: 0 }}>Controls</h3>
        {!boardControlsLocked && (
          <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12 }}>Min Rating</label>
              <input
                type="number"
                value={minRating}
                onChange={(e) => {
                  pendingAutoLoadRef.current = true;
                  setMinRating(e.target.value);
                  setMinRatingAuto(false);
                }}
                placeholder="e.g. 1200"
                style={{ width: 120, height: 34 }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="play-card" style={{ minWidth: 220 }}>
        <h3 style={{ margin: 0 }}>Stats</h3>
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          <div>Puzzles: <strong>{puzzlesCount}</strong></div>
          <div>Incorrect: <strong>{incorrectCount}</strong></div>
          <div>Rating: <strong>{currentPuzzle?.rating || '—'}</strong></div>
          <div>Balance: <strong>{Math.max(0, queue.length - queueIndex)}</strong></div>
        </div>
      </div>
    </div>
  );
}

export default TacticsSetPicker;
