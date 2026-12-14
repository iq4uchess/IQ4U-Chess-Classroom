import { mulberry32, sampleMove } from "@indiefoundry/maia2-onnx";
import { sanitizeMaiaSettings } from "./config.js";

export function createMaiaMatchAdapter({ clientFactory = null, sampleMoveFn = sampleMove, rngFactory = mulberry32 } = {}) {
  const clientPromise = Promise.resolve().then(async () => {
    if (clientFactory) return clientFactory();
    const { createMaiaWorkerClient } = await import("../maia/maiaWorkerClient.js");
    return createMaiaWorkerClient();
  });
  let client = null;
  let disposed = false;
  let preloadPromise = null;
  let rng;
  let configuredSeed = "";

  return {
    async initialize() {
      if (disposed) throw new Error("Maia match adapter is disposed");
      if (!preloadPromise) preloadPromise = clientPromise.then((value) => { client = value; return value.preload(); });
      return preloadPromise;
    },
    async requestBestMove(fen, rawSettings = {}) {
      if (disposed) throw new Error("Maia match adapter is disposed");
      const settings = sanitizeMaiaSettings(rawSettings);
      await this.initialize();
      if (disposed) return null;
      if (configuredSeed !== settings.seed) {
        configuredSeed = settings.seed;
        rng = settings.seed === "" ? Math.random : rngFactory(Number(settings.seed));
      }
      const result = await client.predict({ fen, eloSelf: settings.eloSelf, eloOppo: settings.eloOppo });
      if (disposed || result?.cancelled) return null;
      const move = sampleMoveFn(result.prediction, {
        temperature: settings.temperature,
        ...(settings.topK === "" ? {} : { topK: Number(settings.topK) }),
        minP: settings.minP,
        rng,
      });
      return move?.uci || null;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      const value = client || await clientPromise;
      await value.dispose();
    },
  };
}
