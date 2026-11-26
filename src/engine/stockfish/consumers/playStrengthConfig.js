import {
  STOCKFISH_MIN_LEVEL,
  STOCKFISH_MAX_LEVEL,
} from "../../../constants/playConstants.js";

const PLAY_DEPTH_CAPS = [1, 1, 1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 18, 20, 30];
const PLAY_MOVE_TIME_CAPS_MS = [50, 50, 100, 100, 100, 100, 150, 150, 200, 200, 300, 300, 350, 400, 450, 500, 800, 1000, 2000, 2500, 3000];

// Play uses Stockfish's native Skill Level and caps each search by both depth
// and time. Stockfish stops when it reaches either UCI limit first.
export function getPlayStrengthConfig(level) {
  const requestedLevel = Number(level);
  const skillLevel = Number.isFinite(requestedLevel)
    ? Math.max(STOCKFISH_MIN_LEVEL, Math.min(STOCKFISH_MAX_LEVEL, Math.round(requestedLevel)))
    : STOCKFISH_MAX_LEVEL;

  return {
    skillLevel,
    depth: PLAY_DEPTH_CAPS[skillLevel],
    moveTimeMs: PLAY_MOVE_TIME_CAPS_MS[skillLevel],
  };
}
