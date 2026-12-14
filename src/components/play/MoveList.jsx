// Play page — move list (presentational only).
// Extracted verbatim from src/pages/play.jsx (phase S1.9 of
// .kilo/plans/play-refactor-plan.md, component §6.9). Zero logic: DOM, `className`,
// inline `style`, `title`, `disabled`, text and element ordering are byte-identical to the
// original move-history block that is the last child of `.board-wrapper` (after the board
// canvas). The outer `<div>` style, the per-move `<span>` (with its move-number `<span>` when
// `idx % 2 === 0`) and the `<button type="button">` (border/background/cursor/opacity branches,
// the `disabled`/`not-allowed` state until `gameEnded`) are all relocated unchanged. The empty
// state renders the literal `—` (em dash) — preserved exactly, not a "No moves yet" placeholder.
//
// The block is a single direct child of `.board-wrapper`, so the component returns that one
// `<div>` (no Fragment) and the wrapper's child count — and therefore every `nth` / `.last()`
// selector in tests/helpers.js — is unchanged.
//
// Everything with side effects stays in the orchestrator and arrives as a callback:
// `onSelectMove(idx)` = `handleNotationSelect` (the `onClick` arrow `() => handleNotationSelect(idx)`
// is replaced by `() => onSelectMove(idx)` — the same call with the same `idx`). `boardSize`,
// `moveHistory`, `selectedMoveIndex` and `gameEnded` are values only.

import CopyPgnButton from "../chess/CopyPgnButton.jsx";
import { getMoveScoreAnnotation, getMoveScoreForPly } from "../../utils/moveScoreAnnotation.js";

function MoveList({ boardSize, moveHistory, selectedMoveIndex, gameEnded, onSelectMove, scoresByPly = {} }) {
  return (
    <div
      style={{
        width: boardSize,
        maxWidth: "calc(100vw - 48px)",
        border: "1px solid #ccc",
        borderRadius: 4,
        padding: "6px 8px",
        minHeight: 32,
        maxHeight: 80,
        overflowY: "auto",
        background: "#fafafa",
        fontSize: 12,
        marginTop: 10
      }}
    >
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 4 }}>
        <CopyPgnButton moves={moveHistory} scoresByPly={scoresByPly} compact />
      </div>
      {moveHistory.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          {moveHistory.map((m, idx) => {
            const annotation = getMoveScoreAnnotation(getMoveScoreForPly(scoresByPly, idx));
            return (
            <span key={`${idx}-${m.san}`} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              {idx % 2 === 0 && (
                <span style={{ color: "#666", fontSize: 11 }}>{Math.floor(idx / 2) + 1}.</span>
              )}
              <button
                type="button"
                onClick={() => onSelectMove(idx)}
                disabled={!gameEnded}
                title={gameEnded ? "Jump to this move" : "Available after game end"}
                style={{
                  border: "1px solid #cfd6de",
                  borderRadius: 4,
                  background: selectedMoveIndex === idx ? "#dbeafe" : "#fff",
                  color: "#111",
                  fontSize: 12,
                  padding: "2px 6px",
                  cursor: gameEnded ? "pointer" : "not-allowed",
                  opacity: gameEnded ? 1 : 0.75
                }}
              >
                {m.san}
              </button>
              {annotation ? (
                  <span
                    role="status"
                    aria-label={`Move ${idx + 1}: ${annotation.text}`}
                    data-testid={`play-move-score-${idx}`}
                    className="move-notation__score"
                  >
                    {annotation.percentage}%
                    {annotation.qualityLabel ? (
                      <span className={`move-notation__quality move-notation__quality--${annotation.qualityLabel.toLowerCase()}`}>{annotation.qualityLabel}</span>
                    ) : null}
                  </span>
              ) : null}
            </span>
            );
          })}
        </div>
      ) : "—"}
    </div>
  );
}

export default MoveList;
