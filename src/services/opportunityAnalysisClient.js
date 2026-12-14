let worker;
let sequence = 0;
const pending = new Map();

function terminateWorker(instance = worker) {
  if (!instance || worker !== instance) return;
  worker = null;
  instance.onmessage = null;
  instance.onerror = null;
  instance.terminate();
}

function getWorker() {
  if (worker) return worker;
  const instance = new Worker(new URL("./opportunityAnalysisWorker.js", import.meta.url), { type: "module" });
  worker = instance;
  instance.onmessage = ({ data }) => {
    if (worker !== instance) return;
    const request = pending.get(data?.id);
    if (!request) return;
    pending.delete(data.id);
    data.error ? request.reject(new Error(data.error)) : request.resolve(data.result);
    if (pending.size === 0) terminateWorker(instance);
  };
  instance.onerror = (event) => {
    if (worker !== instance) return;
    for (const request of pending.values()) request.reject(event.error || new Error("Analysis worker failed"));
    pending.clear();
    terminateWorker(instance);
  };
  return instance;
}

export function analyzePositionAsync(payload) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      getWorker().postMessage({ id, payload });
    } catch (error) {
      pending.delete(id);
      reject(error);
      if (pending.size === 0) terminateWorker();
    }
  });
}

export function cancelOpportunityAnalysis() {
  const instance = worker;
  for (const request of pending.values()) {
    const error = new Error("Opportunity analysis cancelled");
    error.name = "AbortError";
    request.reject(error);
  }
  pending.clear();
  terminateWorker(instance);
}
