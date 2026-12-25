export const MATCH_LAB_STORAGE_KEY = "iq4u.match-lab.v1";
export const MATCH_LAB_STORAGE_VERSION = 1;
export const MATCH_ENGINE = Object.freeze({
  STOCKFISH: "stockfish-lite",
  MAIA: "maia2",
  LICHESS: "lichess-ai",
});

export const MAIA_ELO_BUCKETS = Object.freeze([
  { value: 1000, label: "Under 1100" },
  ...Array.from({ length: 9 }, (_, index) => ({ value: 1100 + index * 100, label: `${1100 + index * 100}–${1199 + index * 100}` })),
  { value: 2000, label: "2000 and above" },
]);

export const DEFAULT_MAIA_SETTINGS = Object.freeze({
  level: 5,
  eloSelf: 1600,
  eloOppo: 1600,
  temperature: 1.5,
  topK: "",
  minP: 0.01,
  seed: "",
});

export const DEFAULT_STOCKFISH_SETTINGS = Object.freeze({
  searchMode: "both",
  depth: 18,
  moveTimeMs: 3000,
  options: Object.freeze({
    Threads: 1,
    Hash: 128,
    Ponder: false,
    MultiPV: 1,
    "Skill Level": 20,
    "Move Overhead": 10,
    nodestime: 0,
    UCI_Chess960: false,
    UCI_LimitStrength: false,
    UCI_Elo: 1320,
    UCI_ShowWDL: false,
  }),
});

export const DEFAULT_MATCH_CONFIG = Object.freeze({
  whiteEngine: MATCH_ENGINE.STOCKFISH,
  blackEngine: MATCH_ENGINE.MAIA,
  lichessLevel: 3,
  white: Object.freeze({ stockfish: DEFAULT_STOCKFISH_SETTINGS, maia: DEFAULT_MAIA_SETTINGS }),
  black: Object.freeze({ stockfish: DEFAULT_STOCKFISH_SETTINGS, maia: DEFAULT_MAIA_SETTINGS }),
});

const clamp = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export function sanitizeMaiaSettings(raw = {}) {
  const level = Math.round(clamp(raw.level, 0, 10, DEFAULT_MAIA_SETTINGS.level));
  const eloBucket = (value) => MAIA_ELO_BUCKETS.some((entry) => entry.value === Number(value))
    ? Number(value)
    : MAIA_ELO_BUCKETS[Math.min(10, Math.max(0, Math.round(clamp(value, 0, 10, level))))].value;
  const topKNumber = raw.topK === "" || raw.topK == null ? "" : Math.round(clamp(raw.topK, 1, 218, 1));
  const seedNumber = raw.seed === "" || raw.seed == null ? "" : Math.floor(clamp(raw.seed, 0, 2147483647, 0));

  return {
    level,
    eloSelf: eloBucket(raw.eloSelf ?? DEFAULT_MAIA_SETTINGS.eloSelf),
    eloOppo: eloBucket(raw.eloOppo ?? DEFAULT_MAIA_SETTINGS.eloOppo),
    temperature: Math.round(clamp(raw.temperature, 0, 10, DEFAULT_MAIA_SETTINGS.temperature) * 10) / 10,
    topK: topKNumber,
    minP: Math.round(clamp(raw.minP, 0, 1, DEFAULT_MAIA_SETTINGS.minP) * 1000) / 1000,
    seed: seedNumber,
  };
}

export function defaultMaiaSettingsForLevel(level) {
  const safeLevel = Math.round(clamp(level, 0, 10, DEFAULT_MAIA_SETTINGS.level));
  const temperatureByLevel = [10, 8, 5, 3, 2, 1.5, 1, 0.8, 0.5, 0.25, 0];
  const elo = 1100 + safeLevel * 100;
  return sanitizeMaiaSettings({ level: safeLevel, eloSelf: elo, eloOppo: elo, temperature: temperatureByLevel[safeLevel], minP: 0.01, topK: "", seed: "" });
}

export function getMaiaEloLabel(value) {
  return MAIA_ELO_BUCKETS.find((entry) => entry.value === Number(value))?.label || MAIA_ELO_BUCKETS[0].label;
}

export function sanitizeStockfishSettings(raw = {}) {
  const options = { ...DEFAULT_STOCKFISH_SETTINGS.options };
  const sourceOptions = raw.options && typeof raw.options === "object" ? raw.options : {};
  for (const [name, value] of Object.entries(sourceOptions)) {
    if (name === "EvalFile") continue;
    if (typeof options[name] === "boolean") options[name] = Boolean(value);
    else if (Number.isFinite(Number(value))) {
      const number = Number(value);
      options[name] = name === "Hash" ? Math.min(1024, Math.max(16, Math.round(number))) : number;
    }
    else if (typeof value === "string") options[name] = value.slice(0, 500);
  }
  options.Threads = 1;
  options.UCI_Chess960 = false;
  return {
    searchMode: ["depth", "time", "both"].includes(raw.searchMode) ? raw.searchMode : DEFAULT_STOCKFISH_SETTINGS.searchMode,
    depth: Math.round(clamp(raw.depth, 1, 30, DEFAULT_STOCKFISH_SETTINGS.depth)),
    moveTimeMs: Math.round(clamp(raw.moveTimeMs, 50, 60000, DEFAULT_STOCKFISH_SETTINGS.moveTimeMs)),
    options,
  };
}

export function sanitizeMatchConfig(raw = {}) {
  const whiteEngine = Object.values(MATCH_ENGINE).includes(raw.whiteEngine) ? raw.whiteEngine : DEFAULT_MATCH_CONFIG.whiteEngine;
  const blackEngine = Object.values(MATCH_ENGINE).includes(raw.blackEngine) ? raw.blackEngine : DEFAULT_MATCH_CONFIG.blackEngine;
  const sameLocalEngine = whiteEngine === blackEngine && whiteEngine !== MATCH_ENGINE.LICHESS;
  const normalizedBlack = blackEngine === MATCH_ENGINE.LICHESS && whiteEngine === MATCH_ENGINE.LICHESS
    ? MATCH_ENGINE.MAIA
    : sameLocalEngine
      ? (whiteEngine === MATCH_ENGINE.STOCKFISH ? MATCH_ENGINE.MAIA : MATCH_ENGINE.STOCKFISH)
      : blackEngine;
  const readSide = (side) => ({
    stockfish: sanitizeStockfishSettings(raw[side]?.stockfish || DEFAULT_STOCKFISH_SETTINGS),
    maia: sanitizeMaiaSettings(raw[side]?.maia || DEFAULT_MAIA_SETTINGS),
  });
  return {
    whiteEngine,
    blackEngine: normalizedBlack,
    lichessLevel: Math.round(clamp(raw.lichessLevel, 1, 8, 3)),
    white: readSide("white"),
    black: readSide("black"),
  };
}

export function getPairingMode(config) {
  if (config.whiteEngine === MATCH_ENGINE.LICHESS || config.blackEngine === MATCH_ENGINE.LICHESS) return "lichess";
  return "local";
}

export function getLichessSide(config) {
  if (config.whiteEngine === MATCH_ENGINE.LICHESS) return "white";
  if (config.blackEngine === MATCH_ENGINE.LICHESS) return "black";
  return null;
}

export function getLocalEngineSide(config) {
  return config.whiteEngine === MATCH_ENGINE.LICHESS ? "black" : "white";
}
