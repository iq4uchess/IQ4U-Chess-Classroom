// Play page — connection status badge (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.3 of
// .kilo/plans/play-refactor-plan.md). Zero logic: DOM, inline style, `aria-hidden`
// and element ordering are byte-identical to the original JSX block, including the
// three ternaries that pick the text colour, the dot colour/boxShadow and the label.
// The badge always renders; only its colours and text depend on the props. `currentRoom`
// and `roomStatus`/`paired` stay owned by the orchestrator and arrive here as data.
function StatusBadge({ currentRoom, roomStatus, paired, inviteJoinStatus }) {
  const joinError = !currentRoom && inviteJoinStatus?.state === "error";
  const isConnected = !!currentRoom && roomStatus === "active" && paired;
  const isWaiting = !!currentRoom && (roomStatus === "pending" || (roomStatus === "active" && !paired));
  const isConnecting = (!!currentRoom && !roomStatus)
    || (!currentRoom && ["authenticating", "joining"].includes(inviteJoinStatus?.state));
  const label = joinError
    ? "Connection failed"
    : isConnected
      ? "Connected"
      : isWaiting
        ? "Waiting for opponent"
        : isConnecting
          ? "Connecting..."
          : "Disconnected";
  const color = joinError || (!isConnected && !isWaiting && !isConnecting)
    ? "#b42318"
    : isConnected
      ? "#116530"
      : "#9a6700";
  const dotColor = joinError || (!isConnected && !isWaiting && !isConnecting)
    ? "#ef4444"
    : isConnected
      ? "#22c55e"
      : "#f59e0b";
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="room-connection-status"
      title={joinError ? inviteJoinStatus.error : undefined}
      style={{
        fontSize: 12,
        color,
        padding: "4px 8px",
        border: "1px solid #dfe3e8",
        borderRadius: 999,
        background: "#f8fafc",
        display: "inline-flex",
        alignItems: "center",
        gap: 6
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: dotColor,
          boxShadow: isConnected
            ? "0 0 0 2px rgba(34,197,94,0.22)"
            : `0 0 0 2px ${isWaiting || isConnecting ? "rgba(245,158,11,0.18)" : "rgba(239,68,68,0.18)"}`
        }}
      />
      {label}
    </div>
  );
}

export default StatusBadge;
