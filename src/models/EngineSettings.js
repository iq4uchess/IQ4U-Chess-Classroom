/**
 * Centralized EngineSettings Model for Stockfish settings.
 */

export const ENGINE_SEARCH_MODES = ["time", "depth"];
export const ENGINE_SEARCH_TIME_OPTIONS = [0.5, 1, 2, 3, 5, 10, 20, 30, 60]; // Options in seconds for UI
export const ENGINE_DEPTH_LIMIT_OPTIONS = [
  8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
];
export const ENGINE_MULTIPV_OPTIONS = [1, 2, 3, 4, 5, 10];
export const ENGINE_THREADS_OPTIONS = [1];
export const ENGINE_HASH_OPTIONS = [16, 32, 64, 128, 256, 512, 1024];

export const ENGINE_SEARCH_MODE_DEFAULT = "time";
export const ENGINE_SEARCH_TIME_DEFAULT = 3000; // in milliseconds
export const ENGINE_DEPTH_LIMIT_DEFAULT = 18;
export const ENGINE_MULTIPV_DEFAULT = 5;
export const ENGINE_THREADS_AUTO_DEFAULT = 1;
export const ENGINE_HASH_DEFAULT = 128;

export const DEFAULT_ENGINE_SETTINGS = {
  mode: ENGINE_SEARCH_MODE_DEFAULT,
  searchTime: ENGINE_SEARCH_TIME_DEFAULT,
  depthLimit: ENGINE_DEPTH_LIMIT_DEFAULT,
  multiPV: ENGINE_MULTIPV_DEFAULT,
  threads: ENGINE_THREADS_AUTO_DEFAULT,
  hash: ENGINE_HASH_DEFAULT,
};

export const CENTRAL_SETTINGS_KEY = "iq4u_engine_settings";

/**
 * Normalizes and validates raw settings.
 */
export function sanitizeEngineSettings(rawSettings = {}) {
  const mode = ENGINE_SEARCH_MODES.includes(rawSettings.mode)
    ? rawSettings.mode
    : ENGINE_SEARCH_MODE_DEFAULT;

  let searchTime = Number(rawSettings.searchTime);
  if (!Number.isFinite(searchTime) || searchTime <= 0) {
    searchTime = ENGINE_SEARCH_TIME_DEFAULT;
  }

  let depthLimit = Number(rawSettings.depthLimit);
  if (
    !Number.isFinite(depthLimit) ||
    !ENGINE_DEPTH_LIMIT_OPTIONS.includes(depthLimit)
  ) {
    depthLimit = ENGINE_DEPTH_LIMIT_DEFAULT;
  }

  let multiPV = Number(rawSettings.multiPV);
  if (!Number.isFinite(multiPV) || !ENGINE_MULTIPV_OPTIONS.includes(multiPV)) {
    multiPV = ENGINE_MULTIPV_DEFAULT;
  }

  let hash = Number(rawSettings.hash);
  if (!Number.isFinite(hash) || !ENGINE_HASH_OPTIONS.includes(hash)) {
    hash = ENGINE_HASH_DEFAULT;
  }

  return {
    mode,
    searchTime,
    depthLimit,
    multiPV,
    // Stockfish 19 single-threaded WASM does not support changing Threads.
    threads: 1,
    hash,
  };
}

/**
 * Loads EngineSettings from localStorage.
 */
export function loadEngineSettings() {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_ENGINE_SETTINGS };
  }

  try {
    const centralData = localStorage.getItem(CENTRAL_SETTINGS_KEY);
    if (centralData) {
      const parsed = JSON.parse(centralData);
      return sanitizeEngineSettings(parsed);
    }
  } catch (error) {
    console.error("Error loading engine settings:", error);
  }

  return { ...DEFAULT_ENGINE_SETTINGS };
}

/**
 * Saves EngineSettings to central localStorage key.
 */
export function saveEngineSettings(settings) {
  if (typeof localStorage === "undefined") return;

  const sanitized = sanitizeEngineSettings(settings);

  try {
    localStorage.setItem(CENTRAL_SETTINGS_KEY, JSON.stringify(sanitized));
  } catch (error) {
    console.error("Error saving engine settings:", error);
  }
}

/**
 * Resolves threads count to a concrete number.
 */
export function resolveEffectiveThreads(threads) {
  return 1;
}

/**
 * Returns array of Stockfish setoption commands for the settings.
 */
export function getUCIOptionCommands(settings) {
  const sanitized = sanitizeEngineSettings(settings);
  return [
    `setoption name MultiPV value ${sanitized.multiPV}`,
    `setoption name Hash value ${sanitized.hash}`,
  ];
}
