// Play page — Invite Setup modal (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.15 of
// .kilo/plans/play-refactor-plan.md, component §6.15). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original
// `{showInviteSetup && (…)}` block.
//
// Relocated unchanged: the fixed full-screen backdrop (`inset: 0`,
// `background: radial-gradient(circle at top, …)`, **zIndex 9998** — same as
// ActionApprovalModal, below Promotion 9999 and above IncomingChallenge 9997 / TimeOver
// 9996), the gradient dialog card (`minWidth: 320`, `maxWidth: calc(100vw - 32px)`) with its
// `onClick={(e) => e.stopPropagation()}` click-outside guard, the `Game Setup` header, the
// `Invite {name}` line, the `Your colour` / `Time control` labelled `<select>`s, the
// conditional `Minutes per player` `<input type="number">`, the error line, and the
// `Cancel` / `Send Invite` button row (with its `Sending...` pending label tied to
// `inviteSetupSubmitting`).
//
// GUARD PLACEMENT: the `{showInviteSetup && (…)}` guard and the invitee-display-name
// computation (`emailToName(onlineUsers.find(…)?.email || inviteSetupTargetUid)`) stay at
// their original call site in play.jsx, so this component only ever mounts when the setup
// dialog is open and receives the already-computed `inviteTargetName` as data. The two
// `onClick` arrows are also preserved in play.jsx (`closeInviteSetup` wired to the backdrop
// and the `Cancel` button; `confirmInviteSetup` wired to `Send Invite`) and arrive as
// `onCancel` / `onSubmit`. The `<select>`/`onChange` arrows `(e) => setInviteSetup*(e.target
// .value)` are passed verbatim as `onColorChange` / `onClockModeChange` / `onMinutesChange`.
//
// DOM-ORDER ORACLE: the modal is a direct child of the page root, rendered after
// `TimeOverModal` and before the Incoming Challenge modal (blueprint §16 render tree:
// `… / FenLoadRow / TimeOverModal / InviteSetupModal / IncomingChallengeModal / …`). It
// contains NO `<select>` in the `select` `nth(2)`/`nth(3)` Playwright contract — those two
// are the AI colour/level dropdowns inside `AiCard` — so the `tests/helpers.js` `nth(2)`/
// `nth(3)` and `button:has-text("Start").last()` / `button:has-text("Reset").last()`
// contracts are unaffected whether the dialog is open or closed. Its `Cancel` / `Send
// Invite` buttons are neither `Start` nor `Reset`.
//
// Everything with side effects stays in the orchestrator and arrives as a callback or data
// prop: `onCancel`, `onSubmit`, `onColorChange`, `onClockModeChange`, `onMinutesChange` are
// the original handlers/arrows; `inviteTargetName`, `inviteSetupColor`,
// `inviteSetupClockMode`, `inviteSetupMinutes`, `inviteSetupError` and `inviteSetupSubmitting`
// are data only. No setter, no ref and no engine call leaks into the presentational layer.

function InviteSetupModal({
  inviteTargetName,
  inviteSetupColor,
  onColorChange,
  inviteSetupClockMode,
  onClockModeChange,
  inviteSetupMinutes,
  onMinutesChange,
  inviteSetupError,
  inviteSetupSubmitting,
  onCancel,
  onSubmit
}) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "radial-gradient(circle at top, rgba(34,89,148,0.35), rgba(0,0,0,0.55))",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9998
      }}
      onClick={onCancel}
    >
      <div
        style={{
          background: "linear-gradient(145deg, #102540 0%, #1b3f69 55%, #132c49 100%)",
          color: "#eaf6ff",
          padding: 18,
          borderRadius: 14,
          minWidth: 320,
          maxWidth: "calc(100vw - 32px)",
          border: "1px solid rgba(160,220,255,0.35)",
          boxShadow: "0 14px 34px rgba(0,0,0,0.38), inset 0 0 16px rgba(124,210,255,0.15)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            fontWeight: 700,
            letterSpacing: "0.08em",
            fontSize: 12,
            color: "#a8daff",
            marginBottom: 8,
            textTransform: "uppercase"
          }}
        >
          Game Setup
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>
          Invite {inviteTargetName}
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, marginBottom: 12 }}>
          Your colour
          <select
            value={inviteSetupColor}
            onChange={onColorChange}
            disabled={inviteSetupSubmitting}
            style={{ height: 32, borderRadius: 6, padding: "0 8px" }}
          >
            <option value="white">White</option>
            <option value="black">Black</option>
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, marginBottom: 12 }}>
          Time control
          <select
            value={inviteSetupClockMode}
            onChange={onClockModeChange}
            disabled={inviteSetupSubmitting}
            style={{ height: 32, borderRadius: 6, padding: "0 8px" }}
          >
            <option value="minutes">Minutes</option>
            <option value="unlimited">Unlimited</option>
          </select>
        </label>

        {inviteSetupClockMode === "minutes" && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, marginBottom: 12 }}>
            Minutes per player
            <input
              type="number"
              min="1"
              step="1"
              value={inviteSetupMinutes}
              onChange={onMinutesChange}
              disabled={inviteSetupSubmitting}
              style={{ height: 32, borderRadius: 6, padding: "0 8px" }}
            />
          </label>
        )}

        {inviteSetupError && (
          <div style={{ color: "#ffd0d0", fontSize: 12, marginBottom: 12 }}>
            {inviteSetupError}
          </div>
        )}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button onClick={onCancel} disabled={inviteSetupSubmitting}>
            Cancel
          </button>
          <button onClick={onSubmit} disabled={inviteSetupSubmitting}>
            {inviteSetupSubmitting ? "Sending..." : "Send Invite"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default InviteSetupModal;
