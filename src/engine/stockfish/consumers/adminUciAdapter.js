import { getUCIOptionCommands } from "../../../models/EngineSettings.js";

export const parseStockfishInfoLine = (line) => {
  if (!line.startsWith("info") || !line.includes(" multipv ")) return null;
  const pvIndexMatch = line.match(/multipv\s+(\d+)/);
  const depthMatch = line.match(/^info\b.*\bdepth\s+(\d+)\b/);
  const scoreMatch = line.match(/score\s+(cp|mate)\s+([+-]?\d+)/);
  const pvMatch = line.match(/\s+pv\s+(.+)$/);
  const idx = pvIndexMatch ? Number(pvIndexMatch[1]) : NaN;
  const depth = depthMatch ? Number(depthMatch[1]) : NaN;
  const pv = pvMatch ? pvMatch[1].trim() : "";
  if (!Number.isInteger(idx) || idx < 1 || !Number.isInteger(depth) || depth <= 0 || !pv) return null;

  let score = null;
  let evalStr = "";
  if (scoreMatch) {
    const type = scoreMatch[1];
    const value = Number(scoreMatch[2]);
    score = { type, value };
    evalStr = type === "cp"
      ? (value >= 0 ? "+" : "") + (value / 100).toFixed(2)
      : `#${value}`;
  }
  return { idx, depth, pv, score, evalStr };
};

export const parseBestmove = (line) => {
  const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);
  return match?.[1] || null;
};

export const createWorkerConfig = (worker, settings) => {
  const commands = getUCIOptionCommands(settings);
  commands.forEach((cmd) => worker.postMessage(cmd));
};
