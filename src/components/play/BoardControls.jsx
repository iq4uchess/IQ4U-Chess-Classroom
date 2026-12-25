// Play page — board controls row (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.6 of
// .kilo/plans/play-refactor-plan.md, component §6.6). Zero logic: DOM, `className`,
// inline `style`, `title`, text and element ordering are byte-identical to the original
// `.board-controls` block — including the `title`/`disabled` expressions and the
// `showSettings` / `showGuides` / `editorMode` display branches, which are the same kind
// of prop-driven ternaries StatusBadge and ChessClockPanel already carry.
//
// The block is a single direct child of `.board-wrapper`, so the component returns that
// one `div` (no Fragment) and the wrapper's child count — and therefore every `nth` /
// `.last()` selector in tests/helpers.js — is unchanged. The five control buttons keep
// their Undo/Redo/Flip/Reset/Clear order, so `button:has-text("Reset").last()` still
// resolves to the board Reset.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onUndo`/`onRedo`/`onFlip`/`onReset`/`onClear` = handleUndo/handleRedo/handleFlip/
// handleReset/handleClear, `onToggleSettings` = the `() => setShowSettings((v) => !v)`
// arrow, `onGuidesChange` = the `(e) => setShowGuides(e.target.checked)` arrow, and
// `onToggleEditorMode` = the `() => { if (gameEnded) return; setEditorMode((v) => !v); }`
// arrow (its `gameEnded` early-return is unchanged and still runs in play.jsx, in
// addition to the `disabled={gameEnded}` display branch that moved with the markup).
function BoardControls({
  undoLocked,
  showSettings,
  showGuides,
  clockEnabled,
  opportunityDetectionEnabled,
  opportunityValidationEnabled,
  editorMode,
  gameEnded,
  boardControlsLocked,
  onUndo,
  onRedo,
  onFlip,
  onReset,
  onClear,
  onToggleSettings,
  onGuidesChange,
  onClockEnabledChange,
  onOpportunityDetectionChange,
  onOpportunityValidationChange,
  onToggleEditorMode
}) {
  return (
    <div className="board-controls" style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginBottom: 8, alignItems: "center" }}>
      {!boardControlsLocked && <>
      <button
        onClick={onUndo}
        disabled={undoLocked}
        title={undoLocked ? "Undo is locked by your coach" : undefined}
      >
        Undo
      </button>
      <button onClick={onRedo}>Redo</button>
      <button onClick={onFlip}>Flip</button>
      <button onClick={onReset}>Reset</button>
      <button onClick={onClear}>Clear</button>
      </>}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <button onClick={onToggleSettings} title="Settings" aria-label="Settings">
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
                  onChange={onGuidesChange}
                />
                {showGuides ? "On" : "Off"}
              </label>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, minWidth: 110 }}>Clock</span>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12 }}>
                <input type="checkbox" checked={clockEnabled} onChange={onClockEnabledChange} />
                {clockEnabled ? "On" : "Off"}
              </label>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, minWidth: 110 }}>Opportunity Detection</span>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12 }}>
                <input
                  type="checkbox"
                  aria-label="Enable Opportunity Detection"
                  data-testid="board-opportunity-detection-toggle"
                  checked={opportunityDetectionEnabled}
                  onChange={onOpportunityDetectionChange}
                />
                {opportunityDetectionEnabled ? "On" : "Off"}
              </label>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, minWidth: 110 }}>Move Scoring &amp; Validation</span>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12 }}>
                <input
                  type="checkbox"
                  aria-label="Enable Opportunity Validation & Scoring"
                  data-testid="board-training-opportunity-validation-toggle"
                  checked={opportunityValidationEnabled}
                  onChange={onOpportunityValidationChange}
                />
                {opportunityValidationEnabled ? "On" : "Off"}
              </label>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, minWidth: 110 }}>Editor Mode</span>
              <button onClick={onToggleEditorMode} disabled={gameEnded}>
                {editorMode ? "On" : "Off"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default BoardControls;
