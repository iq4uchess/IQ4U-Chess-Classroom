import { MAIA_MESSAGE, isMaiaRequestMessage } from "../maiaProtocol.js";
import { createMaiaRuntime } from "../runtime/maiaRuntime.js";

export function installMaiaWorker({ loadModules, modelUrl = null }) {
  const resolvedModelUrl = modelUrl || new URL(
    `${import.meta.env.BASE_URL}models/maia2-rapid.onnx`,
    self.location.origin,
  ).href;
  let runtimePromise = null;
  let runtimeAbortController = null;
  let runtimeModuleUrls = null;
  let queue = Promise.resolve();
  const cancelledRequestIds = new Set();
  let disposed = false;

  function getRuntime() {
    if (!runtimePromise) {
      if (!runtimeModuleUrls) return Promise.reject(new Error("Maia worker was not initialized"));
      runtimeAbortController = new AbortController();
      const signal = runtimeAbortController.signal;
      runtimePromise = loadModules(runtimeModuleUrls)
        .then(({ ort, createMaia }) => {
          if (signal.aborted) throw new DOMException("Maia model loading was cancelled", "AbortError");
          ort.env.wasm.wasmPaths = {
            mjs: runtimeModuleUrls.wasmModuleUrl,
            wasm: runtimeModuleUrls.wasmBinaryUrl,
          };
          ort.env.wasm.numThreads = 1;
          return createMaiaRuntime({ ort, createMaia, modelUrl: resolvedModelUrl, signal });
        })
        .catch((error) => {
          runtimePromise = null;
          runtimeAbortController = null;
          throw error;
        });
    }
    return runtimePromise;
  }

  function postError(requestId, error) {
    self.postMessage({
      type: MAIA_MESSAGE.ERROR,
      requestId,
      code: "MAIA_INFERENCE_FAILED",
      message: error instanceof Error ? error.message : String(error),
    });
  }

  self.onmessage = ({ data }) => {
    if (
      data?.type === MAIA_MESSAGE.INIT &&
      typeof data.ortModuleUrl === "string" &&
      typeof data.maiaModuleUrl === "string" &&
      typeof data.wasmModuleUrl === "string" &&
      typeof data.wasmBinaryUrl === "string"
    ) {
      runtimeModuleUrls = {
        ortModuleUrl: data.ortModuleUrl,
        maiaModuleUrl: data.maiaModuleUrl,
        wasmModuleUrl: data.wasmModuleUrl,
        wasmBinaryUrl: data.wasmBinaryUrl,
      };
      return;
    }

    if (data?.type === MAIA_MESSAGE.CANCEL && typeof data.requestId === "string") {
      cancelledRequestIds.add(data.requestId);
      return;
    }

    if (data?.type === MAIA_MESSAGE.DISPOSE) {
      disposed = true;
      const pendingRuntime = runtimePromise;
      runtimePromise = null;
      runtimeAbortController?.abort();
      cancelledRequestIds.clear();
      Promise.resolve(pendingRuntime)
        .then((runtime) => runtime?.dispose())
        .catch(() => {})
        .finally(() => self.postMessage({ type: MAIA_MESSAGE.DISPOSED }));
      return;
    }

    if (data?.type === MAIA_MESSAGE.PRELOAD && typeof data.requestId === "string") {
      if (disposed) return;
      getRuntime()
        .then((runtime) => {
          if (!disposed) self.postMessage({
            type: MAIA_MESSAGE.READY,
            requestId: data.requestId,
            metrics: { modelSource: runtime.modelSource, modelLoadMs: runtime.modelLoadMs },
          });
        })
        .catch((error) => { if (!disposed) postError(data.requestId, error); });
      return;
    }

    if (!isMaiaRequestMessage(data)) return;
    const { requestId, fen, eloSelf, eloOppo } = data;

    queue = queue.then(async () => {
      if (disposed) return;
      if (cancelledRequestIds.has(requestId)) {
        cancelledRequestIds.delete(requestId);
        return;
      }

      try {
        const runtime = await getRuntime();
        if (disposed || cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          return;
        }
        const startedAt = performance.now();
        const prediction = await runtime.predict(fen, eloSelf, eloOppo);
        const inferenceMs = Math.max(0, performance.now() - startedAt);
        if (disposed || cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          return;
        }

        self.postMessage({
          type: MAIA_MESSAGE.RESULT,
          requestId,
          prediction,
          metrics: {
            modelLoadMs: runtime.modelLoadMs,
            modelSource: runtime.modelSource,
            inferenceMs,
          },
        });
      } catch (error) {
        if (!disposed && !cancelledRequestIds.has(requestId)) postError(requestId, error);
        cancelledRequestIds.delete(requestId);
      }
    });
  };
}
