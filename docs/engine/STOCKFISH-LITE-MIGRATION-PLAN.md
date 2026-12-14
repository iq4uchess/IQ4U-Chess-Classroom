---
Module: Engine
Document: Stockfish 19 Lite Migration Plan
Version: 1.0
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: working-tree source; see Phase ledger
Lifecycle: Active
Priority: 1
Related Documents: STOCKFISH.md, UCI-PROTOCOL.md, ../AI/AI-RULES.md, ../README.md
Owner: Project
---

# Stockfish 19 Lite Single-Thread Migration

## Goal and accepted decisions

Replace the browser-distributed Stockfish 19 full single-threaded engine with the matching Stockfish.js 19.0.1 Lite single-threaded build. Preserve every existing UCI consumer, engine capability, user setting, settings persistence behavior, UI flow, scoring/validation flow, and worker lifecycle contract. Do not claim evaluation equivalence: the smaller Lite NNUE is weaker, so moves, scores, and Training values can differ. This difference is explicitly accepted by the user.

- Default engine: `stockfish@19.0.1`, `stockfish-19-lite-single.js` with its matching `.wasm` and Lite NNUE `nn-61e7af4bb97d.nnue`.
- Use one central engine-profile configuration for runtime worker URL, asset copy, notices, source archive, and hashes. Future version/build changes are made through this profile; do not add an in-app engine selector.
- Preserve all existing `EngineSettings` values and the `iq4u_engine_settings` storage key. Never silently lower Hash or change any setting on memory failure.
- If engine memory allocation fails, stop that search, surface an explicit error in that consumer's existing status UI, terminate the failed worker, and leave the user's selected/stored setting unchanged.
- Keep engine strength/evaluation differences visible in the final report. Do not compare Lite and Full score outputs as if equivalent or re-tune formulas as part of this migration.
- Do not deploy, touch Firebase/Hosting or production data, or commit. Preserve all pre-existing dirty and untracked files. Build into a unique temporary output outside the existing `dist` directory.
- No phase requires intermediate approval. Keep progressing through independent work if a phase is blocked; never mark a failed or unrun acceptance check as passed.

## GPL source and distribution requirements

The installed npm package contains all five built flavors, but its published `files` list excludes the Stockfish C++ source and the `build.js`/build scripts. Therefore, the package's `Copying.txt` alone is not the required Corresponding Source. Before distributing the Lite binary, acquire and pin the source corresponding to the exact artifacts:

1. Stockfish.js source at tag `v19.0.1`, including its Emscripten glue, `build.js`, makefiles, scripts, package metadata, README/build instructions, and notices.
2. The exact Stockfish 19 source/patches incorporated by that build, including the Lite/small-network source changes.
3. The matching `nn-61e7af4bb97d.nnue` network, verified by SHA-256 against an authoritative network digest.
4. The required build recipe and Emscripten version (upstream documents 6.0.9), and all copyright/license notices.

Include these in a downloadable archive next to the engine assets, for example `public/engine/stockfish-19.0.1-lite-single-source.tar.gz`. Place `Copying.txt`, `AUTHORS`, a `SOURCE.txt` containing a direct public link to that archive and pinned upstream provenance, and a SHA-256 manifest beside the binary. The archive/link must be public, need no login, resolve in production preview, and remain available for as long as these engine binaries are distributed. The source archive is not a preload; normal page/worker loads must not download it.

Build evidence must verify the archived source, network hash, full GPL text, and notices are present. Where the pinned toolchain is available, rebuild Lite from the archived sources/network and compare the resulting engine identity/artifacts; if reproducibility differs, record the exact reason and prove that the archive still corresponds to the shipped build before migration can pass.

## Consumer behavior that must remain available

| Consumer | Existing feature contracts to preserve |
| --- | --- |
| Admin | Up to 12 watched boards; current engine worker cap; time/depth modes; MultiPV 1/2/3/4/5/10; Hash 16/32/64/128/256/512/1024; saved settings; primary/opponent PV; arrows; diagnostics; cancellation, restart, and teardown. |
| Tactics | Initialization handshake, alternate-move MultiPV validation, exact/mate/top-PV acceptance order, result shapes, cancellation and destroy. |
| Play AI | Skill Levels 0–20, opening and level-specific search/filter paths, same UCI commands/time limits, legal move application, start/stop/reset, fallback paths, diagnostics and worker disposal. |
| Play Training | Depth-18 evaluation, `searchmoves`, progress/PV/bestmove parsing, cancellation/timeouts, coordinator reuse/teardown, Accuracy/DQM/CPL result and mirror flow. Preserve formulas and state flow; accept that Lite scores may differ. |

