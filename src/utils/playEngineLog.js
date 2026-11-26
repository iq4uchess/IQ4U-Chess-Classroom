// Play engine-log ring buffer (extracted from src/pages/play.jsx in refactor phase C2).
// Pure module — no React, no Firebase, no engine commands, no UI.
//
// TEST CONTRACT: owns `window.__engineLogs`, consumed by tests/stockfish.spec.js and
// tests/worker.spec.js. Entry shape { type, workerId, line, timestamp }; the buffer is
// capped at ENGINE_LOG_LIMIT (400) by trimming from the front. Do not change the shape,
// the cap, or the `window.__engineInstrumentationActive` / `window.__engineLogCount`
// side-writes (see docs/engine/STOCKFISH.md, docs/modules/play/DEBUG-GUIDE.md).

import { ENGINE_LOG_LIMIT } from "../constants/playConstants.js";

export function appendEngineLog(entry) {
  try {
    if (typeof window === "undefined") return;
    window.__engineInstrumentationActive = true;
    const list = Array.isArray(window.__engineLogs) ? window.__engineLogs : [];
    list.push(entry);
    if (list.length > ENGINE_LOG_LIMIT) {
      list.splice(0, list.length - ENGINE_LOG_LIMIT);
    }
    window.__engineLogs = list;
    window.__engineLogCount = list.length;
  } catch {}
}
