const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

const transformedPath = path.join(OUT_DIR, "admin-transformed.js");
let body = await fs.promises.readFile(transformedPath, "utf8");

// Reparse the original parsePvToSan to patch it
body = body.replace(
  `const parsePvToSan = (fen, pv) => {
    if (!pv) return null;
    const parts = pv.trim().split(/\\s+/);
    if (!parts.length) return null;
    const moveUci = parts[0];
    const from = moveUci.slice(0, 2);
    const to = moveUci.slice(2, 4);
    const promotion = moveUci.length > 4 ? moveUci[4] : void 0;
    try {
      const chess = new Chess();
      chess.load(fen);
      const move = chess.move({ from, to, promotion });
      if (!move) return null;
      return { san: move.san, from, to };
    } catch {
      return null;
    }
  };`,
  `const parsePvToSan = (fen, pv) => {
    window.__PARSE_PV_LOG = window.__PARSE_PV_LOG || [];
    const _fen = fen || "";
    const _pv = pv || "";
    if (!pv) { window.__PARSE_PV_LOG.push({ type: "null-pv", fen: _fen, pv: _pv, ts: Date.now() }); return null; }
    const parts = pv.trim().split(/\\s+/);
    if (!parts.length) { window.__PARSE_PV_LOG.push({ type: "empty-parts", fen: _fen, pv: _pv, ts: Date.now() }); return null; }
    const moveUci = parts[0];
    const from = moveUci.slice(0, 2);
    const to = moveUci.slice(2, 4);
    const promotion = moveUci.length > 4 ? moveUci[4] : void 0;
    try {
      const chess = new Chess();
      chess.load(fen);
      const move = chess.move({ from, to, promotion });
      if (!move) { window.__PARSE_PV_LOG.push({ type: "null-move", fen: _fen, pv: _pv, from, to, ts: Date.now() }); return null; }
      const result = { san: move.san, from, to };
      window.__PARSE_PV_LOG.push({ type: "success", fen: _fen, pv: _pv, result, ts: Date.now() });
      return result;
    } catch (e) {
      window.__PARSE_PV_LOG.push({ type: "error", fen: _fen, pv: _pv, error: String(e), stack: e.stack?.split("\\n").slice(0, 6).join("\\n"), ts: Date.now() });
      return null;
    }
  };`
);

// Also patch setBoardShapes and combinedEngineShapesFor
body = body.replace(
  `const combinedEngineShapesFor = (i) => dedupeArrows(
    engineOnRef.current[i] ? [
      ...engineShapesRef.current[i] || [],
      ...sharedEngineShapesRef.current[i] || []
    ] : []
  );`,
  `const combinedEngineShapesFor = (i) => {
    window.__COMBINED_LOG = window.__COMBINED_LOG || [];
    const engineOn = engineOnRef.current[i];
    const engineShapes = engineShapesRef.current[i] || [];
    const sharedShapes = sharedEngineShapesRef.current[i] || [];
    const result = dedupeArrows(engineOn ? [...engineShapes, ...sharedShapes] : []);
    window.__COMBINED_LOG.push({ i, engineOn, engineShapesLen: engineShapes.length, sharedShapesLen: sharedShapes.length, resultLen: result.length, result: JSON.parse(JSON.stringify(result)), ts: Date.now() });
    return result;
  };`
);

body = body.replace(
  `const setBoardShapes = (i, remoteShapes, engineShapes) => {
    const g = grounds.current[i];
    if (!g) return;
    suppressRemote.current[i] = true;
    try {
      if (typeof g.setShapes === "function") g.setShapes(remoteShapes || []);
      else
        g.set({ drawable: { shapes: remoteShapes || [] } });
      if (typeof g.setAutoShapes === "function") g.setAutoShapes(engineShapes || []);
      else
        g.set({ drawable: { autoShapes: engineShapes || [] } });
    } catch {
    }
    suppressRemote.current[i] = false;
  };`,
  `const setBoardShapes = (i, remoteShapes, engineShapes) => {
    window.__SET_BOARD_SHAPES_LOG = window.__SET_BOARD_SHAPES_LOG || [];
    window.__SET_BOARD_SHAPES_LOG.push({ i, remoteShapesLen: Array.isArray(remoteShapes) ? remoteShapes.length : -1, engineShapes: JSON.parse(JSON.stringify(Array.isArray(engineShapes) ? engineShapes : [])), ts: Date.now() });
    const g = grounds.current[i];
    if (!g) return;
    suppressRemote.current[i] = true;
    try {
      if (typeof g.setShapes === "function") g.setShapes(remoteShapes || []);
      else
        g.set({ drawable: { shapes: remoteShapes || [] } });
      if (typeof g.setAutoShapes === "function") g.setAutoShapes(engineShapes || []);
      else
        g.set({ drawable: { autoShapes: engineShapes || [] } });
    } catch {
    }
    suppressRemote.current[i] = false;
  };`
);

// Proxy engineShapesRef
body = body.replace(
  `const engineShapesRef = useRef(Array.from({ length: BOARD_COUNT }, () => []));`,
  `const engineShapesRef = useRef(Array.from({ length: BOARD_COUNT }, () => []));
   const _origEngineShapes = engineShapesRef.current;
   engineShapesRef.current = new Proxy(_origEngineShapes, {
     set(target, prop, value) {
       window.__ENGINE_SHAPES_LOG = window.__ENGINE_SHAPES_LOG || [];
       try { window.__ENGINE_SHAPES_LOG.push({ prop, value: JSON.parse(JSON.stringify(value)), ts: Date.now() }); } catch {}
       return Reflect.set(target, prop, value);
     }
   });`
);

const patchedPath = path.join(OUT_DIR, "admin-patched-v2.js");
await fs.promises.writeFile(patchedPath, body, "utf8");
console.log("Wrote patched admin v2 to", patchedPath);
