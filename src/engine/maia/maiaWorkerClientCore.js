import { MAIA_MESSAGE } from "./maiaProtocol.js";

let clientSequence = 0;

export function createMaiaWorkerClientCore({ worker, moduleUrls }) {
  const pending = new Map();
  const pendingPreloads = new Map();
  let disposed = false;
  let modelReady = false;
  let preloadPromise = null;
  let disposePromise = null;
  let disposeTimeout = null;
  let resolveDispose = null;

  const finishDispose = () => {
    if (disposeTimeout) clearTimeout(disposeTimeout);
    disposeTimeout = null;
    worker.terminate();
    resolveDispose?.();
    resolveDispose = null;
  };

  worker.postMessage({ type: MAIA_MESSAGE.INIT, ...moduleUrls });

  const settleAll = (error) => {
    for (const [requestId, request] of pending) {
      pending.delete(requestId);
      if (error) request.reject(error);
      else request.resolve({ cancelled: true, requestId });
    }
    for (const [requestId, request] of pendingPreloads) {
      pendingPreloads.delete(requestId);
      if (error) request.reject(error);
      else request.resolve({ cancelled: true, requestId });
    }
    if (error) preloadPromise = null;
  };

  worker.onmessage = ({ data }) => {
    if (data?.type === MAIA_MESSAGE.DISPOSED) {
      finishDispose();
      return;
    }
    if (data?.type === MAIA_MESSAGE.ERROR && !data.requestId) {
      disposed = true;
      const error = new Error(data.message || "Maia worker initialization failed");
      error.code = data.code || "MAIA_WORKER_INIT_FAILED";
      settleAll(error);
      if (disposePromise) finishDispose();
      else worker.terminate();
      return;
    }

    const preload = pendingPreloads.get(data?.requestId);
    if (data?.type === MAIA_MESSAGE.READY && preload) {
      pendingPreloads.delete(data.requestId);
      modelReady = true;
      preload.resolve({ ready: true, requestId: data.requestId, metrics: data.metrics || null });
      return;
    }
    if (data?.type === MAIA_MESSAGE.ERROR && preload) {
      pendingPreloads.delete(data.requestId);
      preloadPromise = null;
      const error = new Error(data.message || "Maia model preload failed");
      error.code = data.code || "MAIA_PRELOAD_FAILED";
      preload.reject(error);
      return;
    }

    const request = pending.get(data?.requestId);
    if (!request) return;
    if (data.type === MAIA_MESSAGE.RESULT) {
      pending.delete(data.requestId);
      request.resolve({ prediction: data.prediction, metrics: data.metrics, requestId: data.requestId });
    } else if (data.type === MAIA_MESSAGE.ERROR) {
      pending.delete(data.requestId);
      const error = new Error(data.message || "Maia inference failed");
      error.code = data.code || "MAIA_INFERENCE_FAILED";
      request.reject(error);
    }
  };

  worker.onerror = (event) => {
    disposed = true;
    const error = new Error(event?.message || "Maia worker failed");
    settleAll(error);
    if (disposePromise) finishDispose();
    else worker.terminate();
  };
  worker.onmessageerror = () => {
    disposed = true;
    const error = new Error("Maia worker returned an unreadable message");
    settleAll(error);
    if (disposePromise) finishDispose();
    else worker.terminate();
  };

  return {
    preload() {
      if (disposed) return Promise.reject(new Error("Maia worker client is disposed"));
      if (modelReady) return Promise.resolve({ ready: true });
      if (preloadPromise) return preloadPromise;

      const requestId = `maia-preload-${++clientSequence}`;
      preloadPromise = new Promise((resolve, reject) => {
        pendingPreloads.set(requestId, { resolve, reject });
        try {
          worker.postMessage({ type: MAIA_MESSAGE.PRELOAD, requestId });
        } catch (error) {
          pendingPreloads.delete(requestId);
          preloadPromise = null;
          reject(error);
        }
      });
      return preloadPromise;
    },

    predict({ fen, eloSelf, eloOppo }) {
      if (disposed) return Promise.reject(new Error("Maia worker client is disposed"));
      if (
        typeof fen !== "string" ||
        !fen.trim() ||
        !Number.isFinite(eloSelf) ||
        !Number.isFinite(eloOppo)
      ) {
        return Promise.reject(new TypeError("Maia prediction needs a FEN and finite ratings"));
      }
      const requestId = `maia-${++clientSequence}`;
      return new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        try {
          worker.postMessage({ type: MAIA_MESSAGE.REQUEST, requestId, fen, eloSelf, eloOppo });
        } catch (error) {
          pending.delete(requestId);
          reject(error);
        }
      });
    },

    cancel(requestId) {
      const request = pending.get(requestId);
      if (!request) return false;
      pending.delete(requestId);
      request.resolve({ cancelled: true, requestId });
      try {
        worker.postMessage({ type: MAIA_MESSAGE.CANCEL, requestId });
      } catch {
        // Removing the pending entry still prevents a late result from escaping.
      }
      return true;
    },

    dispose() {
      if (disposePromise) return disposePromise;
      if (disposed) return Promise.resolve();
      disposed = true;
      settleAll(null);
      disposePromise = new Promise((resolve) => { resolveDispose = resolve; });
      try {
        worker.postMessage({ type: MAIA_MESSAGE.DISPOSE });
      } catch {
        finishDispose();
        return disposePromise;
      }
      disposeTimeout = setTimeout(finishDispose, 1500);
      return disposePromise;
    },
  };
}
