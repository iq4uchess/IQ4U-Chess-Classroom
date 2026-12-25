// Play page — FEN load row (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.13 of
// .kilo/plans/play-refactor-plan.md, component §6.13). Zero logic: DOM, `className`,
// inline `style`, text and element ordering are byte-identical to the original centered
// `.play-options`-sibling row.
//
// Relocated unchanged: the outer centered `<div>` (`width: 100%`, `display: flex`,
// `justifyContent: center`, `marginTop: 16`), the `min(720px, calc(100vw - 48px))` inner
// column wrapper, and the row holding the `Paste FEN` `<input>` and the `Load FEN`
// `<button>`. The `<input>` keeps its `readOnly={gameEnded}`, `value={fenInput}` and the
// original `onChange` arrow; the `<button>` keeps `onClick={onLoadFen}`.
//
// DOM-ORDER ORACLE: this row is a SIBLING of `.play-options` (per blueprint §16 render
// tree: `PlayOptions / FenLoadRow / TimeOverModal / …`), rendered after the closing
// `</div>` of `.play-options` and before the `TimeOverModal`. It owns the page's only
// `placeholder="Paste FEN"` `<input>` and the only `Load FEN` `<button>`; neither is a
// `Start`/`Reset` button, so the `select` `nth(2)`/`nth(3)` and `button:has-text("Start"
// ).last()` / `button:has-text("Reset").last()` contracts in tests/helpers.js are
// unaffected. The component returns that one outer `<div>` (no Fragment) so the page's
// direct-child order is unchanged.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onFenChange` is the whole original `onChange` arrow — `(e) => setFenInput(e.target
// .value)` — and `onLoadFen` is `handleLoadFen` passed BY REFERENCE (it still closes over
// play.jsx's `chessRef`, `fenInput`, `redoRef`, `aiMode`, `resetPositionPlayState`,
// `updateNotation`, `updateGround`, `pushLive` and `triggerAiMoveSoon`). No setter, no ref
// and no engine call leaks into the presentational layer. `fenInput` (state) and
// `gameEnded` (state) are passed down as data only.

function FenLoadRow({ fenInput, gameEnded, onFenChange, onLoadFen, boardControlsLocked }) {
  if (boardControlsLocked) return null;
  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        justifyContent: "center",
        marginTop: 16
      }}
    >
      <div
        style={{
          width: "min(720px, calc(100vw - 48px))",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8
        }}
      >
        <div style={{ width: "100%", display: "flex", gap: 8, justifyContent: "center" }}>
          <input
            type="text"
            placeholder="Paste FEN"
            value={fenInput}
            onChange={onFenChange}
            readOnly={gameEnded}
            style={{ flex: 1, minWidth: 0, height: 34 }}
          />
          <button onClick={onLoadFen} style={{ flex: 1, height: 34 }}>
            Load FEN
          </button>
        </div>
      </div>
    </div>
  );
}

export default FenLoadRow;
