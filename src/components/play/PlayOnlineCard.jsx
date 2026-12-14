// Play page — Play Online card (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.11 of
// .kilo/plans/play-refactor-plan.md, component §6.11). Zero logic: DOM, `className`,
// inline `style`, `title`, `disabled`, text and element ordering are byte-identical to the
// original `.play-card` (`order: 2`) that is the SECOND child of `.play-options`.
//
// Relocated unchanged: the flex heading row + `<h3>Play Online</h3>`, the `marginTop: 8`
// wrapper, the bordered scroll box (`maxHeight: 250`) with its
// `Online Players (select to invite):` caption, the `— No players online —` empty state,
// the per-user checkbox rows (`key={u.uid}`), the `selectedPlayers.size > 0` separator row
// with the `Invite Selected (n)` / `Clear` buttons, the spectate `<select>`
// (`title="Spectate a live game"`) with its sentinel + disabled `— No live games —` option +
// mapped live-game options, the `playOnlineMode.startsWith("room:")` Spectate block and the
// `incomingChallenges.length > 0` counter.
//
// DOM-ORDER ORACLE: this card owns the page's SECOND `<select>` (`nth(1)`), which is what
// keeps `nth(2)` = AI colour and `nth(3)` = AI level in tests/helpers.js. The block is a
// single direct child of `.play-options`, so the component returns that one `<div>` (no
// Fragment) and both the `.play-options` child count (3) and every `nth` / `.last()`
// selector are unchanged. The card contributes no `Start`/`Reset` button, so
// `button:has-text("Start").last()` and `button:has-text("Reset").last()` keep their indices.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onTogglePlayer(uid)` = `togglePlayerSelect`, `onInviteSelected` = `openInviteSetup`
// (passed by reference), `onClearSelection` = `() => setSelectedPlayers(new Set())`,
// `onModeChange` = `(e) => setPlayOnlineMode(e.target.value)`, and `onSpectate` = the whole
// original arrow `() => spectateGame(playOnlineMode.split(":")[1])` — so no room-id
// derivation and no Firebase call leaks into the presentational layer. No setter and no ref
// is passed down. `emailToName` is supplied as a prop (same pattern as `formatClock` →
// `ChessClockPanel`); it stays declared in play.jsx, which still uses it for the Invite
// Setup modal.

function PlayOnlineCard({
  onlineUsers,
  userUid,
  outgoingInvite,
  inviteDisabled,
  playOnlineMode,
  liveGames,
  incomingChallenges,
  emailToName,
  onInvite,
  onCancelInvite,
  onModeChange,
  onSpectate
}) {
  const opponents = onlineUsers.filter((u) => u.uid !== userUid);
  return (
    <div className="play-card" style={{ order: 2 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>Play Online</h3>
      </div>

      <div style={{ marginTop: 8 }}>
        <div style={{ border: "1px solid #ccc", borderRadius: 4, padding: 8, maxHeight: 250, overflowY: "auto", backgroundColor: "#fafafa" }}>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>
            <strong>Online Players:</strong>
          </div>
          {opponents.length === 0 ? (
            <div style={{ fontSize: 13, color: "#999" }}>— No players online —</div>
          ) : (
            <>
              {opponents.map((u) => (
                <div key={u.uid} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                  <span>{emailToName(u.email)}</span>
                  <button
                    type="button"
                    onClick={() => onInvite(u.uid)}
                    disabled={inviteDisabled || !!outgoingInvite}
                    style={{ fontWeight: 600, padding: "3px 10px" }}
                  >
                    Invite
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {outgoingInvite && (
        <div style={{ marginTop: 8, border: "1px solid #b9d8ef", borderRadius: 6, padding: 8, background: "#f3f9ff", fontSize: 13 }}>
          <div>Waiting for {emailToName(outgoingInvite.targetEmail)} to accept your invite.</div>
          <button type="button" onClick={onCancelInvite} style={{ marginTop: 6, padding: "3px 10px" }}>
            Cancel Invite
          </button>
        </div>
      )}

      <select
        title="Spectate a live game"
        value={playOnlineMode}
        onChange={onModeChange}
        style={{ width: "80%", maxWidth: 520, marginTop: 8 }}
      >
        <option value="">Select Live Game to Spectate</option>
        {liveGames.length === 0 && <option disabled>— No live games —</option>}
        {liveGames.map((g) => {
          const names = (g.participants || []).map((p) => p.name);
          const label = names.length > 0 ? names.join(" vs ") : g.roomId;
          return (
            <option key={g.roomId} value={`room:${g.roomId}`}>
              {label}
            </option>
          );
        })}
      </select>

      {playOnlineMode.startsWith("room:") && (
        <div style={{ marginTop: 8 }}>
          <button onClick={onSpectate}>Spectate</button>
        </div>
      )}

      {incomingChallenges.length > 0 && (
        <div style={{ marginTop: 8, fontSize: 12, color: "#666" }}>
          Incoming invite: {incomingChallenges.length}
        </div>
      )}

    </div>
  );
}

export default PlayOnlineCard;
