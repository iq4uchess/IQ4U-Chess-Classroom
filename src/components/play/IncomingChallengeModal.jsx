// Play page — Incoming Challenge (Play Online Invite) modal (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.16 of
// .kilo/plans/play-refactor-plan.md, component §6.16). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original
// `{pendingChallengePrompt && (…)}` block.
//
// Relocated unchanged: the fixed full-screen backdrop (`inset: 0`,
// `background: radial-gradient(circle at top, …)`, **zIndex 9997** — above TimeOver 9996
// and below InviteSetup / ActionApproval 9998 and Promotion 9999), the gradient dialog
// card (`minWidth: 320`) with its `onClick={(e) => e.stopPropagation()}` click-outside
// guard, the `Play Online Invite` header, the `{requesterName} invited you to a game`
// line, the detail block (the `gameConfig` ternary: the colour + time-control fragment
// versus the single `Accept to join the room now, or reject to dismiss this invite.`
// string) and the `Approve` / `Reject` button row.
//
// GUARD PLACEMENT: the `{pendingChallengePrompt && (…)}` guard stays at its original call
// site in play.jsx — the same pattern as the `{showInviteSetup && …}` guard of
// `InviteSetupModal` (S1.15), the `{clockState && …}` guard of `TimeOverModal` (S1.14) and
// the two `{editorMode && …}` guards of `EditorPaletteSet` (S1.7) — so this component only
// ever mounts while a challenge prompt is pending and never has to handle a null prompt.
// Only the two fields the markup reads are passed down (`requesterName`, `gameConfig`);
// the whole `pendingChallengePrompt` object and its `setPendingChallengePrompt` setter stay
// in play.jsx.
//
// HELPERS BY REFERENCE: `getInviteColorForUser` and `getInviteTimeLabel` are passed in as
// props (same pattern as `formatClock` → `ChessClockPanel`, `emailToName` →
// `PlayOnlineCard` and `getAiTurnStatus` → `AiCard`) and are invoked INSIDE the original
// `gameConfig` ternary, not pre-evaluated at the call site — pre-evaluating them would run
// them even when `gameConfig` is falsy, changing *when* they execute. `userUid` is the
// original `user?.uid` read.
//
// DOM-ORDER ORACLE: the modal is a direct child of the page root, rendered after
// `InviteSetupModal` and before the Undo/Redo approval modal (blueprint §16 render tree:
// `… / TimeOverModal / InviteSetupModal / IncomingChallengeModal / ActionApprovalModal /
// PromotionModal`). It contains NO `<select>`, and its two buttons read `Approve` and
// `Reject` — neither contains the substring `Start` or `Reset` — so the `tests/helpers.js`
// `select` `nth(2)`/`nth(3)` and `button:has-text("Start").last()` /
// `button:has-text("Reset").last()` contracts are unaffected whether the dialog is open or
// closed.
//
// Everything with side effects stays in the orchestrator and arrives as a callback or data
// prop: `onApprove` is `handleApproveChallengePrompt` and `onReject` is
// `handleRejectChallengePrompt`, both passed by reference. `onReject` is wired to BOTH the
// backdrop and the `Reject` button because the original JSX used the very same
// `handleRejectChallengePrompt` reference in both places — so clicking outside the dialog
// still DECLINES the invite (see BUG-HISTORY D20). No setter, no ref and no Firebase call
// leaks into the presentational layer.

function IncomingChallengeModal({
  requesterName,
  gameConfig,
  userUid,
  getInviteColorForUser,
  getInviteTimeLabel,
  onApprove,
  onReject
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
        zIndex: 9997
      }}
      onClick={onReject}
    >
      <div
        style={{
          background: "linear-gradient(145deg, #102540 0%, #1b3f69 55%, #132c49 100%)",
          color: "#eaf6ff",
          padding: 18,
          borderRadius: 14,
          minWidth: 320,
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
          Play Online Invite
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
          {requesterName} invited you to a game
        </div>
        <div style={{ fontSize: 12, color: "#c8e8ff", marginBottom: 14 }}>
          {gameConfig ? (
            <>
              You will play as <strong>{getInviteColorForUser(gameConfig, userUid)}</strong>.
              <br />
              Time control: <strong>{getInviteTimeLabel(gameConfig)}</strong>.
              <br />
              Accept to join, or reject to dismiss this invite.
            </>
          ) : (
            "Accept to join the room now, or reject to dismiss this invite."
          )}
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button
            onClick={onApprove}
            style={{
              borderRadius: 8,
              border: "1px solid #58b6ff",
              background: "linear-gradient(145deg, #1c7fd1, #2ea0f5)",
              color: "#fff",
              padding: "6px 12px",
              fontWeight: 600
            }}
          >
            Approve
          </button>
          <button
            onClick={onReject}
            style={{
              borderRadius: 8,
              border: "1px solid rgba(230,245,255,0.45)",
              background: "rgba(7,20,35,0.35)",
              color: "#eaf6ff",
              padding: "6px 12px",
              fontWeight: 600
            }}
          >
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}

export default IncomingChallengeModal;
