const PLAY_LEVEL_MIN = 0;
const PLAY_LEVEL_MAX = 10;
const SAMPLE_MIN_PROBABILITY = 0.01;
const LEVEL_TEMPERATURES = Object.freeze([
  10,
  8,
  5,
  1.3,
  0.6,
  1.5,
  1,
  0.8,
  0.5,
  0.25,
  0,
]);

export function getPlayStrengthProfile(value) {
  const parsed = Number(value);
  const level = Number.isFinite(parsed)
    ? Math.max(PLAY_LEVEL_MIN, Math.min(PLAY_LEVEL_MAX, Math.round(parsed)))
    : PLAY_LEVEL_MAX;

  // Maia-2 has 11 Elo buckets. Play levels now map directly from 1100 to 2100.
  const eloSelf = 1100 + level * 100;
  const eloOppo = eloSelf;
  const temperature = LEVEL_TEMPERATURES[level];

  return {
    level,
    eloSelf,
    eloOppo,
    temperature,
    minP: SAMPLE_MIN_PROBABILITY,
  };
}
