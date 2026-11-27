const MODEL_CACHE_NAME = "iq4u-maia2-models-v1";

async function readModelBytes(modelUrl, { fetchImpl, cacheStorage, signal }) {
  const request = new Request(modelUrl, { credentials: "same-origin", signal });

  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(MODEL_CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        if (signal?.aborted) throw new DOMException("Maia model loading was cancelled", "AbortError");
        return { bytes: new Uint8Array(await cached.arrayBuffer()), source: "cache" };
      }
    } catch {
      // Storage can be unavailable or full. Continue with a network fetch.
    }
  }

  const response = await fetchImpl(request, { signal });
  if (!response.ok) {
    throw new Error(`Maia model request failed (${response.status})`);
  }

  const bytes = new Uint8Array(await response.clone().arrayBuffer());
  if (signal?.aborted) throw new DOMException("Maia model loading was cancelled", "AbortError");
  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(MODEL_CACHE_NAME);
      await cache.put(request, response);
    } catch {
      // The model remains usable for this session even if persistent caching fails.
    }
  }

  return { bytes, source: "network" };
}

function normalizeSession(session) {
  return {
    run: async (feeds) => {
      const outputs = await session.run(feeds);
      return {
        // Some exported Maia-2 graphs preserve the upstream output name.
        logits_move: outputs.logits_move ?? outputs.logits_maia,
        logits_value: outputs.logits_value,
      };
    },
  };
}

export async function createMaiaRuntime({
  ort,
  createMaia,
  modelUrl,
  fetchImpl = globalThis.fetch,
  cacheStorage = globalThis.caches,
  now = () => performance.now(),
  signal,
}) {
  if (!ort?.InferenceSession || !ort?.Tensor || typeof createMaia !== "function") {
    throw new TypeError("Maia runtime dependencies are unavailable");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("This browser does not provide fetch() for Maia model loading");
  }
  if (typeof modelUrl !== "string" || !modelUrl) {
    throw new TypeError("A Maia model URL is required");
  }
  if (signal?.aborted) throw new DOMException("Maia model loading was cancelled", "AbortError");

  if (ort.env?.wasm) ort.env.wasm.numThreads = 1;
  const loadStartedAt = now();
  const { bytes, source } = await readModelBytes(modelUrl, { fetchImpl, cacheStorage, signal });
  if (signal?.aborted) throw new DOMException("Maia model loading was cancelled", "AbortError");
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
  });
  const modelLoadMs = Math.max(0, now() - loadStartedAt);
  const maia = createMaia({ session: normalizeSession(session), Tensor: ort.Tensor });

  return {
    modelLoadMs,
    modelSource: source,
    predict: (fen, eloSelf, eloOppo) => maia.predict(fen, eloSelf, eloOppo),
    dispose: () => session.release?.(),
  };
}
