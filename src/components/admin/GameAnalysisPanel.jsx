import "./GameAnalysisPanel.css";

function SummaryCard({ color, result }) {
  const label = color === "white" ? "White" : "Black";
  return (
    <section className="admin-game-analysis__summary-card" aria-label={`${label} game analysis`}>
      <h3>{label}</h3>
      <div className="admin-game-analysis__accuracy">{result.accuracy == null ? "—" : `${result.accuracy}%`}</div>
      <div className="admin-game-analysis__metrics">
        <span>Average CPL <strong>{result.averageCpl ?? "—"}</strong></span>
        <span>Inaccuracies <strong>{result.inaccuracies}</strong></span>
        <span>Mistakes <strong>{result.mistakes}</strong></span>
        <span>Blunders <strong>{result.blunders}</strong></span>
        <span>Moves analyzed <strong>{result.analyzedMoves}/{result.totalMoves}</strong></span>
      </div>
    </section>
  );
}

export default function GameAnalysisPanel({ analysis }) {
  const { input, setInput, status, error, progress, result, submit, cancel, clear } = analysis;
  const isRunning = status === "running";
  return (
    <section className="admin-game-analysis" aria-labelledby="admin-game-analysis-title">
      <div className="admin-game-analysis__heading">
        <div>
          <h2 id="admin-game-analysis-title">Game Analysis</h2>
          <p>Paste a complete PGN or SAN game notation to analyze both sides.</p>
        </div>
        <span className="admin-game-analysis__limits">Stockfish Lite · Depth 22 · Up to 5 minutes</span>
      </div>
      <label className="admin-game-analysis__label" htmlFor="admin-game-analysis-input">Input your game data</label>
      <textarea
        id="admin-game-analysis-input"
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder={'Paste PGN or notation here, for example:\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'}
        disabled={isRunning}
        spellCheck={false}
      />
      <div className="admin-game-analysis__actions">
        <button type="button" onClick={submit} disabled={isRunning || !input.trim()}>{isRunning ? "Analyzing…" : "Submit"}</button>
        {isRunning ? <button type="button" className="secondary" onClick={cancel}>Cancel</button> : null}
        <button type="button" className="secondary" onClick={clear} disabled={!input && !result && !error}>Clear</button>
      </div>
      {isRunning ? (
        <div className="admin-game-analysis__progress" role="status" aria-live="polite">
          <progress value={progress.completed} max={Math.max(1, progress.total)} />
          <span>Analyzing position {Math.min(progress.completed + 1, progress.total)} of {progress.total || "…"} · Depth {progress.depth ?? "searching"}</span>
        </div>
      ) : null}
      {error ? <p className="admin-game-analysis__error" role="alert">{error}</p> : null}
      {result ? (
        <div className="admin-game-analysis__results">
          <div className="admin-game-analysis__summary">
            <SummaryCard color="white" result={result.sides.white} />
            <SummaryCard color="black" result={result.sides.black} />
          </div>
          {result.timedOut ? <p className="admin-game-analysis__note">Time limit reached. Results include positions analyzed before the limit.</p> : null}
          <div className="admin-game-analysis__table-wrap">
            <table>
              <thead><tr><th>Move</th><th>Side</th><th>Eval depth</th><th>CPL</th><th>Accuracy</th><th>Category</th></tr></thead>
              <tbody>{result.moves.map((move) => (
                <tr key={`${move.ply}-${move.uci}`}>
                  <td>{move.moveNumber}{move.color === "white" ? "." : "…"} {move.san}</td>
                  <td>{move.color === "white" ? "White" : "Black"}</td>
                  <td>{move.depth ?? "—"}</td>
                  <td>{move.cpl == null ? "—" : Math.round(move.cpl)}</td>
                  <td>{move.accuracy == null ? "—" : `${Math.round(move.accuracy)}%`}</td>
                  <td>{move.category || "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
