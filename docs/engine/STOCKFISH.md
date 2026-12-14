Module: Engine
Document: Stockfish
Version: 1.5
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Lifecycle: Current
Priority: 2
Related Documents: STOCKFISH-LITE-MIGRATION-PLAN.md, UCI-PROTOCOL.md, ../ARCHITECTURE.md, ../GLOSSARY.md, ../CODE-OWNERSHIP.md, firebase/SCHEMA.md
Owner: Docs System

# Stockfish Engine (worker lifecycle)

Stockfish is used by Admin, Tactics, and Play training analysis. In local **Play with AI**, a
separate consumer also uses Stockfish for Levels 3–10 during the AI's first five moves; Maia-2
handles other turns. The opening consumer owns a separate worker instance but uses the same local
single-thread Stockfish asset/factory. It does not change other consumers' worker lifecycles.

## Active profile: Stockfish.js 19.0.1 Lite single-thread

The active profile is `stockfish-19-lite-single`. Runtime and asset staging both read
`src/engine/stockfish/assetConfig.js`; the profile maps the Lite JavaScript worker, its matching
WASM and NNUE, the GPL source archive, and integrity hashes. The runtime factory is
`src/engine/stockfish/workerFactory.js`, and `scripts/copy-engine.js` removes only the exact
obsolete Full Stockfish 19 JavaScript/WASM pair from `public/engine`. The former
`src/shared/stockfish/StockfishWorker.js` details below describe the previous Stockfish 17.1
baseline and are not the active worker path for Admin, Tactics, Play, or Training.

The Lite NNUE is smaller and weaker than the Full Stockfish 19 network. Evaluation and move
choices can differ; scores are not interchangeable. On a memory-limited browser, a Hash
allocation failure is shown in that consumer's status UI, the failed Worker is terminated, and
the selected Hash setting is retained. See
[`STOCKFISH-LITE-MIGRATION-PLAN.md`](STOCKFISH-LITE-MIGRATION-PLAN.md) for exact source
provenance, current migration phase, browser evidence, tests, and resume instructions.

## Worker factory — `src/shared/stockfish/StockfishWorker.js`

> Historical pre-migration details follow. Use the active profile above for current paths and behavior.

- `getEngineUrl()` (`StockfishWorker.js:13-17`) resolves
  `${BASE_URL}engine/stockfish-17.1-asm-341ff22.js`. `BASE_URL` comes from
  `import.meta.env.BASE_URL` (set to `./` by `vite.config.js:6`), so the URL is stable across
  dev, build, GitHub Pages, and Firebase Hosting.
- `createStockfishWorker()` (`StockfishWorker.js:21-40`) prefers a global `Stockfish()`
  factory if present, else `new Worker(getEngineUrl())` (with a second `new Worker` attempt
  in `catch`).
- `terminateStockfishWorker()` (`StockfishWorker.js:43-47`) terminates a worker.
- **LOCKED-by-design:** the module "intentionally does NOT contain engine commands, chess
  logic, or UI" (`StockfishWorker.js:1-5`) so it can be shared without changing behavior.

## Engine asset staging — `scripts/copy-engine.js`

`predev` / `prebuild` run `node scripts/copy-engine.js` (`package.json:9`, `:11`), which
copies `stockfish-17.1-asm-341ff22.js` from `node_modules/stockfish/src/` into
`public/engine/`. If you skip this, the worker 404s.

> **Double-hardcoded version string (footgun):** the engine filename is hardcoded in TWO
> places — `src/shared/stockfish/StockfishWorker.js:7` and `scripts/copy-engine.js`. A
> `stockfish` package bump MUST update both, or the engine fails to load (per `AI-RULES.md`
> Hard DON'T #3).

## asm.js, not WASM

Because the build ships the asm.js build, there is **no `SharedArrayBuffer`** and no COOP/
COEP headers (`vite.config.js` has only `plugins` + `base`). The engine is single-threaded;
`Threads`/`Hash` UCI options have limited effect. `setoption name Threads` is applied but
bounded by `resolveEffectiveThreads` (`src/models/EngineSettings.js:121`).

## Test contract — `window.__engineLogs`

Play maintains a ring buffer (cap 400) of engine worker messages. The function lives in
`src/utils/playEngineLog.js` (moved there verbatim from the module scope of
`src/pages/play.jsx` in Play-refactor phase C2, `.kilo/plans/play-refactor-plan.md` §19);
`play.jsx` imports it and still owns all 9 call sites:

```js
// src/utils/playEngineLog.js
import { ENGINE_LOG_LIMIT } from "../constants/playConstants.js"; // = 400 (phase C1)

export function appendEngineLog(entry) {
  try {
    if (typeof window === "undefined") return;
    window.__engineInstrumentationActive = true;
    const list = Array.isArray(window.__engineLogs) ? window.__engineLogs : [];
    list.push(entry);
    if (list.length > ENGINE_LOG_LIMIT) {
      list.splice(0, list.length - ENGINE_LOG_LIMIT);   // FIFO trim
    }
    window.__engineLogs = list;
    window.__engineLogCount = list.length;
  } catch {}
}
```

Each `entry` has the shape:

```
{ type: "worker-created" | "command" | "response", workerId: string, line: string, timestamp: number }
```

- `type: "worker-created"` — emitted in `ensureEngine` (`src/services/playEngineService.js`
  since Play-refactor phase SVC1; it was in `src/pages/play.jsx`).
- `type: "response"` — every engine line (the worker `onmessage` handler in `ensureEngine`).
- `type: "command"` — every `postMessage`: `uci` and `isready` in `ensureEngine`, then
  `stop` → `setoption name Skill Level value <n>` → `ucinewgame` → `position fen <fen>` →
  `go movetime <ms>` in `requestBestMove` (same file).

> Anchors in this section are precise `file:line` (the Play refactor per
> `.kilo/plans/play-refactor-plan.md` is complete; `playEngineService.js` / `playEngineLog.js` own the code).

This buffer is the legacy Stockfish diagnostics contract. Maia Play-with-AI tests no longer
assert UCI commands here; they verify Maia worker activity, legal move application, and
cancellation separately. Keep the entry shape stable for any consumers that still inspect it.
See `tests/OVERVIEW.md` and `modules/play/MAIA-INTEGRATION-PLAN.md`.

## Related Documents

- UCI-PROTOCOL.md
- STOCKFISH-LITE-MIGRATION-PLAN.md
- ../ARCHITECTURE.md
- ../GLOSSARY.md
- ../CODE-OWNERSHIP.md
- firebase/SCHEMA.md
