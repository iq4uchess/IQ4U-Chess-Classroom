// Compatibility facade. Keep existing consumer imports stable while the
// Stockfish worker implementation lives in the dedicated engine module.
import { getStockfishWorkerUrl } from "../../engine/stockfish/assetConfig.js";

export { createStockfishWorker, terminateStockfishWorker } from "../../engine/stockfish/workerFactory.js";

export function getEngineUrl() {
  return getStockfishWorkerUrl(import.meta.env.BASE_URL || "/");
}
