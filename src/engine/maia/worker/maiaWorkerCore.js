import { MAIA_MESSAGE, isMaiaRequestMessage } from "../maiaProtocol.js";
import { createMaiaRuntime } from "../runtime/maiaRuntime.js";

const MODEL_URL = new URL(
  `${import.meta.env.BASE_URL}models/maia2-rapid.onnx`,
  self.location.origin,
).href;

export function installMaiaWorker({ loadModules }) {
  let runtimePromise = null;
  let runtimeModuleUrls = null;
  let queue = Promise.resolve();
  const cancelledRequestIds = new Set();

  function getRuntime() {
    if (!runtimePromise) {
      if (!runtimeModuleUrls) return Promise.reject(new Error("Maia worker was not initialized"));
      runtimePromise = loadModules(runtimeModuleUrls)
        .then(({ ort, createMaia }) => {
          ort.env.wasm.wasmPaths = {
            mjs: runtimeModuleUrls.wasmModuleUrl,
            wasm: runtimeModuleUrls.wasmBinaryUrl,
          };
          ort.env.wasm.numThreads = 1;
          return createMaiaRuntime({ ort, createMaia, modelUrl: MODEL_URL });
        })
        .catch((error) => {
          runtimePromise = null;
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
      const pendingRuntime = runtimePromise;
      runtimePromise = null;
      if (pendingRuntime) {
        pendingRuntime.then((runtime) => runtime.dispose()).catch(() => {});
      }
      cancelledRequestIds.clear();
      return;
    }

    if (!isMaiaRequestMessage(data)) return;
    const { requestId, fen, eloSelf, eloOppo } = data;

    queue = queue.then(async () => {
      if (cancelledRequestIds.has(requestId)) {
        cancelledRequestIds.delete(requestId);
        return;
      }

      try {
        const runtime = await getRuntime();
        if (cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          return;
        }
        const startedAt = performance.now();
        const prediction = await runtime.predict(fen, eloSelf, eloOppo);
        const inferenceMs = Math.max(0, performance.now() - startedAt);
        if (cancelledRequestIds.has(requestId)) {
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
        if (!cancelledRequestIds.has(requestId)) postError(requestId, error);
        cancelledRequestIds.delete(requestId);
      }
    });
  };
}
