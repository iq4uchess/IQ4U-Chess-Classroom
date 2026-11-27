const DEFAULT_EVENT_LIMIT = 500;
const DEFAULT_SAMPLE_LIMIT = 500;

function readOptIn(locationLike) {
  if (!locationLike) return false;
  if (new URLSearchParams(locationLike.search || "").get("playMetrics") === "1") return true;
  const hashQuery = String(locationLike.hash || "").split("?")[1] || "";
  return new URLSearchParams(hashQuery).get("playMetrics") === "1";
}

function percentile(samples, fraction) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function estimateSerializedBytes(value) {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 0 : new TextEncoder().encode(serialized).byteLength;
  } catch {
    return null;
  }
}

export function createPlayFirebaseMetrics({
  enabled,
  maxEvents = DEFAULT_EVENT_LIMIT,
  maxSamples = DEFAULT_SAMPLE_LIMIT,
  now = () => performance.now(),
  timestamp = () => Date.now(),
} = {}) {
  if (!enabled) return null;

  let events = [];
  let paths = Object.create(null);
  const activeByPath = new Map();
  let generation = 0;

  const pathStats = (path) => {
    if (!paths[path]) {
      paths[path] = {
        listenerAttachCount: 0,
        listenerDetachCount: 0,
        activeListenerCount: activeByPath.get(path) || 0,
        callbackCount: 0,
        callbackDurationsMs: [],
        callbackP50Ms: null,
        callbackP95Ms: null,
        initialSnapshotCount: 0,
        repeatedInitialSnapshots: 0,
        initialSnapshotSerializedBytesEstimate: null,
        readRequestCount: 0,
        readCompletedCount: 0,
        readErrorCount: 0,
        pendingReadCount: 0,
        readDurationsMs: [],
        lastReadDurationMs: null,
        returnedSnapshotSerializedBytesEstimate: null,
        diagnosticsOverheadMs: [],
      };
    }
    return paths[path];
  };

  const record = (event) => {
    events.push({ ...event, timestamp: timestamp() });
    if (events.length > maxEvents) events.splice(0, events.length - maxEvents);
  };

  const addSample = (stats, key, value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    stats[key].push(value);
    if (stats[key].length > maxSamples) stats[key].splice(0, stats[key].length - maxSamples);
  };

  const api = {
    enabled: true,
    listener(path, subscribe, callback) {
      let gotFirstSnapshot = false;
      const wrappedCallback = (snapshot) => {
        const callbackStarted = now();
        try {
          return callback(snapshot);
        } finally {
          const callbackDurationMs = Math.max(0, now() - callbackStarted);
          const diagnosticsStarted = now();
          const stats = pathStats(path);
          stats.callbackCount += 1;
          addSample(stats, "callbackDurationsMs", callbackDurationMs);
          stats.callbackP50Ms = percentile(stats.callbackDurationsMs, 0.5);
          stats.callbackP95Ms = percentile(stats.callbackDurationsMs, 0.95);
          record({ type: "callback", path, callbackDurationMs });

          if (!gotFirstSnapshot) {
            gotFirstSnapshot = true;
            let sizeBytesEstimate = null;
            try { sizeBytesEstimate = estimateSerializedBytes(snapshot.val()); } catch {}
            stats.initialSnapshotCount += 1;
            stats.repeatedInitialSnapshots = Math.max(0, stats.initialSnapshotCount - 1);
            if (stats.initialSnapshotSerializedBytesEstimate === null) {
              stats.initialSnapshotSerializedBytesEstimate = sizeBytesEstimate;
            }
            record({ type: "initial-snapshot", path, sizeBytesEstimate });
          }
          const diagnosticsDurationMs = Math.max(0, now() - diagnosticsStarted);
          addSample(stats, "diagnosticsOverheadMs", diagnosticsDurationMs);
          record({ type: "diagnostics-overhead", path, diagnosticsDurationMs });
        }
      };

      const unsubscribe = subscribe(wrappedCallback);
      const activeCount = (activeByPath.get(path) || 0) + 1;
      activeByPath.set(path, activeCount);
      const stats = pathStats(path);
      stats.listenerAttachCount += 1;
      stats.activeListenerCount = activeCount;
      record({ type: "attach", path, activeListenerCount: activeCount });

      let detached = false;
      return () => {
        if (detached) return typeof unsubscribe === "function" ? unsubscribe() : undefined;
        detached = true;
        try {
          return typeof unsubscribe === "function" ? unsubscribe() : undefined;
        } finally {
          const nextActiveCount = Math.max(0, (activeByPath.get(path) || 0) - 1);
          activeByPath.set(path, nextActiveCount);
          const currentStats = pathStats(path);
          currentStats.listenerDetachCount += 1;
          currentStats.activeListenerCount = nextActiveCount;
          record({ type: "detach", path, activeListenerCount: nextActiveCount });
        }
      };
    },
    async read(path, read) {
      const stats = pathStats(path);
      const readGeneration = generation;
      stats.readRequestCount += 1;
      stats.pendingReadCount += 1;
      record({ type: "read-start", path });
      const started = now();
      try {
        const result = await read();
        if (readGeneration !== generation) return result;
        const readDurationMs = Math.max(0, now() - started);
        stats.pendingReadCount = Math.max(0, stats.pendingReadCount - 1);
        stats.readCompletedCount += 1;
        stats.lastReadDurationMs = readDurationMs;
        addSample(stats, "readDurationsMs", readDurationMs);
        const diagnosticsStarted = now();
        let sizeBytesEstimate = null;
        try { sizeBytesEstimate = estimateSerializedBytes(result?.val?.()); } catch {}
        const diagnosticsDurationMs = Math.max(0, now() - diagnosticsStarted);
        stats.returnedSnapshotSerializedBytesEstimate = sizeBytesEstimate;
        addSample(stats, "diagnosticsOverheadMs", diagnosticsDurationMs);
        record({ type: "read-complete", path, readDurationMs, sizeBytesEstimate, diagnosticsDurationMs });
        return result;
      } catch (error) {
        if (readGeneration !== generation) throw error;
        const readDurationMs = Math.max(0, now() - started);
        stats.pendingReadCount = Math.max(0, stats.pendingReadCount - 1);
        stats.readErrorCount += 1;
        stats.lastReadDurationMs = readDurationMs;
        addSample(stats, "readDurationsMs", readDurationMs);
        record({ type: "read-error", path, readDurationMs });
        throw error;
      }
    },
    snapshot() {
      return {
        enabled: true,
        eventLimit: maxEvents,
        sampleLimit: maxSamples,
        events: events.map((event) => ({ ...event })),
        paths: Object.fromEntries(Object.entries(paths).map(([path, stats]) => [path, {
          ...stats,
          callbackDurationsMs: [...stats.callbackDurationsMs],
          readDurationsMs: [...stats.readDurationsMs],
          diagnosticsOverheadMs: [...stats.diagnosticsOverheadMs],
        }])),
      };
    },
    reset() {
      generation += 1;
      events = [];
      paths = Object.create(null);
      for (const [path, activeCount] of activeByPath) pathStats(path).activeListenerCount = activeCount;
    },
    export() {
      return JSON.stringify(api.snapshot(), null, 2);
    },
  };

  return api;
}

let activeMetrics = null;

export function initializePlayFirebaseMetrics({
  isDevelopment = import.meta.env?.DEV === true,
  windowObject = typeof window === "undefined" ? null : window,
} = {}) {
  if (!isDevelopment || !windowObject || !readOptIn(windowObject.location)) {
    activeMetrics = null;
    return null;
  }
  if (windowObject.__PLAY_FIREBASE_METRICS__?.enabled) {
    activeMetrics = windowObject.__PLAY_FIREBASE_METRICS__;
    return activeMetrics;
  }
  activeMetrics = createPlayFirebaseMetrics({ enabled: true });
  windowObject.__PLAY_FIREBASE_METRICS__ = activeMetrics;
  return activeMetrics;
}

export function getPlayFirebaseMetrics() {
  return activeMetrics;
}

export function subscribeMeasuredPlayValue(path, subscribe, callback) {
  const metrics = getPlayFirebaseMetrics();
  return metrics ? metrics.listener(path, subscribe, callback) : subscribe(callback);
}

export function measurePlayFirebaseRead(path, read) {
  const metrics = getPlayFirebaseMetrics();
  return metrics ? metrics.read(path, read) : read();
}

initializePlayFirebaseMetrics();
