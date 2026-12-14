import { normalizeCanonicalHistory } from "../domain/moveHistory.js";

let worker = null;
let sequence = 0;
const pending = new Map();

function fallback(raw) {
  return new Promise((resolve) => {
    const run = () => {
      try { resolve(normalizeCanonicalHistory(raw)); } catch { resolve([]); }
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 800 });
    else setTimeout(run, 0);
  });
}

function getWorker() {
  if (worker || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./adminHistoryWorker.js", import.meta.url), { type: "module" });
    worker.onmessage = (event) => {
      const item = pending.get(event.data?.id);
      if (!item) return;
      pending.delete(event.data.id);
      if (event.data.error) item.reject(new Error(event.data.error));
      else item.resolve(event.data.history || []);
    };
    worker.onerror = () => {
      const entries = [...pending.values()];
      pending.clear();
      worker?.terminate();
      worker = null;
      entries.forEach(({ raw, resolve }) => fallback(raw).then(resolve));
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Normalize potentially large notation off the UI thread. */
export function normalizeAdminHistory(raw) {
  const list = Array.isArray(raw) ? raw : Object.values(raw || {});
  if (!list.length) return Promise.resolve([]);
  const activeWorker = getWorker();
  if (!activeWorker) return fallback(raw);
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, raw });
    try { activeWorker.postMessage({ id, raw }); }
    catch {
      pending.delete(id);
      fallback(raw).then(resolve);
    }
  });
}

export function terminateAdminHistoryWorker() {
  worker?.terminate();
  worker = null;
  for (const { raw, resolve } of pending.values()) fallback(raw).then(resolve);
  pending.clear();
}
