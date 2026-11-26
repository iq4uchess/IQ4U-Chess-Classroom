export const STOCKFISH_VERSION = "19.0.1";
export const STOCKFISH_WORKER_FILE = "stockfish-19-single.js";

export const STOCKFISH_PACKAGE_ASSETS = [
  { packagePath: "bin/stockfish-19-single.js", fileName: STOCKFISH_WORKER_FILE },
  { packagePath: "bin/stockfish-19-single.wasm", fileName: "stockfish-19-single.wasm" },
  { packagePath: "Copying.txt", fileName: "stockfish-19-Copying.txt" },
];

export function getStockfishWorkerUrl(baseUrl = "/") {
  const appBase = typeof window === "undefined"
    ? new URL(baseUrl, "http://localhost/")
    : new URL(baseUrl, `${window.location.origin}/`);
  return new URL(`engine/${STOCKFISH_WORKER_FILE}`, appBase).toString();
}
