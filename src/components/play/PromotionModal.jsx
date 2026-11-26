// Play page — pawn-promotion picker modal (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.18 of
// .kilo/plans/play-refactor-plan.md, component §6.18 — the LAST Stage-1 component).
// Zero logic: DOM, `className`, inline `style`, text and element ordering are
// byte-identical to the original `{promotionRequest && (…)}` block.
//
// Relocated unchanged: the fixed full-screen backdrop (`inset: 0`,
// `background: "rgba(0,0,0,0.35)"` — the same flat scrim as TimeOverModal, NOT the
// radial gradient used by the three room dialogs — and **zIndex 9999**, the topmost of the
// five Play modals: above InviteSetup/ActionApproval 9998, IncomingChallenge 9997 and
// TimeOver 9996), the plain white card (`background: "#fff"`, `minWidth: 260`, no border —
// again unlike the four gradient dialogs) with its `onClick={(e) => e.stopPropagation()}`
// click-outside guard, the `Choose Promotion` title `<div>` and the
// `["q", "r", "b", "n"].map(...)` button row (`display: flex`, `gap: 8`,
// `justifyContent: "space-between"`, each button `key={p}` + `style={{ flex: 1 }}` and the
// `Queen` / `Rook` / `Bishop` / `Knight` label ternary).
//
// The `["q", "r", "b", "n"]` array literal stays INSIDE the JSX rather than being hoisted to
// a module constant (unlike `EDITOR_PIECES` in `EditorPaletteSet`, where the two rows needed
// two different lists): the original allocated a fresh array on every render and the promotion
// order `q, r, b, n` is the DOM order the buttons appear in.
//
// GUARD PLACEMENT: the `{promotionRequest && (…)}` guard stays at its original call site in
// play.jsx — the same pattern as the `{pendingActionPrompt && …}` guard of
// `ActionApprovalModal` (S1.17), `{pendingChallengePrompt && …}` of `IncomingChallengeModal`
// (S1.16), `{showInviteSetup && …}` of `InviteSetupModal` (S1.15), `{clockState && …}` of
// `TimeOverModal` (S1.14) and the two `{editorMode && …}` guards of `EditorPaletteSet`
// (S1.7) — so this component only ever mounts while a promotion is pending and never has to
// handle a null request.
//
// NO field of `promotionRequest` is passed down. The markup itself reads none: `orig` and
// `dest` are read only by the `applyMove(...)` call inside the button handler, which stays
// in play.jsx, and `color` — set by `handlePlayerMove` as
// `chess.turn() === "w" ? "white" : "black"` — is never read at all (see BUG-HISTORY D26).
// So the component takes only its two callbacks.
//
// DOM-ORDER ORACLE: the modal is a direct child of the page root, rendered after
// `ActionApprovalModal` and last in the page (blueprint §16 render tree:
// `… / IncomingChallengeModal / ActionApprovalModal / PromotionModal`). It contains NO
// `<select>`, and its four buttons read `Queen`, `Rook`, `Bishop` and `Knight` — none
// contains the substring `Start` or `Reset` — so the `tests/helpers.js` `select`
// `nth(2)`/`nth(3)` and `button:has-text("Start").last()` /
// `button:has-text("Reset").last()` contracts are unaffected whether the picker is open or
// closed.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onDismiss` is the backdrop's original `() => setPromotionRequest(null)` arrow, and
// `onSelectPiece` is the original per-button arrow body
// (`applyMove(promotionRequest.orig, promotionRequest.dest, p); setPromotionRequest(null);`)
// with the hard-coded piece code lifted to the callback argument — the same technique used
// for `onSelectMove(idx)` in `MoveList` (S1.9) and `onSelectPiece(code)` in
// `EditorPaletteSet` (S1.7), so the same call happens with the same value. The two arrows
// stay DISTINCT (the backdrop does not `applyMove`), exactly as in the original JSX: a
// backdrop click abandons the promotion and leaves Chessground showing the pawn already on
// the promotion square while chess.js still holds the pre-move position (see BUG-HISTORY
// D25). No setter, no ref, no `applyMove` and no Firebase call leaks into the
// presentational layer.

function PromotionModal({ onDismiss, onSelectPiece }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.35)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999
      }}
      onClick={onDismiss}
    >
      <div
        style={{
          background: "#fff",
          padding: 16,
          borderRadius: 8,
          minWidth: 260,
          boxShadow: "0 10px 30px rgba(0,0,0,0.2)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ fontWeight: 600, marginBottom: 10 }}>Choose Promotion</div>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
          {["q", "r", "b", "n"].map((p) => (
            <button
              key={p}
              onClick={() => {
                onSelectPiece(p);
              }}
              style={{ flex: 1 }}
            >
              {p === "q" ? "Queen" : p === "r" ? "Rook" : p === "b" ? "Bishop" : "Knight"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default PromotionModal;
