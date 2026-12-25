// Play page â€” Training Mode card (presentational/additive). Placed in .play-options
// without selects so tests/helpers.js nth(1..3) and Start/Reset last contracts remain unchanged.
import { useEffect, useState } from 'react';

function TrainingCard({
  trainingEnabled,
  trainingLevel,
  levelOptions = [1, 2, 3],
  onToggleTraining,
  onLevelChange,
  onOpenPanel,
  onNewLocalGame = null,
}) {
  const [levelDraft, setLevelDraft] = useState(String(trainingLevel ?? 3));

  useEffect(() => {
    setLevelDraft(String(trainingLevel ?? 3));
  }, [trainingLevel]);

  const commitLevelDraft = () => {
    const parsed = Math.floor(Number(levelDraft));
    if (!Number.isFinite(parsed)) {
      setLevelDraft(String(trainingLevel ?? 3));
      return;
    }
    const next = Math.max(1, Math.min(20, parsed));
    setLevelDraft(String(next));
    onLevelChange?.(next);
  };

  return (
    <div className="play-card play-training-card" style={{ order: 3, minWidth: 220 }} data-testid="play-training-card">
      <h3 style={{ margin: 0 }}>Training Mode</h3>
      <div className="card-row" style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          role="switch"
          aria-checked={!!trainingEnabled}
          aria-label="Opportunity Training"
          onClick={onToggleTraining}
          data-testid="training-toggle"
          style={{
            position: 'relative', width: 86, height: 34, padding: '0 8px', border: '1px solid',
            borderColor: trainingEnabled ? '#15803d' : '#b91c1c', borderRadius: 18,
            background: trainingEnabled ? '#16a34a' : '#dc2626', color: '#fff', fontWeight: 700,
            cursor: 'pointer', textAlign: trainingEnabled ? 'left' : 'right',
          }}
        >
          {trainingEnabled ? 'ON' : 'OFF'}
          <span aria-hidden="true" style={{
            position: 'absolute', top: 3, left: trainingEnabled ? 55 : 4, width: 26, height: 26,
            borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px #0005', transition: 'left 150ms ease',
          }} />
        </button>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
          Depth
          <input
            type="number"
            min={1}
            max={20}
            value={levelDraft}
            onChange={(e) => setLevelDraft(e.target.value)}
            onBlur={commitLevelDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitLevelDraft();
                e.currentTarget.blur();
              }
            }}
            style={{ width: 52 }}
            data-testid="training-level"
          />
        </label>
      </div>
      <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={onOpenPanel} data-testid="training-open-panel">
          {trainingEnabled ? 'Open Training Panel' : 'Training Settings'}
        </button>
        {onNewLocalGame ? (
          <button type="button" onClick={onNewLocalGame} data-testid="play-new-game">
            New Game
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default TrainingCard;
