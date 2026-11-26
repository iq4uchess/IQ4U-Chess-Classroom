// Play page module constants (extracted from src/pages/play.jsx in refactor phase C1).
// Pure values only — no logic, no React, no Firebase.

export const DEFAULT_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const DEFAULT_CLOCK_MINUTES = 10;
export const DEFAULT_CLOCK_MS = DEFAULT_CLOCK_MINUTES * 60 * 1000;
export const AI_BOARD_MIN_DELAY_MS = 500;
export const STOCKFISH_MIN_LEVEL = 0;
export const STOCKFISH_MAX_LEVEL = 20;
export const DEFAULT_AI_VS_LEVEL = "10";
export const ENGINE_LOG_LIMIT = 400;
export const INVITE_EXPIRY_MS = 10 * 60 * 1000;
export const ROOM_AUTO_ATTACH_MAX_AGE_MS = 10 * 60 * 1000;
export const ADMIN_LIVE_SYNC_MAX_AGE_MS = 60 * 1000;
export const VOICE_RTC_CONFIG = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }
  ]
};
