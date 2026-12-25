import { sampleMove } from "@indiefoundry/maia2-onnx";
import { getPlayStrengthProfile } from "../handlers/playStrengthProfile.js";
import { createMaiaWorkerClient } from "../maiaWorkerClient.js";

export function createPlayWithAiAdapter({
  clientFactory = createMaiaWorkerClient,
  sampleMoveFn = sampleMove,
} = {}) {
  const client = clientFactory();
  let disposed = false;
  let generation = 0;

  return {
    preload() {
      if (disposed) return Promise.reject(new Error("Play Maia adapter is disposed"));
      return client.preload();
    },

    async requestBestMove(fen, level, { isMoveAllowed, temperature } = {}) {
      if (disposed) throw new Error("Play Maia adapter is disposed");
      const currentGeneration = generation;
      const profile = getPlayStrengthProfile(level);
      const result = await client.predict({
        fen,
        eloSelf: profile.eloSelf,
        eloOppo: profile.eloOppo,
      });

      if (disposed || currentGeneration !== generation || result?.cancelled) return null;
      const prediction = isMoveAllowed
        ? {
            ...result.prediction,
            moves: result.prediction.moves.filter((move) => isMoveAllowed(move.uci)),
          }
        : result.prediction;
      if (!prediction.moves.length) return null;
      const selected = sampleMoveFn(prediction, {
        temperature: Number.isFinite(temperature) ? temperature : profile.temperature,
        minP: profile.minP,
      });

      return {
        uci: selected.uci,
        profile,
        metrics: result.metrics,
        requestId: result.requestId,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      return client.dispose();
    },
  };
}
