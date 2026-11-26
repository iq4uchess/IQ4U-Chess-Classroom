import Tooltip from "./Tooltip.jsx";
import {
  ENGINE_SEARCH_TIME_OPTIONS,
  ENGINE_DEPTH_LIMIT_OPTIONS,
  ENGINE_MULTIPV_OPTIONS,
  ENGINE_HASH_OPTIONS
} from "../../models/EngineSettings.js";

function EngineSettingsBar({ engineSettings, resetTo, onUpdate }) {
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 18,
        alignItems: "center",
        padding: "10px 16px"
      }}>
        <Tooltip label="Maximum search depth used for analysis.">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>Depth Limit</span>
            <input
              type="range"
              min={0}
              max={ENGINE_DEPTH_LIMIT_OPTIONS.length - 1}
              step={1}
              value={ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(engineSettings.depthLimit)}
              onChange={(e) => onUpdate({ depthLimit: ENGINE_DEPTH_LIMIT_OPTIONS[Number(e.target.value)] })}
              style={{ width: 90, maxWidth: "22vw" }}
            />
            <span style={{ fontSize: 12, fontWeight: 700, color: "#1f77cf", minWidth: 28, textAlign: "center" }}>{engineSettings.depthLimit}</span>
          </div>
        </Tooltip>

        <Tooltip label="Select whether the engine uses time or depth for search.">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>Search Mode</span>
            <div style={{ display: "flex", gap: 3, background: "#f0f2f5", borderRadius: 6, padding: 2 }}>
              <button
                onClick={() => onUpdate({ mode: "time" })}
                style={{
                  padding: "3px 10px",
                  borderRadius: 5,
                  border: "none",
                  fontSize: 12,
                  fontWeight: 600,
                  background: engineSettings.mode === "time" ? "#1f77cf" : "transparent",
                  color: engineSettings.mode === "time" ? "#fff" : "#555",
                  cursor: "pointer",
                  whiteSpace: "nowrap"
                }}
              >Time</button>
              <button
                onClick={() => onUpdate({ mode: "depth" })}
                style={{
                  padding: "3px 10px",
                  borderRadius: 5,
                  border: "none",
                  fontSize: 12,
                  fontWeight: 600,
                  background: engineSettings.mode === "depth" ? "#1f77cf" : "transparent",
                  color: engineSettings.mode === "depth" ? "#fff" : "#555",
                  cursor: "pointer",
                  whiteSpace: "nowrap"
                }}
              >Depth</button>
            </div>
          </div>
        </Tooltip>

        {engineSettings.mode === "time" && (
          <Tooltip label="Maximum time the engine spends analyzing per move.">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>Search Time</span>
              <input
                type="range"
                min={0}
                max={ENGINE_SEARCH_TIME_OPTIONS.length - 1}
                step={1}
                value={ENGINE_SEARCH_TIME_OPTIONS.indexOf(engineSettings.searchTime / 1000)}
                onChange={(e) => onUpdate({ searchTime: ENGINE_SEARCH_TIME_OPTIONS[Number(e.target.value)] * 1000 })}
                style={{ width: 90, maxWidth: "22vw" }}
              />
              <span style={{ fontSize: 12, fontWeight: 700, color: "#1f77cf", minWidth: 36, textAlign: "center" }}>{engineSettings.searchTime / 1000} s</span>
            </div>
          </Tooltip>
        )}

        <Tooltip label="Number of best moves calculated.">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>MultiPV</span>
            <input
              type="range"
              min={0}
              max={ENGINE_MULTIPV_OPTIONS.length - 1}
              step={1}
              value={ENGINE_MULTIPV_OPTIONS.indexOf(engineSettings.multiPV)}
              onChange={(e) => onUpdate({ multiPV: ENGINE_MULTIPV_OPTIONS[Number(e.target.value)] })}
              style={{ width: 70, maxWidth: "18vw" }}
            />
            <span style={{ fontSize: 12, fontWeight: 700, color: "#1f77cf", minWidth: 20, textAlign: "center" }}>{engineSettings.multiPV}</span>
          </div>
        </Tooltip>

        <Tooltip label="This Stockfish build uses one CPU thread.">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>Threads</span>
            <span
              title="Stockfish 19 single-threaded engine"
              style={{
                padding: "2px 8px",
                borderRadius: 5,
                border: "1px solid #dde3ec",
                fontSize: 12,
                background: "#f8fafc",
                color: "#475569",
                whiteSpace: "nowrap"
              }}
            >1 (fixed)</span>
          </div>
        </Tooltip>

        <Tooltip label="Memory allocated for the engine hash table.">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#444", whiteSpace: "nowrap" }}>Hash</span>
            <input
              type="range"
              min={0}
              max={ENGINE_HASH_OPTIONS.length - 1}
              step={1}
              value={ENGINE_HASH_OPTIONS.indexOf(engineSettings.hash)}
              onChange={(e) => onUpdate({ hash: ENGINE_HASH_OPTIONS[Number(e.target.value)] })}
              style={{ width: 90, maxWidth: "22vw" }}
            />
            <span style={{ fontSize: 12, fontWeight: 700, color: "#1f77cf", minWidth: 48, textAlign: "center" }}>{engineSettings.hash} MB</span>
          </div>
        </Tooltip>

        <button
          onClick={() => onUpdate(resetTo)}
          style={{
            padding: "4px 12px",
            borderRadius: 6,
            border: "1px solid #cdd2da",
            background: "#fff",
            fontSize: 12,
            fontWeight: 600,
            color: "#555",
            cursor: "pointer",
            whiteSpace: "nowrap",
            marginLeft: "auto"
          }}
        >Reset to Defaults</button>
      </div>
    </div>
  );
}

export default EngineSettingsBar;
