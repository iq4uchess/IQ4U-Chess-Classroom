export function getMoveScoreAnnotation(rawScore) {
  const score = rawScore?.decision || rawScore || {};
  if (!Number.isFinite(score.winningAccuracyCpl)) return null;

  const percentage = Math.round(100 * Math.exp(-Math.max(0, score.winningAccuracyCpl) / 250));
  const rawTag = String(score.qualityTag || "").toLowerCase();
  const qualityLabel = rawTag === "mistake" ? "Mistake" : rawTag === "blunder" ? "Blunder" : "";

  return {
    percentage,
    qualityLabel,
    text: `${percentage}%${qualityLabel ? ` ${qualityLabel}` : ""}`,
  };
}

export function getMoveScoreForPly(scoresByPly, ply) {
  return scoresByPly?.[ply] ?? scoresByPly?.[String(ply)] ?? null;
}

function colorToMoveFromFen(fen) {
  const activeColor = String(fen || "").trim().split(/\s+/)[1];
  if (activeColor === "w") return "white";
  if (activeColor === "b") return "black";
  return null;
}

export function filterMoveScoresByStudentColor(scoresByPly = {}, moves = [], studentColor, startingFen = null) {
  if (studentColor !== "white" && studentColor !== "black") return {};
  const history = Array.isArray(moves) ? moves : [];

  return Object.fromEntries(Object.entries(scoresByPly || {}).filter(([rawPly, rawScore]) => {
    const ply = Number(rawPly);
    if (!Number.isInteger(ply) || ply < 0 || !history[ply]) return false;

    const moveColor = colorToMoveFromFen(history[ply].before)
      || colorToMoveFromFen(ply > 0 ? history[ply - 1]?.fen : startingFen);
    const scoreColor = rawScore?.studentColor || rawScore?.decision?.studentColor;
    if (scoreColor === "white" || scoreColor === "black") {
      return scoreColor === studentColor && (!moveColor || moveColor === studentColor);
    }
    return moveColor === studentColor;
  }));
}
