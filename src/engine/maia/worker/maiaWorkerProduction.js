import * as ort from "onnxruntime-web/wasm";
import { createMaia } from "@indiefoundry/maia2-onnx";
import { installMaiaWorker } from "./maiaWorkerCore.js";

installMaiaWorker({ loadModules: async () => ({ ort, createMaia }) });
