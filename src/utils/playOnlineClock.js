export const DEFAULT_PLAY_ONLINE_CLOCK = Object.freeze({
  whiteMs: 300000,
  blackMs: 300000,
  status: "ready",
  activeColor: "white",
  clockMode: "minutes",
});

function configuredMinutes(gameConfig) {
  const rawMinutes = gameConfig?.clockMinutes ?? gameConfig?.minutes;
  if (rawMinutes == null || rawMinutes === "") return null;
  const minutes = Number(rawMinutes);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
}

export function resolvePlayOnlineClock(clockState, gameConfig) {
  const minutes = configuredMinutes(gameConfig);
  const configuredUnlimited = gameConfig?.clockMode === "unlimited" || minutes === 0;
  const clockMode = configuredUnlimited
    ? "unlimited"
    : gameConfig?.clockMode === "minutes"
      ? "minutes"
      : clockState?.clockMode === "unlimited" ? "unlimited" : "minutes";
  const savedMinutes = Number(clockState?.minutes);
  const minutesForClock = minutes > 0
    ? minutes
    : (Number.isFinite(savedMinutes) && savedMinutes > 0 ? savedMinutes : DEFAULT_PLAY_ONLINE_CLOCK.whiteMs / 60000);
  const initialMs = clockMode === "unlimited" ? 0 : minutesForClock * 60000;

  if (clockState && typeof clockState === "object") {
    return {
      ...DEFAULT_PLAY_ONLINE_CLOCK,
      ...clockState,
      clockMode,
      status: clockState.status || DEFAULT_PLAY_ONLINE_CLOCK.status,
      activeColor: clockState.activeColor === "black" ? "black" : "white",
      minutes: clockMode === "unlimited" ? 0 : (minutes > 0 ? minutes : (Number(clockState.minutes) || minutesForClock)),
      whiteMs: clockMode === "unlimited" ? 0 : validClockValue(clockState.whiteMs, initialMs),
      blackMs: clockMode === "unlimited" ? 0 : validClockValue(clockState.blackMs, initialMs),
    };
  }

  return {
    ...DEFAULT_PLAY_ONLINE_CLOCK,
    whiteMs: initialMs,
    blackMs: initialMs,
    clockMode,
    minutes: clockMode === "unlimited" ? 0 : minutesForClock,
  };
}

function validClockValue(value, fallback) {
  if (value == null || value === "") return fallback;
  const milliseconds = Number(value);
  return Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds : fallback;
}

export function createPlayOnlineRematchClock(clockState, gameConfig) {
  const resolved = resolvePlayOnlineClock(clockState, gameConfig);
  const initialMs = resolved.clockMode === "unlimited" ? 0 : resolved.minutes * 60000;
  return {
    ...resolved,
    whiteMs: initialMs,
    blackMs: initialMs,
    status: "ready",
    activeColor: "white",
    startedAt: null,
    revision: (Number(clockState?.revision) || 0) + 1,
    autoStartOnFirstMove: true,
  };
}
