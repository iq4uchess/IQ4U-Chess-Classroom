const STORAGE_KEY = "iq4u.maia.metrics.v1";
const MAX_EVENTS = 100;

function getDefaultStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function readEvents(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.slice(-MAX_EVENTS) : [];
  } catch {
    return [];
  }
}

export function recordMaiaMetric(name, details = {}, storage = getDefaultStorage()) {
  const event = { name, at: Date.now(), ...details };
  const events = [...readEvents(storage), event].slice(-MAX_EVENTS);
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    // Keep in-memory/dev observability even when local storage is unavailable.
  }
  if (typeof window !== "undefined") window.__MAIA_METRICS__ = events;
  return event;
}

export function getMaiaMetrics(storage = getDefaultStorage()) {
  const events = readEvents(storage);
  const ready = events.filter((event) => event.name === "preload-ready" && ["cache", "network"].includes(event.modelSource));
  const cacheHits = ready.filter((event) => event.modelSource === "cache").length;
  return {
    events,
    modelLoads: ready.length,
    cacheHits,
    cacheHitRate: ready.length ? cacheHits / ready.length : null,
  };
}