Do not combine the consumers into one UCI sequence. Keep the existing worker factory/consumer APIs stable unless a compatibility facade proves necessary. Do not change unrelated chess logic, settings controls, score formulas, puzzle validation, Firebase behavior, or page UI. A visible engine failure message is permitted only as the memory/error recovery path required here.

## Memory-safety protocol

- Exercise every current Hash choice (`16`, `32`, `64`, `128`, `256`, `512`, `1024` MB) in real browser Web Workers. Run one memory-intensive worker at a time in an isolated browser context; do not run 1024 MB searches concurrently merely to test them.
- For each value, verify the exact `setoption name Hash value N` was sent, the worker either completes a legal search or reports an explicit allocation/search error, and the stored `hash` remains `N` after failure/reload.
- Test on a desktop browser and a low-memory mobile profile (mobile viewport/device emulation plus a constrained WebAssembly memory cap). Treat memory-cap failures as valid only when surfaced, cleaned up, and settings-preserving. Do not claim this simulation is physical-handset testing.
- Exercise normal, cancelled, failed-allocation, and repeated worker termination paths. Confirm no active worker/listener/request remains; use browser/OS process-memory telemetry across repeated create/search/terminate cycles to show memory releases or plateaus rather than grows each cycle. Call to `terminate()` alone is not proof of memory release.
- Preserve the current stored Hash on failure. No automatic downgrade, replacement engine, settings rewrite, or silent retry is allowed.

## Asset integrity and cleanup rules

- Runtime URL and `scripts/copy-engine.js` must import the same engine profile source; do not maintain independent filenames/version strings.
- Copy only the profile's matching Lite JS/WASM pair, GPL/license/source materials, and provenance manifest.
- Remove only these exact obsolete Full SF19 files from the production asset staging directory: `stockfish-19-single.js` and `stockfish-19-single.wasm`. Do not recursively clean `public/engine`, `dist`, or other directories; preserve Maia and all unrelated assets.
- Do not hand-edit or clean the existing dirty `dist`. The isolated production build output is the release artifact for validation.
- Before declaring success, inspect the isolated production output: Lite JS and matching WASM are present; source archive/link, GPL text/notices, and hashes verify; no Full Stockfish 19 JS/WASM is present; Maia and unrelated assets remain; JS/WASM MIME and base-path URLs work.

## Phase ledger and resume instructions

This section is the durable source of truth for progress. Update `Status`, `Last updated`, completed evidence, and `Next action` after every phase or meaningful blocker. Use exact test/artifact paths and observed outcomes; do not substitute estimates or assumptions.

| Phase | Status | Exit condition |
| --- | --- | --- |
| 0. Plan, rules, baseline inventory | COMPLETE | Plan, resume pointer, source/asset inventory and environment constraints are recorded. |
| 1. GPL source/provenance package | COMPLETE | Exact source, NNUE, build scripts, GPL/notices and public source archive/link/hash manifest are assembled and verified. |
| 2. Browser UCI and memory proof | COMPLETE | Full/Lite option/command matrix, all Hash settings, low-memory failure recovery, cleanup and mobile-profile checks pass. |
| 3. Central profile and Lite asset migration | COMPLETE | Runtime and copy script use one profile; exact Full assets removed from staging; source and unrelated assets are preserved. |
| 4. Four-consumer regression | COMPLETE | Admin, Tactics, Play AI/opening, and Play Training complete actual Lite Worker searches; settings, error, and teardown paths are checked. |
| 5. Isolated production build, docs and closeout | COMPLETE | Isolated production build, preview, assets, source link, routes, and all migration-specific checks pass; remaining limitations are recorded. |

