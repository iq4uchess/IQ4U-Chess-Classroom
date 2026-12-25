const OPENING_SEARCH_CONFIG = Object.freeze({
  3: { depth: 1, moveTimeMs: 50 },
  4: { depth: 1, moveTimeMs: 100 },
  5: { depth: 2, moveTimeMs: 100 },
  6: { depth: 3, moveTimeMs: 200 },
  7: { depth: 4, moveTimeMs: 300 },
  8: { depth: 10, moveTimeMs: 1000 },
  9: { depth: 15, moveTimeMs: 1500 },
  10: { depth: 20, moveTimeMs: 2000 },
});

export function getPlayOpeningStockfishConfig(value) {
  const level = Number(value);
  if (!Number.isInteger(level) || !OPENING_SEARCH_CONFIG[level]) return null;
  return { skillLevel: level, ...OPENING_SEARCH_CONFIG[level] };
}
