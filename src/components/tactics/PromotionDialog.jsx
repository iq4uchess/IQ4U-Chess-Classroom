// Tactics page — pawn-promotion picker modal (presentational only).
// Extracted verbatim from src/pages/tactics.jsx (phase U4 of
// .kilo/plans/tactics-refactor-plan.md, component §7.4 — the LAST Stage-2 component).
// Zero logic: DOM, inline `style`, text and element ordering are byte-identical to the
// original `{promotionRequest && (…)}` block.
//
// Relocated unchanged: the fixed full-screen backdrop (`position: "fixed"`, `inset: 0`,
// `background: "rgba(0,0,0,0.35)"`, centred flex, **zIndex 9999**) with its
// `onClick={cancelPromotion}` click-outside dismiss, the plain white card
// (`background: "#fff"`, `padding: 16`, `borderRadius: 8`, `minWidth: 260`,
// `boxShadow: "0 10px 30px rgba(0,0,0,0.2)"`) with its
// `onClick={(e) => e.stopPropagation()}` guard, the `Choose Promotion` title `<div>`
// (`fontWeight: 600`, `marginBottom: 10`) and the `["q", "r", "b", "n"].map(...)` button row
// (`display: flex`, `gap: 8`, `justifyContent: "space-between"`, each button `key={p}` +
// `style={{ flex: 1 }}` and the `Queen` / `Rook` / `Bishop` / `Knight` label ternary).
//
// The `["q", "r", "b", "n"]` array literal stays INSIDE the JSX rather than being hoisted to a
// module constant: the original allocated a fresh array on every render, and the promotion
// order `q, r, b, n` is the DOM order the buttons appear in.
//
// GUARD PLACEMENT: the `{promotionRequest && (…)}` guard stays at its original call site in
// tactics.jsx, so this component only ever mounts while a promotion is pending and never has
// to handle a null request. NO field of `promotionRequest` is passed down — the markup reads
// none of them; `orig`/`dest`/`promotionColor` are read only inside
// `handlePromotionChoice`, which stays in tactics.jsx.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `cancelPromotion` is the page's existing dismiss function (passed by reference, not
// re-wrapped) and `handlePromotionChoice` keeps receiving the same hard-coded piece code `p`
// from the same per-button arrow. The two callbacks stay DISTINCT (the backdrop does not
// apply a move), exactly as in the original JSX. No state, setter, ref, chess.js /
// Chessground handle or Firebase call leaks into the presentational layer.
function PromotionDialog({ cancelPromotion, handlePromotionChoice }) {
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
      onClick={cancelPromotion}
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
              onClick={() => handlePromotionChoice(p)}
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

export default PromotionDialog;
