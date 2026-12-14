import { getStockfishWorkerUrl } from "./assetConfig.js";

const allocationFailureForwarders = new WeakMap();

function forwardAllocationFailures(worker) {
  if (!worker || typeof worker.addEventListener !== "function" || typeof worker.dispatchEvent !== "function") return;
  const handler = (event) => {
    const line = typeof event?.data === "string" ? event.data.trim() : "";
    const match = line.match(/^Failed to allocate\s+(\d+)MB for transposition table\.?$/i);
    if (!match || allocationFailureForwarders.get(worker)?.reported) return;

    const hashMb = Number(match[1]);
    const error = new Error(`Stockfish could not allocate the selected ${hashMb} MB Hash.`);
    error.name = "StockfishMemoryAllocationError";
    error.hashMb = hashMb;
    allocationFailureForwarders.set(worker, { handler, reported: true });
    const errorEvent = typeof ErrorEvent === "function"
      ? new ErrorEvent("error", { message: error.message, error })
      : Object.assign(new Event("error"), { message: error.message, error });
    worker.dispatchEvent(errorEvent);
  };
  allocationFailureForwarders.set(worker, { handler, reported: false });
  worker.addEventListener("message", handler);
}

export function createStockfishWorker() {
  let worker = null;
  const workerUrl = getStockfishWorkerUrl(import.meta.env.BASE_URL || "/");

  try {
    if (typeof Stockfish === "function") {
      worker = Stockfish();
    } else {
      worker = new Worker(workerUrl);
    }
  } catch (err) {
    try {
      worker = new Worker(workerUrl);
    } catch (e) {
      console.error("Failed to create Stockfish worker", err, e);
      throw err;
    }
  }

  forwardAllocationFailures(worker);
  return worker;
}

export function terminateStockfishWorker(worker) {
  const forwarder = worker && allocationFailureForwarders.get(worker);
  if (forwarder) {
    try { worker.removeEventListener("message", forwarder.handler); } catch {}
    allocationFailureForwarders.delete(worker);
  }
  if (worker && typeof worker.terminate === "function") {
    worker.terminate();
  }
}
