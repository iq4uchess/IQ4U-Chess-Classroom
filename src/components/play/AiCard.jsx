// Play page — Play with AI card (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.12 of
// .kilo/plans/play-refactor-plan.md, component §6.12). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original
// `.play-card` (`order: 1`) that is the THIRD (last) child of `.play-options`.
//
// Relocated unchanged: the `<h3>Play with AI</h3>` heading, the `.card-row` holding the AI
// colour `<select>`, the AI level `<select>` (mapped from `levelOptions`) and the
// Start/Stop `<button>`, the `{aiMode === "vs" && !currentRoom && …}` turn-status line, and
// the whole Live Chat sub-panel (the `borderTop` divider, the `Live Chat: <status>` line, the
// `voiceCallState === "incoming"` Join/Reject branch versus the default
// Live Chat / End Live Chat / Mute-Unmute Mic branch, and the `{!currentRoom && …}` hint).
// Both inline `<svg>` phone glyphs are relocated verbatim — they are NOT deduplicated into a
// shared constant — so the emitted markup is a pure relocation.
//
// DOM-ORDER ORACLE: this card owns the page's THIRD and FOURTH `<select>` — `nth(2)` = AI
// colour and `nth(3)` = AI level in tests/helpers.js — and the page's LAST `Start` button
// (`button:has-text("Start").last()`, which becomes `Stop` while `aiMode === "vs"`). It
// contributes no `Reset`, so `button:has-text("Reset").last()` stays the board control. The
// block is a single direct child of `.play-options`, so the component returns that one
// `<div>` (no Fragment) and the `.play-options` child count (3) is unchanged.
//
// `getAiTurnStatus` is passed BY REFERENCE and invoked inside the same
// `{aiMode === "vs" && !currentRoom && …}` guard it had in play.jsx — not pre-evaluated into
// a value prop, which would change WHEN it runs. It still closes over play.jsx's `aiMode`,
// `currentRoom`, `chessRef` and `aiHumanColor`, and still runs in the same render pass. Same
// prop-function pattern as `formatClock` → `ChessClockPanel` and `emailToName` →
// `PlayOnlineCard`.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onColorChange` / `onLevelChange` are the whole original `onChange` arrows (including the
// `aiSettingsTouchedRef.current = true` write), `onToggleAi` is the WHOLE Start/Stop arrow
// (the ten setters, the `currentRoomRef.current = null` write and the
// `setAiMode("vs")` + `triggerAiMoveSoon()` / `stopEngine()` + `setAiMode("none")` branch),
// `onAcceptVoice` / `onRejectVoice` / `onStartVoice` / `onToggleMic` are
// `acceptRoomVoiceCall` / `rejectRoomVoiceCall` / `startRoomVoiceCall` / `toggleVoiceMic`
// passed by reference, and `onEndVoice` is the whole
// `() => endRoomVoiceCall({ notifyRoom: true })` arrow. No setter, no ref and no engine or
// WebRTC call leaks into the presentational layer.

function AiCard({
  aiHumanColor,
  aiLevel,
  levelOptions,
  aiMode,
  maiaPreloadState,
  stockfishStatus,
  onRetryMaiaPreload,
  currentRoom,
  getAiTurnStatus,
  voiceStatusText,
  voiceCallState,
  voiceIncomingCaller,
  voiceMicEnabled,
  onColorChange,
  onLevelChange,
  onToggleAi,
  onAcceptVoice,
  onRejectVoice,
  onStartVoice,
  onEndVoice,
  onToggleMic
}) {
  return (
    <div className="play-card" style={{ order: 1 }}>
      <h3>Play with AI</h3>
      <div className="card-row">
        <select
          value={aiHumanColor}
          onChange={onColorChange}
        >
          <option value="white">White</option>
          <option value="black">Black</option>
        </select>
        <select
          value={aiLevel}
          onChange={onLevelChange}
        >
          {levelOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        <button
          onClick={onToggleAi}
          style={{
            background: aiMode !== "vs" ? "#16a34a" : "#dc2626",
            color: "#fff",
            border: "1px solid transparent",
            borderRadius: 6,
            fontWeight: 700,
            padding: "6px 14px",
            cursor: "pointer"
          }}
        >
          {aiMode !== "vs" ? "Start" : "Stop"}
        </button>
      </div>
      {maiaPreloadState?.status !== "idle" ? (
        <div aria-live="polite" role={maiaPreloadState.status === "error" ? "alert" : "status"} style={{ marginTop: 6, fontSize: 12, color: maiaPreloadState.status === "error" ? "#b91c1c" : "#475569" }}>
          {maiaPreloadState.status === "loading" ? "AI warming up…" : null}
          {maiaPreloadState.status === "ready" ? `AI ready${maiaPreloadState.modelSource ? ` · ${maiaPreloadState.modelSource}` : ""}${Number.isFinite(maiaPreloadState.modelLoadMs) ? ` · ${(maiaPreloadState.modelLoadMs / 1000).toFixed(1)}s` : ""}` : null}
          {maiaPreloadState.status === "cancelled" ? "AI loading cancelled" : null}
          {maiaPreloadState.status === "error" ? (
            <>
              AI failed to load — <button type="button" onClick={onRetryMaiaPreload} title={maiaPreloadState.error || "Retry Maia model loading"} style={{ border: 0, padding: 0, background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>retry</button>
            </>
          ) : null}
        </div>
      ) : null}
      {stockfishStatus?.message ? (
        <div aria-live="assertive" role="alert" style={{ marginTop: 6, fontSize: 12, color: "#b91c1c" }}>
          {stockfishStatus.message}
        </div>
      ) : null}
      {aiMode === "vs" && !currentRoom && (
        <div style={{ marginTop: 8, fontSize: 12, color: "#555" }}>
          {getAiTurnStatus()}
        </div>
      )}
      <div style={{ marginTop: 10, borderTop: "1px solid #e5e7eb", paddingTop: 10 }}>
        <div style={{ fontSize: 12, color: "#444", marginBottom: 8 }}>
          Live Chat: <strong>{voiceStatusText}</strong>
        </div>

        {voiceCallState === "incoming" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 12, color: "#555" }}>
              {voiceIncomingCaller || "Opponent"} started Live Chat with you.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={onAcceptVoice}>
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" style={{ marginRight: 6, verticalAlign: "text-bottom" }}>
                  <path fill="currentColor" d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.85 21 3 13.15 3 3a1 1 0 0 1 1-1h3.49a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01z" />
                </svg>
                Join Live Chat
              </button>
              <button onClick={onRejectVoice}>Reject</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(voiceCallState === "idle" || voiceCallState === "error") && (
              <button onClick={onStartVoice}>
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" style={{ marginRight: 6, verticalAlign: "text-bottom" }}>
                  <path fill="currentColor" d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.85 21 3 13.15 3 3a1 1 0 0 1 1-1h3.49a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01z" />
                </svg>
                Live Chat
              </button>
            )}
            {(voiceCallState === "calling" || voiceCallState === "connecting" || voiceCallState === "connected") && (
              <button onClick={onEndVoice}>End Live Chat</button>
            )}
            {(voiceCallState === "calling" || voiceCallState === "connecting" || voiceCallState === "connected") && (
              <button onClick={onToggleMic}>{voiceMicEnabled ? "Mute Mic" : "Unmute Mic"}</button>
            )}
          </div>
        )}
        {!currentRoom && (
          <div style={{ marginTop: 8, fontSize: 11, color: "#777" }}>
            Join Play Online room to enable real-time voice.
          </div>
        )}
      </div>
    </div>
  );
}

export default AiCard;
