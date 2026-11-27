import test from "node:test";
import assert from "node:assert/strict";
import { MAIA_MESSAGE } from "../src/engine/maia/maiaProtocol.js";
import { createMaiaWorkerClientCore } from "../src/engine/maia/maiaWorkerClientCore.js";
import { installMaiaWorker } from "../src/engine/maia/worker/maiaWorkerCore.js";
import { getMaiaMetrics, recordMaiaMetric } from "../src/engine/maia/maiaMetrics.js";

function createFakeWorker() {
  const posted = [];
  return {
    posted,
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminated: false,
    postMessage(data) {
      posted.push(data);
      if (data.type === MAIA_MESSAGE.DISPOSE) queueMicrotask(() => this.emit({ type: MAIA_MESSAGE.DISPOSED }));
    },
    terminate() { this.terminated = true; },
    emit(data) { this.onmessage?.({ data }); },
  };
}

function createWorkerHarness(t, { loadModules, cacheStorage, fetchImpl } = {}) {
  const oldSelf = globalThis.self;
  const oldCaches = globalThis.caches;
  const oldFetch = globalThis.fetch;
  const messages = [];
  globalThis.caches = cacheStorage;
  globalThis.fetch = fetchImpl || (async () => ({
    ok: true,
    clone() { return this; },
    async arrayBuffer() { return new Uint8Array([1, 2, 3]).buffer; },
  }));
  globalThis.self = {
    location: { origin: "https://example.test" },
    postMessage(message) { messages.push(message); },
    onmessage: null,
  };
  installMaiaWorker({
    loadModules,
    modelUrl: "https://example.test/models/maia2-rapid.onnx",
  });
  globalThis.self.onmessage({ data: {
    type: MAIA_MESSAGE.INIT,
    ortModuleUrl: "ort.js",
    maiaModuleUrl: "maia.js",
    wasmModuleUrl: "ort.wasm.js",
    wasmBinaryUrl: "ort.wasm",
  } });
  t.after(() => {
    globalThis.self = oldSelf;
    globalThis.caches = oldCaches;
    globalThis.fetch = oldFetch;
  });
  return {
    messages,
    send(data) { globalThis.self.onmessage({ data }); },
    async waitFor(predicate) {
      for (let i = 0; i < 100; i += 1) {
        if (predicate(messages)) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.fail("Timed out waiting for Maia worker message");
    },
  };
}

function createRuntimeModules({ onCreate = () => {}, onPredict = () => {} } = {}) {
  return {
    ort: {
      env: { wasm: {} },
      Tensor: class Tensor {},
      InferenceSession: {
        async create() {
          onCreate();
          return { async run() { return {}; }, release() {} };
        },
      },
    },
    createMaia: () => ({
      async predict(...args) {
        onPredict(...args);
        return { moves: [{ uci: "e2e4", probability: 1 }] };
      },
    }),
  };
}

test("worker preload is shared, initializes once, and the first move reuses that runtime", async (t) => {
  let moduleLoads = 0;
  let sessions = 0;
  let inferences = 0;
  const harness = createWorkerHarness(t, {
    loadModules: async () => {
      moduleLoads += 1;
      return createRuntimeModules({ onCreate: () => { sessions += 1; }, onPredict: () => { inferences += 1; } });
    },
  });

  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "preload-a" });
  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "preload-b" });
  await harness.waitFor((messages) => messages.filter((message) => message.type === MAIA_MESSAGE.READY).length === 2);
  harness.send({ type: MAIA_MESSAGE.REQUEST, requestId: "move-a", fen: "startpos", eloSelf: 1500, eloOppo: 1500 });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.RESULT));

  assert.equal(moduleLoads, 1);
  assert.equal(sessions, 1);
  assert.equal(inferences, 1);
});

test("worker reuses cached model bytes during preload without a network fetch", async (t) => {
  let fetches = 0;
  let modelSource = null;
  const cache = {
    async match() { return { async arrayBuffer() { return new Uint8Array([4, 5]).buffer; } }; },
    async put() {},
  };
  const harness = createWorkerHarness(t, {
    cacheStorage: { async open(name) { assert.equal(name, "iq4u-maia2-models-v1"); return cache; } },
    fetchImpl: async () => { fetches += 1; throw new Error("cache should have satisfied model read"); },
    loadModules: async () => createRuntimeModules(),
  });
  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "cache-preload" });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.READY));

  // The worker reports the source on inference results; inference uses the preloaded session.
  harness.send({ type: MAIA_MESSAGE.REQUEST, requestId: "cache-move", fen: "startpos", eloSelf: 1500, eloOppo: 1500 });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.RESULT));
  modelSource = harness.messages.find((message) => message.type === MAIA_MESSAGE.RESULT)?.metrics?.modelSource;
  assert.equal(fetches, 0);
  assert.equal(modelSource, "cache");
});

test("preload failure is surfaced and a later preload can retry", async (t) => {
  let attempts = 0;
  const harness = createWorkerHarness(t, {
    loadModules: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary module load failure");
      return createRuntimeModules();
    },
  });
  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "failed-preload" });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.ERROR && message.requestId === "failed-preload"));
  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "retry-preload" });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.READY && message.requestId === "retry-preload"));
  assert.equal(attempts, 2);
});

