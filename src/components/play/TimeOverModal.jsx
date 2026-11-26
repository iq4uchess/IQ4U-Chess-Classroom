// Play page — TIME OVER modal (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.14 of
// .kilo/plans/play-refactor-plan.md, component §6.14). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original
// `{clockState && clockState.status === "ended" && (…)}` block.
//
// Relocated unchanged: the fixed full-screen backdrop (`inset: 0`,
// `background: "rgba(0,0,0,0.35)"`, **zIndex 9996** — the lowest of the five Play modals,
// below IncomingChallenge 9997, InviteSetup/ActionApproval 9998 and Promotion 9999), the
// gradient dialog card (`minWidth: 320`) with its `onClick={(e) => e.stopPropagation()}`
// click-outside guard, the `TIME OVER` heading, the two-column White/Black result grid
// (`clock-result winner` / `clock-result loser`, the winner gradient, the `winner-pop`
// child), the `Board locked until Reset.` line and the right-aligned `OK` button.
//
// PRESERVED VERBATIM: the `winner-pop` child renders the literal four-character string
// `????` — the source stores four ASCII `?` (U+003F ×4), not an emoji. This is a
// pre-existing mojibake defect in play.jsx; per the Global Behavior Preservation Rule
// (blueprint §0) it is relocated byte-for-byte and NOT repaired.
//
// GUARD PLACEMENT: the `{clockState && clockState.status === "ended" && (…)}` guard stays
// at its original call site in play.jsx (same pattern as the `{editorMode && …}` guards of
// EditorPaletteSet, phase S1.7), so this component only ever mounts when the clock has
// flagged and never has to handle a null `clockState`. Only `clockState.activeColor` is
// read by the markup, so it arrives as the single `activeColor` data prop.
//
// DOM-ORDER ORACLE: the modal is a direct child of the page root, rendered after
// `FenLoadRow` and before the Invite Setup modal (blueprint §16 render tree:
// `… / FenLoadRow / TimeOverModal / InviteSetupModal / …`). Its only `<button>` reads
// `OK` — not `Start`/`Reset` — and it contains no `<select>`, so the `select` `nth(2)`/
// `nth(3)` and `button:has-text("Start").last()` / `button:has-text("Reset").last()`
// contracts in tests/helpers.js are unaffected whether it is open or closed.
//
// Everything with side effects stays in the orchestrator and arrives as a callback: the
// backdrop's `onDismiss` and the OK button's `onOk` are the two original, separate
// `() => setClockState(null)` arrows, still declared in play.jsx. `setClockState` is never
// passed down; `activeColor` is data only.

function TimeOverModal({ activeColor, onDismiss, onOk }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.35)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9996
      }}
      onClick={onDismiss}
    >
      <div
        style={{
          background: "linear-gradient(145deg, #0f223d 0%, #1a355b 55%, #10223a 100%)",
          color: "#eaf5ff",
          padding: 18,
          borderRadius: 12,
          minWidth: 320,
          border: "1px solid rgba(155,215,255,0.35)",
          boxShadow: "0 14px 36px rgba(0,0,0,0.35)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ fontWeight: 700, marginBottom: 10, letterSpacing: "0.06em" }}>TIME OVER</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
          <div
            className={activeColor === "black" ? "clock-result winner" : "clock-result loser"}
            style={{
              padding: 10,
              borderRadius: 10,
              background: activeColor === "black"
                ? "linear-gradient(160deg, #0c4f85 0%, #1b8fd6 100%)"
                : "linear-gradient(160deg, #3f4a58 0%, #1e2733 100%)",
              border: "1px solid rgba(255,255,255,0.22)"
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>White</div>
            <div style={{ fontSize: 12 }}>
              {activeColor === "black" ? "Winner" : "Lost"}
            </div>
            {activeColor === "black" && <div className="winner-pop">????</div>}
          </div>
          <div
            className={activeColor === "white" ? "clock-result winner" : "clock-result loser"}
            style={{
              padding: 10,
              borderRadius: 10,
              background: activeColor === "white"
                ? "linear-gradient(160deg, #0c4f85 0%, #1b8fd6 100%)"
                : "linear-gradient(160deg, #3f4a58 0%, #1e2733 100%)",
              border: "1px solid rgba(255,255,255,0.22)"
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Black</div>
            <div style={{ fontSize: 12 }}>
              {activeColor === "white" ? "Winner" : "Lost"}
            </div>
            {activeColor === "white" && <div className="winner-pop">????</div>}
          </div>
        </div>
        <div style={{ fontSize: 12, color: "#c8def2", marginBottom: 12 }}>
          Board locked until Reset.
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button onClick={onOk} style={{ borderRadius: 6 }}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

export default TimeOverModal;
