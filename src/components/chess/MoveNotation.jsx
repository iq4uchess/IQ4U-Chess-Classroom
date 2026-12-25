import "./MoveNotation.css";
import CopyPgnButton from "./CopyPgnButton.jsx";
import { getMoveScoreAnnotation, getMoveScoreForPly } from "../../utils/moveScoreAnnotation.js";

function moveNumber(index) {
  return Math.floor(index / 2) + 1;
}

/**
 * The shared move-list presentation used by chess boards.
 * `moves` is a flat list of { san, fen, from, to } entries.
 */
export default function MoveNotation({
  moves = [],
  selectedIndex = -1,
  onSelect,
  onFirst,
  onPrevious,
  onNext,
  onLast,
  scoresByPly = {},
  startingFen = null,
  result = null,
}) {
  const hasMoves = Array.isArray(moves) && moves.length > 0;
  const canFirst = hasMoves && selectedIndex !== 0;
  const canPrevious = selectedIndex > 0;
  const canNext = selectedIndex >= 0 && selectedIndex < moves.length - 1;
  const canLast = hasMoves && selectedIndex !== moves.length - 1;

  return (
    <div className="move-notation">
      <div className="move-notation__navigation" aria-label="Move navigation">
        <button
          className="move-notation__nav-button"
          type="button"
          onClick={onFirst}
          disabled={!canFirst}
          aria-label="Go to first move"
          title="First move"
        >
          <span aria-hidden="true">⏮</span>
        </button>
        <button
          className="move-notation__nav-button"
          type="button"
          onClick={onPrevious}
          disabled={!canPrevious}
          aria-label="Go to previous move"
          title="Previous move"
        >
          <span aria-hidden="true">◀</span>
        </button>
        <button
          className="move-notation__nav-button"
          type="button"
          onClick={onNext}
          disabled={!canNext}
          aria-label="Go to next move"
          title="Next move"
        >
          <span aria-hidden="true">▶</span>
        </button>
        <button
          className="move-notation__nav-button"
          type="button"
          onClick={onLast}
          disabled={!canLast}
          aria-label="Go to last move"
          title="Last move"
        >
          <span aria-hidden="true">⏭</span>
        </button>
        <CopyPgnButton moves={moves} scoresByPly={scoresByPly} startingFen={startingFen} result={result} />
      </div>

      {hasMoves ? (
        <div className="move-notation__list">
          {moves.map((move, index) => {
            const annotation = getMoveScoreAnnotation(getMoveScoreForPly(scoresByPly, index));
            return (
              <span className="move-notation__token" key={`${index}-${move.san}`}>
                {index % 2 === 0 ? (
                  <span className="move-notation__number">{moveNumber(index)}.</span>
                ) : null}
                <button
                  className={`move-notation__move${selectedIndex === index ? " is-selected" : ""}`}
                  type="button"
                  onClick={() => onSelect?.(index)}
                >
                  {move.san || "—"}
                </button>
                {annotation ? (
                  <span
                    className="move-notation__score"
                    role="status"
                    aria-label={`Move ${index + 1}: ${annotation.text}`}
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
      ) : (
        <span className="move-notation__empty">—</span>
      )}
    </div>
  );
}
