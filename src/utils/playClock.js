// Play clock helpers (extracted from src/pages/play.jsx in refactor phase C5).
// Pure module — no React, no Firebase, no Chessground, no UI, no side effects.
//
// The three function bodies are relocated byte-for-byte from the component scope of
// play.jsx; only `export ` was prepended to each `const` declaration. They are
// consumed unchanged: `formatClock` is passed to `ChessClockPanel` via the
// `formatClock` prop (same by-reference pattern as `emailToName`), and
// `getClockMinutesValue` / `getClockMsForMinutes` are called by `setClockFromInput`,
// `setClockFromInputSynced` and the clock-reset arrow.

import { DEFAULT_CLOCK_MINUTES } from "../constants/playConstants.js";

export const formatClock = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return "∞";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

export const getClockMinutesValue = (value) => {
  const mins = Number(value);
  if (!Number.isFinite(mins) || mins <= 0) return DEFAULT_CLOCK_MINUTES;
  return Math.max(1, Math.floor(mins));
};

export const getClockMsForMinutes = (minutes) => Math.max(60 * 1000, Math.round(minutes * 60 * 1000));