test("disposing during model download aborts its fetch and suppresses stale ready replies", async (t) => {
  let fetchSignal;
  let fetchAborted = false;
  const harness = createWorkerHarness(t, {
    fetchImpl: (_request, { signal }) => new Promise((_resolve, reject) => {
      fetchSignal = signal;
      signal.addEventListener("abort", () => {
        fetchAborted = true;
        reject(new DOMException("aborted", "AbortError"));
      }, { once: true });
    }),
    loadModules: async () => createRuntimeModules(),
  });
  harness.send({ type: MAIA_MESSAGE.PRELOAD, requestId: "cancel-during-download" });
  await harness.waitFor(() => fetchSignal);
  harness.send({ type: MAIA_MESSAGE.DISPOSE });
  await harness.waitFor((messages) => messages.some((message) => message.type === MAIA_MESSAGE.DISPOSED));
  assert.equal(fetchSignal.aborted, true);
  assert.equal(fetchAborted, true);
  assert.equal(harness.messages.some((message) => message.type === MAIA_MESSAGE.READY), false);
});

test("client coalesces repeated preload calls and remembers readiness", async () => {
  const worker = createFakeWorker();
  const client = createMaiaWorkerClientCore({ worker, moduleUrls: { maiaModuleUrl: "maia.js" } });
  const first = client.preload();
  const second = client.preload();
  assert.equal(first, second);
  const preloadMessages = worker.posted.filter((message) => message.type === MAIA_MESSAGE.PRELOAD);
  assert.equal(preloadMessages.length, 1);
  worker.emit({ type: MAIA_MESSAGE.READY, requestId: preloadMessages[0].requestId });
  assert.deepEqual(await first, { ready: true, requestId: preloadMessages[0].requestId, metrics: null });
  assert.deepEqual(await client.preload(), { ready: true });
  assert.equal(worker.posted.filter((message) => message.type === MAIA_MESSAGE.PRELOAD).length, 1);
  client.dispose();
});

test("disposing the client while preload is pending safely cancels that preload", async () => {
  const worker = createFakeWorker();
  const client = createMaiaWorkerClientCore({ worker, moduleUrls: {} });
  const pending = client.preload();
  client.dispose();
  assert.deepEqual(await pending, { cancelled: true, requestId: worker.posted.find((message) => message.type === MAIA_MESSAGE.PRELOAD).requestId });
  await client.dispose();
  assert.equal(worker.terminated, true);
});

test("client surfaces preload errors and permits a subsequent retry", async () => {
  const worker = createFakeWorker();
  const client = createMaiaWorkerClientCore({ worker, moduleUrls: {} });
  const failed = client.preload();
  const firstId = worker.posted.find((message) => message.type === MAIA_MESSAGE.PRELOAD).requestId;
  worker.emit({ type: MAIA_MESSAGE.ERROR, requestId: firstId, message: "network failed" });
  await assert.rejects(failed, /network failed/);
  const retry = client.preload();
  const preloadMessages = worker.posted.filter((message) => message.type === MAIA_MESSAGE.PRELOAD);
  assert.equal(preloadMessages.length, 2);
  worker.emit({ type: MAIA_MESSAGE.READY, requestId: preloadMessages[1].requestId });
  assert.equal((await retry).ready, true);
  client.dispose();
});

test("Maia metrics persist locally and compute cache hit rate without remote services", () => {
  const entries = new Map();
  const storage = {
    getItem(key) { return entries.get(key) || null; },
    setItem(key, value) { entries.set(key, value); },
  };
  recordMaiaMetric("preload-ready", { modelSource: "network", modelLoadMs: 1200 }, storage);
  recordMaiaMetric("preload-ready", { modelSource: "cache", modelLoadMs: 180 }, storage);
  recordMaiaMetric("first-maia-move", { selectionToMoveMs: 820 }, storage);
  const summary = getMaiaMetrics(storage);
  assert.equal(summary.modelLoads, 2);
  assert.equal(summary.cacheHits, 1);
  assert.equal(summary.cacheHitRate, 0.5);
  assert.equal(summary.events.at(-1).name, "first-maia-move");
});

test("first prediction after preload retains the existing worker prediction contract", async () => {
  const worker = createFakeWorker();
  const client = createMaiaWorkerClientCore({ worker, moduleUrls: {} });
  const preload = client.preload();
  const preloadId = worker.posted.find((message) => message.type === MAIA_MESSAGE.PRELOAD).requestId;
  worker.emit({ type: MAIA_MESSAGE.READY, requestId: preloadId });
  await preload;
  const prediction = client.predict({ fen: "startpos", eloSelf: 1500, eloOppo: 1400 });
  const request = worker.posted.find((message) => message.type === MAIA_MESSAGE.REQUEST);
  worker.emit({ type: MAIA_MESSAGE.RESULT, requestId: request.requestId, prediction: { moves: [{ uci: "e2e4" }] }, metrics: { inferenceMs: 4 } });
  assert.deepEqual(await prediction, { prediction: { moves: [{ uci: "e2e4" }] }, metrics: { inferenceMs: 4 }, requestId: request.requestId });
  client.dispose();
});
