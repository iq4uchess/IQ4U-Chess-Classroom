Module: Tests
Document: OVERVIEW
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 4
Related Documents: PLAYWRIGHT.md, LOCAL-TOOLS.md, ../README.md, ../INDEX.md, ../AI/AI-DEBUGGING.md, ../engine/STOCKFISH.md
Owner: Docs System

# Tests — Overview

For the permanent regression suite and change-impact mapping, run
`npm run test:regressions:phase6` and consult `REGRESSION-REGISTRY.md`. The isolated
command uses Auth, RTDB, and Functions emulators and excludes the production `tests/bugs/`
suite.

## Inventory (35 spec files)

The `tests/` tree contains **35 files**: 23 in `tests/` and 12 in `tests/bugs/`
(verified by directory listing). See `PLAYWRIGHT.md` for how each config selects them.

### `tests/` (23 files)

| File | What it covers |
|---|---|
| `helpers.js` | shared Playwright fixtures/helpers |
| `auth.setup.js` | global auth setup (writes `admin.json`/`student.json`) — see `PLAYWRIGHT.md` |
| `play.spec.js` | Play page Phase 1: load, AI level, start/stop, reset, rapid reset (5 tests) |
| `admin.spec.js` | Admin page Phase 1: load, boards, engine toggle, depth slider persist, etc. (14 tests) |
| `maia-play.spec.js` | Play-with-AI Maia worker, legal move application, level/Elo labels, reset recovery, and no Stockfish invocation |
| `worker.spec.js` | Maia worker cancellation: Stop must prevent a pending result from moving the board |
| `multipv.spec.js` | Phase 3 MultiPV: arrows, command/response sequence, worker cleanup (5 tests) |
| `multipv-investigation.spec.js` | Phase 3 MultiPV deep investigation (12 tests) |
| `arrows.spec.js` | Phase 6 arrow investigation: admin shapes on/off, play has none, stale clear (4 tests) |
| `flip-regression.spec.js` | Flip button toggles orientation (1 test) |
| `firebase.spec.js` | Phase 7 Firebase sync stress: room board, rapid moves, reset (3 tests — touches RTDB) |
| `race-condition.spec.js` | Phase 4 race conditions: reset/AI/level/page/click rapid (5 tests) |
| `regression.spec.js` | Phase 8 consolidated: play end-to-end, cross-page stress (3 tests) |
| `depth-divergence.spec.js` | Depth divergence diagnostic — reads `window.__DEPTH_DEBUG__` (couples with `remove-depth-debug.mjs`) |
| `diagnostic-depth.spec.js` | Engine depth monitoring diagnostic |
| `stale-depth.spec.js` | Stale depth investigation |
| `slider-bug-diagnostic.spec.js` | Slider/depth diagnostic — reads `window.__DEPTH_DEBUG__` + `[DIAG]` tags (couples with `remove-depth-debug.mjs`) |
| `lastmove-repro.spec.js` | Play last-move highlight repro (target of `playwright.repro.config.js`) |
| `tactics-scenarios.spec.js` | Tactic Trainer scenarios: mate-in-1/2, winning, reject, perf, worker init (10 tests) |
| `tactics-validator.spec.js` | PuzzleValidator regression: exact/alt/top-MultiPV/mate/reject (6 tests) |
| `investigate_smoke.spec.js` | Smoke: what renders on `/play`, auth resolves (1 test) |
| `pointer-delivery-investigation.spec.js` | Pointer delivery investigation (e2->e4, g1->f3) |
| `debug-test.spec.js` | Debug admin: engine on/analyze |

### `tests/bugs/` (12 files)

| File | What it covers |
|---|---|
| `helpers.js` | bug-suite helpers |
| `admin-analysis-regressions.spec.js` | MultiPV arrow styling + last-move highlight across undo/redo/reset/refresh (2 tests) |
| `admin-opponent-pv-arrows.spec.js` | Opponent PV arrow brush assignment (red/orange) (2 tests) |
| `dbg-undo-local.spec.js` | Undo syncs student local + room board (1 test) |
| `live-puzzle-stats.spec.js` | Every student writes correct puzzle session to Firebase (1 test — **writes live RTDB**) |
| `online-undo-presence-break.spec.js` | Undo next-move sync + presence recovery (2 tests — **live RTDB**) |
| `startpos-fen-proof.spec.js` | Undo next-move sync after startpos FEN replace (1 test — **live RTDB**) |
| `state-move-instrumentation.spec.js` | `state.events.move` instrumentation (runtime, no source mod) |
| `timer-sync.spec.js` | Timer synchronization regression: 6 scenarios (start/reset/refresh/drift) |
| `undo-next-move-sync.spec.js` | After Undo, next move syncs to Admin board (1 test — **live RTDB**) |
| `live-puzzle-stats-observer.mjs` | standalone observer harness (not a spec) |
| `observer.mjs` | standalone observer harness (not a spec) |

## Diagnostic-spec coupling (important)

`depth-divergence.spec.js` (`:54`–`:56`) and `slider-bug-diagnostic.spec.js`
(`:25`, `:54`–`:61`) read `window.__DEPTH_DEBUG__`, which is populated only by the
`[DIAG]` instrumentation blocks in `src/pages/admin.jsx`. `remove-depth-debug.mjs` (root)
strips exactly those blocks. **These specs therefore pass only while the `[DIAG]`
instrumentation is present**; after `remove-depth-debug.mjs` runs they will fail. The
blueprint (§2.6, §15 R5) flags 4 such diagnostic specs — `diagnostic-depth.spec.js` and
`stale-depth.spec.js` are named diagnostic specs but were **not** found to read
`window.__DEPTH_DEBUG__` in the current source (**evidence: grep for `__DEPTH_DEBUG__` only
matches the two files above**); their exact instrumentation dependency *requires
investigation*.

## Engine test contract

`maia-play.spec.js` and `worker.spec.js` exercise the Maia worker and Play move behavior; they do
not expect Stockfish UCI commands. The legacy `window.__engineLogs` buffer
(`{ type, workerId, line, timestamp }`) remains separate and unchanged. See
`../engine/STOCKFISH.md` and `../modules/play/MAIA-INTEGRATION-PLAN.md`.

## Related Documents

- PLAYWRIGHT.md
- LOCAL-TOOLS.md
- ../README.md
- ../INDEX.md
- ../AI/AI-DEBUGGING.md
- ../engine/STOCKFISH.md
