import { MAIA_MESSAGE } from "./maiaProtocol.js";
import ortModuleUrl from "onnxruntime-web/wasm?url";
import maiaModuleUrl from "@indiefoundry/maia2-onnx?url";
import wasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmBinaryUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

let clientSequence = 0;

export function createMaiaWorker() {
  if (import.meta.env.DEV) {
    return new Worker(new URL("./worker/maiaWorker.js", import.meta.url), {
      type: "module",
      name: "iq4u-maia-play-ai",
    });
  }
  return new Worker(new URL("./worker/maiaWorkerProduction.js", import.meta.url), {
    type: "module",
    name: "iq4u-maia-play-ai",
  });
}

export function createMaiaWorkerClient({ workerFactory = createMaiaWorker } = {}) {
  const worker = workerFactory();
  const pending = new Map();
  let disposed = false;

  worker.postMessage({
    type: MAIA_MESSAGE.INIT,
    ortModuleUrl,
    maiaModuleUrl,
    wasmModuleUrl,
    wasmBinaryUrl,
  });

  const settleAll = (error) => {
    for (const [requestId, request] of pending) {
      pending.delete(requestId);
      if (error) request.reject(error);
      else request.resolve({ cancelled: true, requestId });
    }
  };

  worker.onmessage = ({ data }) => {
    if (data?.type === MAIA_MESSAGE.ERROR && !data.requestId) {
      disposed = true;
      const error = new Error(data.message || "Maia worker initialization failed");
      error.code = data.code || "MAIA_WORKER_INIT_FAILED";
      settleAll(error);
      worker.terminate();
      return;
    }
    const request = pending.get(data?.requestId);
    if (!request) return; // cancelled, disposed, or stale request
    if (data.type === MAIA_MESSAGE.RESULT) {
      pending.delete(data.requestId);
      request.resolve({
        prediction: data.prediction,
        metrics: data.metrics,
        requestId: data.requestId,
      });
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
    worker.terminate();
  };
  worker.onmessageerror = () => {
    disposed = true;
    const error = new Error("Maia worker returned an unreadable message");
    settleAll(error);
    worker.terminate();
  };

  return {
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
          worker.postMessage({
            type: MAIA_MESSAGE.REQUEST,
            requestId,
            fen,
            eloSelf,
            eloOppo,
          });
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
      if (disposed) return;
      disposed = true;
      settleAll(null);
      try {
        worker.postMessage({ type: MAIA_MESSAGE.DISPOSE });
      } catch {
        // Termination below is the final cleanup boundary.
      }
      worker.terminate();
    },
  };
}
