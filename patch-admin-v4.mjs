const fs = await import("fs");
const path = await import("path");
const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

const transformedPath = path.join(OUT_DIR, "admin-transformed.js");
let body = await fs.promises.readFile(transformedPath, "utf8");

// 1. parsePvToSan - log full fen and pv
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

// 2. Log fen at analyzeBoard before runMultipv calls
body = body.replace(
  `const primary = await runMultipv(worker, fen, "green", "blue", i, "primary");`,
  `window.__ANALYZE_LOG = window.__ANALYZE_LOG || [];
   window.__ANALYZE_LOG.push({ side: "primary", fen: (fen || "").substring(0, 60), ts: Date.now() });
   const primary = await runMultipv(worker, fen, "green", "blue", i, "primary");`
);

body = body.replace(
  `const other = await runMultipv(worker, otherFen, "red", "yellow", i, "other");`,
  `window.__ANALYZE_LOG = window.__ANALYZE_LOG || [];
   window.__ANALYZE_LOG.push({ side: "other", fen: (otherFen || "").substring(0, 60), ts: Date.now() });
   const other = await runMultipv(worker, otherFen, "red", "yellow", i, "other");`
);

const patchedPath = path.join(OUT_DIR, "admin-patched-v4.js");
await fs.promises.writeFile(patchedPath, body, "utf8");
console.log("Wrote patched admin v4 to", patchedPath);
