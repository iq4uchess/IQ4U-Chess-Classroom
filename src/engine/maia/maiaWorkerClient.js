import { createMaiaWorkerClientCore } from "./maiaWorkerClientCore.js";
import ortModuleUrl from "onnxruntime-web/wasm?url";
import maiaModuleUrl from "@indiefoundry/maia2-onnx?url";
import wasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmBinaryUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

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
  return createMaiaWorkerClientCore({
    worker,
    moduleUrls: { ortModuleUrl, maiaModuleUrl, wasmModuleUrl, wasmBinaryUrl },
  });
}
