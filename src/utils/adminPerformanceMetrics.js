const isAdminPerfEnabled = () => {
  if (typeof import.meta.env === "undefined" || !import.meta.env.DEV) return false;
  if (import.meta.env.VITE_ADMIN_PERF_METRICS !== "true") return false;
  return typeof window !== "undefined" && String(window.location?.hash || "").startsWith("#/admin");
};

function getMetrics() {
  if (!isAdminPerfEnabled()) return null;
  window.__ADMIN_PERF_METRICS ||= {
    counters: {},
    components: {},
    firebase: {}
  };
  return window.__ADMIN_PERF_METRICS;
}

function estimateJsonBytes(value) {
  if (value == null) return 0;
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return 0;
  }
}

export function resetAdminPerformanceMetrics() {
  if (!isAdminPerfEnabled()) return;
  window.__ADMIN_PERF_METRICS = {
    counters: {},
    components: {},
    firebase: {}
  };
}

export function recordAdminMetric(name, amount = 1) {
  const metrics = getMetrics();
  if (!metrics) return;
  metrics.counters[name] = (metrics.counters[name] || 0) + amount;
}

export function recordAdminRender(id, phase, actualDuration, baseDuration) {
  const metrics = getMetrics();
  if (!metrics) return;
  const component = metrics.components[id] ||= {
    mounts: 0,
    updates: 0,
    totalActualDurationMs: 0,
    totalBaseDurationMs: 0,
    maxActualDurationMs: 0
  };
  if (phase === "mount") component.mounts += 1;
  else component.updates += 1;
  component.totalActualDurationMs += Number(actualDuration) || 0;
  component.totalBaseDurationMs += Number(baseDuration) || 0;
  component.maxActualDurationMs = Math.max(component.maxActualDurationMs, Number(actualDuration) || 0);
}

export function recordAdminFirebase(event, listener, value) {
  const metrics = getMetrics();
  if (!metrics) return;
  const entry = metrics.firebase[listener] ||= {
    subscriptions: 0,
    unsubscriptions: 0,
    callbacks: 0,
    estimatedSnapshotJsonBytes: 0
  };
  if (event === "subscribe") entry.subscriptions += 1;
  if (event === "unsubscribe") entry.unsubscriptions += 1;
  if (event === "callback") {
    entry.callbacks += 1;
    entry.estimatedSnapshotJsonBytes += estimateJsonBytes(value);
  }
}
