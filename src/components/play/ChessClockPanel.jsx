// Play page — chess clock panel (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.4 of
// .kilo/plans/play-refactor-plan.md, component §6.4). Zero logic: DOM, inline style,
// `title`, text and element ordering are byte-identical to the original JSX block —
// including the three `disabled` boolean expressions and the two active-colour
// ternaries, which are display branches on props exactly as StatusBadge's are.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onSet` = setClockFromInputSynced, `onStartPause` = handleClockStartPause,
// `onReset` = the inline reset arrow (its early-returns, setState calls and
// updateGround() are unchanged and still run in play.jsx), `onMinutesChange` = the
// `(e) => setClockMinutesInput(e.target.value)` arrow. `formatClock` and
// `defaultClockMs` (DEFAULT_CLOCK_MS) are still owned by play.jsx and passed in; they
// move to src/utils/playClock.js and src/constants/playConstants.js in Stage 2 (C1/C5).
function ChessClockPanel({
  clockState,
  clockMinutesInput,
  gameEnded,
  currentRoom,
  userUid,
  defaultClockMs,
  formatClock,
  onMinutesChange,
  onSet,
  onStartPause,
  onReset,
  boardControlsLocked,
  clockMode
}) {
  const displayClock = clockMode === "unlimited" ? "Unlimited" : null;
  return (
    <div
      style={{
        border: "1px solid #1f3a5f",
        borderRadius: 10,
        background: "radial-gradient(circle at top right, #1c3354 0%, #0d1b2d 55%, #08111f 100%)",
        padding: 10,
        minWidth: 210,
        boxShadow: "0 8px 18px rgba(6,16,30,0.45), inset 0 0 16px rgba(80,170,255,0.2)"
      }}
    >
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          marginBottom: 8,
          textAlign: "right",
          color: "#a9d7ff",
          letterSpacing: "0.1em",
          textTransform: "uppercase"
        }}
      >
        Chess Clock
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
        <span style={{ color: "#d2e7ff" }}>Black</span>
        <strong
          style={{
            color: (clockState && clockState.activeColor === "black") ? "#ff8c6b" : "#8fe6ff",
            fontFamily: "'Courier New', monospace",
            fontSize: 18,
            letterSpacing: "0.08em",
            textShadow: "0 0 6px rgba(118,236,255,0.9), 0 0 14px rgba(75,189,255,0.55)"
          }}
        >
          {displayClock || (clockState ? formatClock(clockState.blackMs) : formatClock(defaultClockMs))}
        </strong>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 8 }}>
        <span style={{ color: "#d2e7ff" }}>White</span>
        <strong
          style={{
            color: (clockState && clockState.activeColor === "white") ? "#ff8c6b" : "#8fe6ff",
            fontFamily: "'Courier New', monospace",
            fontSize: 18,
            letterSpacing: "0.08em",
            textShadow: "0 0 6px rgba(118,236,255,0.9), 0 0 14px rgba(75,189,255,0.55)"
          }}
        >
          {displayClock || (clockState ? formatClock(clockState.whiteMs) : formatClock(defaultClockMs))}
        </strong>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <input
          type="number"
          min="1"
          step="1"
          value={clockMinutesInput}
          onChange={onMinutesChange}
          title="Minutes for both sides"
          style={{
            width: 64,
            height: 28,
            borderRadius: 6,
            border: "1px solid #3e70a7",
            background: "#0b1a2d",
            color: "#c9ebff"
          }}
        />
        <button
          onClick={onSet}
          style={{ height: 28, borderRadius: 6 }}
          disabled={gameEnded || (clockState?.status === "paused" && clockState.pauseReason === "undo") || (Boolean(currentRoom && userUid && clockState && clockState.status === "running"))}
        >
          Set
        </button>
        <button
          onClick={onStartPause}
          style={{ height: 28, borderRadius: 6 }}
          disabled={gameEnded || (clockState?.status === "paused" && clockState.pauseReason === "undo") || (clockState && clockState.status === "running") || (Boolean(currentRoom && userUid && clockState && clockState.status === "running"))}
        >
          Start
        </button>
        {!boardControlsLocked && (
          <button
            onClick={onReset}
            style={{ height: 28, borderRadius: 6 }}
            disabled={(clockState?.status === "paused" && clockState.pauseReason === "undo") || (clockState && clockState.status === "running") || gameEnded}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

export default ChessClockPanel;
