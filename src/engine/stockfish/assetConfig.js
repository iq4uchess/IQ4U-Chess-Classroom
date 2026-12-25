export const STOCKFISH_PROFILES = Object.freeze({
  stockfish19LiteSingle: Object.freeze({
    id: "stockfish-19-lite-single",
    version: "19.0.1",
    threadMode: "single",
    strength: "lite",
    workerFile: "stockfish-19-lite-single.js",
    wasmFile: "stockfish-19-lite-single.wasm",
    sourceArchiveFile: "stockfish-19.0.1-lite-single-source.tar.gz",
    sourcePageFile: "stockfish-19.0.1-lite-single-SOURCE.html",
    sourceTextFile: "stockfish-19.0.1-lite-single-SOURCE.txt",
    licenseFile: "stockfish-19.0.1-lite-single-Copying.txt",
    authorsFile: "stockfish-19.0.1-lite-single-AUTHORS.txt",
    sha256File: "stockfish-19.0.1-lite-single-SHA256SUMS.txt",
    packageName: "stockfish",
    packageVersion: "19.0.1",
    projectAssetRoot: "third_party/stockfish/stockfish-19.0.1-lite-single",
    packageAssets: Object.freeze([
      { packagePath: "bin/stockfish-19-lite-single.js", fileName: "stockfish-19-lite-single.js", sha256: "CCB130D7FF29408531C47D859A49F91D59D4F482D05A53EB1A3231A4F624C91A" },
      { packagePath: "bin/stockfish-19-lite-single.wasm", fileName: "stockfish-19-lite-single.wasm", sha256: "EE4F115BDB2D32CADF96CADA104A05B5EC257D7AD6F57582190B49BC71F096DE" },
    ]),
    projectAssets: Object.freeze([
      { projectPath: "stockfish-19.0.1-lite-single-source.tar.gz", fileName: "stockfish-19.0.1-lite-single-source.tar.gz", sha256: "A53C94D1E0CBB0397BF3E9F3769A993AF5F2FEAE6543A044FD34010EB9E4BD7D" },
      { projectPath: "nn-61e7af4bb97d.nnue", fileName: "nn-61e7af4bb97d.nnue", sha256: "61E7AF4BB97D51EEEB25D322916F86513B5CD3A827CE189C98C6E31946F99E5B" },
      { projectPath: "stockfish-19.0.1-lite-single-Copying.txt", fileName: "stockfish-19.0.1-lite-single-Copying.txt" },
      { projectPath: "stockfish-19.0.1-lite-single-AUTHORS.txt", fileName: "stockfish-19.0.1-lite-single-AUTHORS.txt" },
      { projectPath: "stockfish-19.0.1-lite-single-SOURCE.html", fileName: "stockfish-19.0.1-lite-single-SOURCE.html" },
    ]),
    sourceArchiveUrl: "https://github.com/iq4uchess/IQ4U-Chess-Classroom/raw/refs/heads/main/public/engine/stockfish-19.0.1-lite-single-source.tar.gz",
    upstreamSourceUrl: "https://github.com/nmrugg/stockfish.js/tree/v19.0.1",
    upstreamSourceCommit: "0d5dd79",
    buildCommand: "npm run build-single-lite",
    emscriptenVersion: "6.0.9",
    networkFile: "nn-61e7af4bb97d.nnue",
    networkProjectPath: "third_party/stockfish/stockfish-19.0.1-lite-single/nn-61e7af4bb97d.nnue",
    networkSha256: "61E7AF4BB97D51EEEB25D322916F86513B5CD3A827CE189C98C6E31946F99E5B",
    obsoleteFullFiles: Object.freeze([
      "stockfish-19-single.js",
      "stockfish-19-single.wasm",
    ]),
  }),
});

// Switch engine builds by changing this build-time profile. Runtime consumers
// and scripts/copy-engine.js both read the same profile; there is no per-page
// engine selection and the Full build is not copied into release output.
export const ACTIVE_STOCKFISH_PROFILE = STOCKFISH_PROFILES.stockfish19LiteSingle;

// Keep the older named exports as derived compatibility aliases for callers.
export const STOCKFISH_VERSION = ACTIVE_STOCKFISH_PROFILE.version;
export const STOCKFISH_WORKER_FILE = ACTIVE_STOCKFISH_PROFILE.workerFile;
export const STOCKFISH_PACKAGE_ASSETS = ACTIVE_STOCKFISH_PROFILE.packageAssets;

export function getStockfishWorkerUrl(baseUrl = "/") {
  const appBase = typeof window === "undefined"
    ? new URL(baseUrl, "http://localhost/")
    : new URL(baseUrl, window.location.href);
  return new URL(`engine/${ACTIVE_STOCKFISH_PROFILE.workerFile}`, appBase).toString();
}
