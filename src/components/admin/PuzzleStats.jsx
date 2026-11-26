function PuzzleStats({ stats, visible }) {
  if (!visible) return null;
  if (!stats) return null;
  const solved = Number(stats.puzzles || 0);
  const incorrect = Number(stats.incorrect || 0);
  const total = solved + incorrect;
  const accuracy = total > 0 ? Math.round((solved / total) * 100) : "—";
  return (
    <div style={{ width: "100%", marginTop: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Puzzle Stats</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
        <div>Puzzles solved: <strong>{solved}</strong></div>
        <div>Incorrect: <strong>{incorrect}</strong></div>
        <div>Accuracy: <strong>{accuracy}{typeof accuracy === "number" ? "%" : ""}</strong></div>
        <div>Rating: <strong>{stats.rating || '—'}</strong></div>
        <div>Remaining: <strong>{Number(stats.balance || 0)}</strong></div>
      </div>
    </div>
  );
}

export default PuzzleStats;