**Last updated:** 2026-11-29  
**Current phase:** 5 - Isolated production build, docs and closeout.
**Completed evidence:** Phase 0 inventory is recorded above. Phase 1 packaged the exact Stockfish.js `v19.0.1` source tree (release commit `0d5dd79`) plus Lite NNUE `nn-61e7af4bb97d.nnue` and upstream build scripts into `third_party/stockfish/stockfish-19.0.1-lite-single-source.tar.gz` (1,402,047 bytes; SHA-256 `A53C94D1E0CBB0397BF3E9F3769A993AF5F2FEAE6543A044FD34010EB9E4BD7D`). The network SHA-256 is `61E7AF4BB97D51EEEB25D322916F86513B5CD3A827CE189C98C6E31946F99E5B`; its first 12 digits match the network filename and upstream `scripts/net.sh` validation. The archive listing was verified to contain `AUTHORS`, full `Copying.txt`, `IQ4U-LITE-SOURCE-NOTICE.txt`, `build.js`, `src/Makefile`, `src/evaluate.h`, the matching NNUE in upstream `src/`, and `scripts/net.sh`. Public source files are staged beside assets under `public/engine/stockfish-19.0.1-lite-single-*`, including a clickable HTML source page and SHA-256 manifest. Upstream documented build command is `npm run build-single-lite`; Emscripten is pinned to `6.0.9`. `emcc` is not available here, so no rebuild claim is made. Browser Worker and consumer completion evidence is recorded below. No production Firebase/Hosting was accessed.
**Phase 2 evidence:** `node scripts/stockfish-lite-worker-audit.mjs` wrote `benchmarks/stockfish-lite-migration/browser-worker-2026-11-28T20-27-45.315Z.json`. Full and Lite each exposed 13 UCI options; the only option difference is the expected EvalFile NNUE name. Desktop Hash 16/32/64/128/256/512/1024 all completed searches and retained their selected values. MultiPV 1/2/3/4/5/10, Skill Level 0/20, depth, movetime, `searchmoves`, cancellation, restart, and bestmove were observed. With a 128 MiB WebAssembly cap, mobile-emulated Hash 16/32/64 completed; Hash 128/256/512/1024 failed allocation. `scripts/stockfish-factory-memory-check.mjs` wrote `benchmarks/stockfish-lite-migration/factory-memory-2026-11-28T20-20-34.313Z.json` and verified typed errors, unchanged stored Hash, and termination for all four failing values. `scripts/stockfish-admin-memory-ui-check.mjs` verified the visible error, unchanged Hash 128, stopped engine, and no Firebase requests. The mobile profile is emulated, not physical-device testing. Five repeated Worker cycles all terminated; after browser startup/warm-up, working-set growth across the next four cycles was about 0.6 MiB, which is a process-level plateau, not exact per-worker memory accounting.

**Phase 3 evidence:** `src/engine/stockfish/assetConfig.js` is the shared runtime/copy profile. `scripts/copy-engine.js` checks package version and asset hashes, stages the matching Lite files and source materials, and removes only `stockfish-19-single.js` and `stockfish-19-single.wasm`. Those exact Full assets are absent from `public/engine`; the pre-existing `stockfish-19-Copying.txt` and unrelated assets remain.

**Phase 4 evidence:** `node scripts/stockfish-lite-consumer-audit.mjs` wrote `benchmarks/stockfish-lite-migration/consumer-audit-2026-11-28T20-51-49.305Z.json`: Play AI levels 2/3/4/10, Play opening, Tactics MultiPV 4, and Play Training fixed-depth `searchmoves` completed actual Lite Worker flows; all four Workers terminated. `node scripts/stockfish-admin-lite-ui-check.mjs` wrote `admin-lite-ui-2026-11-28T20-52-01.201Z.json` and proved an Admin depth-18 MultiPV search and stop. `node scripts/stockfish-admin-memory-ui-check.mjs` wrote `admin-memory-ui-2026-11-28T20-52-18.058Z.json`; the memory-failure alert path kept Hash 128, stopped the failed Worker, and made no Firebase request. Play AI now reports Stockfish opening-memory failure while continuing with Maia; Tactics reports initialization/analysis failure and does not count that move as wrong; Training exposes the evaluation error in its existing status. The focused consumer suite passed 62/62. Running `node --test tests/*.test.js` yielded 149 passes and 3 reproducible failures in the engine-free `opportunity-rule-engine.test.js` assertions for `Qb2+`, `Nf3`, and `e8=Q+`; that module is outside this migration and was left unchanged.

