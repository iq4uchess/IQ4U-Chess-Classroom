// Play page — editor-mode piece palette (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.7 of
// .kilo/plans/play-refactor-plan.md, component §6.7). Zero logic: DOM, `className`,
// inline `style`, `title`, `draggable`, text and element ordering are byte-identical to the
// two removed `{editorMode && (...)}` palette blocks.
//
// The two blocks are NOT adjacent in the render tree — the board container and the
// `noLegalMoves` warning sit between them — so this is ONE component rendered TWICE, keyed by
// the `color` prop: `color="black"` reproduces the block above the board (`marginBottom: 8`)
// and `color="white"` the block below it (`marginTop: 8`). The two blocks were textually
// identical apart from those two things, so the merge changes no emitted markup. Each call
// site keeps its own `{editorMode && ...}` guard exactly where it was, so `.board-wrapper`
// still gains/loses the same two children at the same positions (indices 4 and 6) and every
// `nth`/`.last()` selector in tests/helpers.js is unchanged.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onSelectPiece(code)` = the `() => setEditorPiece(<code>)` arrows, and
// `onDragStartPiece(code)` = the `() => { editorDragPieceRef.current = <code>; }` arrows.
// No setter and no ref is passed down; `editorDragPieceRef` keeps its single owner
// (play.jsx) and its only other reader, `handleBoardDrop`.
//
// The lowercase `<piece>` custom element is relocated as-is — it is what the Chessground CSS
// (`.editor-piece.cg-wrap piece`) styles, and its pre-existing React "unrecognized tag"
// console warning is a preserved quirk, not a regression.
//
// Note the pre-existing shared-selection behaviour, relocated unchanged: `editorPiece` is one
// value for both rows, so the `X` button is `active` in BOTH palettes at once whenever
// `editorPiece === "x"`, while a piece selection can only ever highlight one row.
const EDITOR_PIECES = {
  black: [
    { code: "bP", role: "pawn", color: "black" },
    { code: "bN", role: "knight", color: "black" },
    { code: "bB", role: "bishop", color: "black" },
    { code: "bR", role: "rook", color: "black" },
    { code: "bQ", role: "queen", color: "black" },
    { code: "bK", role: "king", color: "black" }
  ],
  white: [
    { code: "wP", role: "pawn", color: "white" },
    { code: "wN", role: "knight", color: "white" },
    { code: "wB", role: "bishop", color: "white" },
    { code: "wR", role: "rook", color: "white" },
    { code: "wQ", role: "queen", color: "white" },
    { code: "wK", role: "king", color: "white" }
  ]
};

function EditorPaletteSet({ color, editorPiece, onSelectPiece, onDragStartPiece, boardControlsLocked }) {
  if (boardControlsLocked) return null;
  return (
    <div
      style={
        color === "black"
          ? { display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap", justifyContent: "center" }
          : { display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", justifyContent: "center" }
      }
    >
      {EDITOR_PIECES[color].map((p) => (
        <button
          key={p.code}
          onClick={() => onSelectPiece(p.code)}
          className={`editor-piece cg-wrap ${editorPiece === p.code ? "active" : ""}`}
          draggable
          onDragStart={() => onDragStartPiece(p.code)}
          title={`Place ${p.code}`}
        >
          <piece className={`${p.role} ${p.color}`} />
        </button>
      ))}
      <button
        onClick={() => onSelectPiece("x")}
        className={`editor-piece remove ${editorPiece === "x" ? "active" : ""}`}
        draggable
        onDragStart={() => onDragStartPiece("x")}
        title="Remove piece"
      >
        X
      </button>
    </div>
  );
}

export default EditorPaletteSet;
