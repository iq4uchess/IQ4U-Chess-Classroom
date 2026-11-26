import { getStockfishWorkerUrl } from "./assetConfig.js";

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

  return worker;
}

export function terminateStockfishWorker(worker) {
  if (worker && typeof worker.terminate === "function") {
    worker.terminate();
  }
}
