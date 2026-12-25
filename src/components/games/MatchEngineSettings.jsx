import { getMaiaEloLabel, MAIA_ELO_BUCKETS } from "../../engine/matchLab/config.js";

const FIXED_UCI_OPTIONS = new Set(["Threads", "UCI_Chess960"]);

function getSafeOption(option) {
  if (option.name !== "Hash" || option.type !== "spin") return option;
  return { ...option, min: Math.max(16, option.min), max: Math.min(1024, option.max) };
}

function StockfishControl({ option, value, onChange, onButton }) {
  option = getSafeOption(option);
  const fixed = FIXED_UCI_OPTIONS.has(option.name) || option.name === "EvalFile";
  if (option.type === "button") return <button type="button" className="match-lab-small-button" onClick={() => onButton(option.name)}>Run {option.name}</button>;
  if (option.type === "check") {
    return <label className="match-lab-check"><input type="checkbox" checked={Boolean(value)} disabled={fixed} onChange={(event) => onChange(option.name, event.target.checked)} /><span>{option.name}{fixed ? " (fixed)" : ""}</span></label>;
  }
  if (option.type === "combo") {
    return <label className="match-lab-field"><span>{option.name}</span><select value={value ?? option.defaultValue} disabled={fixed} onChange={(event) => onChange(option.name, event.target.value)}>{option.vars.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
  }
  return <label className="match-lab-field"><span>{option.name}{fixed ? " (fixed)" : ""}{option.name === "Hash" ? " · 16–1024 MB safety range" : ""}</span><input type={option.type === "spin" ? "number" : "text"} value={String(value ?? option.defaultValue ?? "")} readOnly={fixed || option.type === "string" && fixed} disabled={fixed} min={option.min ?? undefined} max={option.max ?? undefined} step={1} onChange={option.type === "spin" ? (event) => onChange(option.name, event.target.value) : (event) => onChange(option.name, event.target.value)} inputMode={option.type === "spin" ? "numeric" : "text"} /></label>;
}

function StockfishSettings({ side, settings, uciOptions, loading, onChange, onButton }) {
  return <div className="match-lab-setting-group">
    <h4>Stockfish Lite · {side}</h4>
    <div className="match-lab-fields">
      <label className="match-lab-field"><span>Search limit</span><select value={settings.searchMode} onChange={(event) => onChange("searchMode", event.target.value)}><option value="depth">Depth only</option><option value="time">Time only</option><option value="both">Depth and time (first limit)</option></select></label>
      {(settings.searchMode === "depth" || settings.searchMode === "both") && <label className="match-lab-field"><span>Depth limit (1–30)</span><input type="number" min="1" max="30" step="1" value={settings.depth} onChange={(event) => onChange("depth", event.target.value)} /></label>}
      {(settings.searchMode === "time" || settings.searchMode === "both") && <label className="match-lab-field"><span>Time per move (ms)</span><input type="number" min="50" max="60000" step="50" value={settings.moveTimeMs} onChange={(event) => onChange("moveTimeMs", event.target.value)} /></label>}
    </div>
    <h5>UCI engine options</h5>
    {loading && <p className="match-lab-muted">Reading Stockfish UCI options…</p>}
    {!loading && !uciOptions.length && <p className="match-lab-muted">Stockfish options will appear when its worker initializes.</p>}
    <div className="match-lab-fields match-lab-uci-options">
      {uciOptions.map((option) => <StockfishControl key={option.name} option={option} value={settings.options?.[option.name] ?? option.defaultValue} onChange={(name, value) => onChange("option", { name, value })} onButton={onButton} />)}
    </div>
    <p className="match-lab-muted">Threads are fixed to 1 by this Lite build. EvalFile is the shipped network; Chess960 is disabled for standard chess.</p>
  </div>;
}

function MaiaSettings({ side, settings, onChange }) {
  return <div className="match-lab-setting-group">
    <h4>Maia-2 Rapid FP32 · {side}</h4>
    <p className="match-lab-muted">Level presets fill the fields below. Change each field independently to tune a match.</p>
    <div className="match-lab-fields">
      <label className="match-lab-field"><span>Play-style level (0–10)</span><select value={settings.level} onChange={(event) => onChange("levelPreset", Number(event.target.value))}>{Array.from({ length: 11 }, (_, level) => <option value={level} key={level}>Level {level}</option>)}</select></label>
      <label className="match-lab-field"><span>Self Elo · {getMaiaEloLabel(settings.eloSelf)}</span><select value={settings.eloSelf} onChange={(event) => onChange("eloSelf", Number(event.target.value))}>{MAIA_ELO_BUCKETS.map((bucket) => <option value={bucket.value} key={bucket.value}>{bucket.label}</option>)}</select></label>
      <label className="match-lab-field"><span>Opponent Elo · {getMaiaEloLabel(settings.eloOppo)}</span><select value={settings.eloOppo} onChange={(event) => onChange("eloOppo", Number(event.target.value))}>{MAIA_ELO_BUCKETS.map((bucket) => <option value={bucket.value} key={bucket.value}>{bucket.label}</option>)}</select></label>
      <label className="match-lab-field"><span>Temperature · {settings.temperature}</span><input type="range" min="0" max="10" step="0.1" value={settings.temperature} onChange={(event) => onChange("temperature", event.target.value)} /></label>
      <label className="match-lab-field"><span>Top-K (blank = all legal moves)</span><input type="number" min="1" max="218" step="1" placeholder="All moves" value={settings.topK} onChange={(event) => onChange("topK", event.target.value)} /></label>
      <label className="match-lab-field"><span>Minimum move probability · {settings.minP}</span><input type="range" min="0" max="1" step="0.001" value={settings.minP} onChange={(event) => onChange("minP", event.target.value)} /></label>
      <label className="match-lab-field"><span>Seed (blank = random)</span><input type="number" min="0" max="2147483647" step="1" placeholder="Random" value={settings.seed} onChange={(event) => onChange("seed", event.target.value)} /></label>
    </div>
    <p className="match-lab-muted">Maia exposes 11 Elo buckets. Values below 1100 use the first bucket; 2000 and above share the last bucket. Temperature 0 selects the top-probability move.</p>
  </div>;
}

export default function MatchEngineSettings({ side, engine, settings, uciOptions, stockfishLoading, onChange, onUciButton }) {
  if (engine === "stockfish-lite") return <StockfishSettings side={side} settings={settings.stockfish} uciOptions={uciOptions} loading={stockfishLoading} onChange={(key, value) => onChange("stockfish", key, value)} onButton={onUciButton} />;
  if (engine === "maia2") return <MaiaSettings side={side} settings={settings.maia} onChange={(key, value) => onChange("maia", key, value)} />;
  return <div className="match-lab-setting-group"><h4>Lichess AI</h4><p className="match-lab-muted">Lichess AI exposes only its difficulty level here.</p></div>;
}