**Phase 5 evidence:** `node node_modules/vite/bin/vite.js build --outDir C:\Users\Arjun\AppData\Local\Temp\iq4u-stockfish-lite-build-20261129-01` built 471 modules in 3.77 seconds to a new temporary output, leaving the existing dirty `dist` untouched. `node scripts/stockfish-lite-preview-audit.mjs C:\Users\Arjun\AppData\Local\Temp\iq4u-stockfish-lite-build-20261129-01` wrote `benchmarks/stockfish-lite-migration/preview-audit-2026-11-28T20-59-37.025Z.json`. It verified all 9 required output assets and hashes, full GPLv3 text, the relative source archive link (HTTP 200), no Full Stockfish 19 JS/WASM, JavaScript MIME `text/javascript`, WASM MIME `application/wasm`, and a real preview Worker search through `bestmove e2e4`. The initial Dashboard route requested zero Stockfish engine files; the Tactics route created a Lite Worker; the actual preview search loaded the Lite JS/WASM. Dashboard, Play, Tactics, and unauthenticated Admin route resolution were checked. Four external requests were intercepted and aborted; no production Firebase/Hosting was contacted.

**Accepted tradeoff and limits:** the 1.846 MB Lite WASM replaces the 99.169 MB Full WASM; the Lite NNUE is 1.166 MB. Lite evaluation is weaker and scores/moves are not equivalent to Full. Desktop Hash 16-1024 completed; the 128 MiB mobile-emulation cap accepts Hash 16/32/64 and reports explicit allocation errors for 128-1024 without changing saved settings. This is emulation, not physical-phone validation. Emscripten 6.0.9 is unavailable here, so no source rebuild/reproducibility claim is made. The local source link was verified in preview; it is not live on Hosting because this task did not publish or deploy. The preview Admin route has no authenticated session, so its signed-in page behavior was validated by the offline Admin UI browser scripts instead.

**Next action:** migration is complete. On a later resume, read this ledger and preserve all current working-tree changes. Do not publish or deploy unless separately asked.

### Rules for a resumed session

1. Read `docs/AI/AI-RULES.md`, `docs/README.md`, and this plan before production changes. Then inspect the current `git status` and the phase-specific files/tests listed in this plan.
2. Compare the ledger with actual files/artifacts and test output. If the last recorded phase does not match repository evidence, correct the ledger and rerun its gate before moving forward.
3. Start at the first incomplete phase and its `Next action`; do not restart completed phases without a concrete stale-evidence reason. Do not overwrite, clean, reset, stash, or delete unrelated dirty/untracked content.
4. After each phase, record changed paths, exact commands, results, failures and next action here before starting the next phase. On a blocker, record it and continue work that does not depend on it.
5. Do not claim complete until every exit condition and all four consumer checks pass. Do not deploy, access production Firebase/Hosting, or commit.

## Validation plan

- **UCI/browser-worker matrix:** compare Full and Lite option declarations and exercise `uci` → `uciok` → `isready` → `readyok`, `go depth`, `go movetime`, Training `go searchmoves`, MultiPV 1/2/3/4/5/10, Skill Level range and each Hash choice. Validate parsed PVs, legal bestmove, cancellation, worker error and restart behavior.
- **Memory:** real browser worker per Hash value in isolated contexts; mobile memory-constrained profile; exact stored-setting preservation on failure; worker/resource cleanup and repeated-cycle process-memory measurements.
- **Consumer regression:** all existing offline/unit/Playwright tests specific to Admin engine, Tactics validation, Play AI/opening, Training evaluation/mirroring, settings persistence, cancellation and teardown. Do not run tests that mutate production Firebase; do not deploy. Keep any pre-existing Firebase Emulator tests deferred unless they are purely local and already authorized.
- **Preview/build:** run production preview from a separate temp output, exercise the four routes/workflows using offline fixtures, verify base path, MIME, response status, artifact SHA/source link, and no Full SF19 asset requests/output. Do not overwrite current `dist`.
- **Report:** preserve raw results, list source/network and engine hashes/sizes, list per-consumer pass/fail, report Full-vs-Lite evaluation differences as non-equivalent, and state any environment limitation plainly.

## Source references

- Stockfish.js pinned v19.0.1 source/build README: <https://raw.githubusercontent.com/nmrugg/stockfish.js/v19.0.1/README.md>
- Stockfish.js v19.0.1 source tree: <https://github.com/nmrugg/stockfish.js/tree/v19.0.1>
- Stockfish 19 Lite network identity: `nn-61e7af4bb97d.nnue`; provenance references in <https://github.com/lichess-org/stockfish-web> and the pinned Stockfish.js source.
- GPLv3: <https://www.gnu.org/licenses/gpl-3.0.en.html>
- Current installed package evidence: `node_modules/stockfish/package.json`, `node_modules/stockfish/README.md`, `node_modules/stockfish/bin/`.

## Related Documents

- `STOCKFISH.md`
- `UCI-PROTOCOL.md`
- `../AI/AI-RULES.md`
- `../README.md`
