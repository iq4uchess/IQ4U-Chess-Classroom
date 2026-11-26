Module: Engine
Document: UCI Protocol
Version: 1.10
Last Updated: 2026-11-25
Last Verified: 2026-11-25
Verified Against: working-tree source at a5a04d048745750261aa543cb3f588f7fa245ffb
Lifecycle: Current
Priority: 3
Related Documents: STOCKFISH.md, ../ARCHITECTURE.md, ../GLOSSARY.md, firebase/SCHEMA.md, modules/admin/WIRING.md, ../modules/play/TRAINING.md
Owner: Docs System

# UCI Protocol (per consumer)

The exact Stockfish UCI command/response sequences differ by consumer. Active Stockfish
consumers include Admin, Tactics, Play training, and the dedicated Play-with-AI opening worker
for Levels 3â€“10's first five AI moves. Other Play-with-AI moves use Maia. Line numbers below are
verified against current source.

## Play with AI opening worker

`src/engine/stockfish/consumers/playOpeningAdapter.js` owns an isolated Stockfish worker. It waits
for `uciok` then `readyok`, applies the selected Play level as `Skill Level`, and sends
`go depth {depth} movetime {moveTimeMs}` from `playOpeningConfig.js`. The engine stops at whichever
limit it reaches first. The exact levels are L3 `1/50 ms`, L4 `1/100 ms`, L5 `2/100 ms`,
L6 `3/200 ms`, L7 `4/300 ms`, L8 `10/1000 ms`, L9 `15/1500 ms`, and L10 `20/2000 ms`.
After five successful opening moves the worker is disposed. Initialization/search failure falls
back to Maia. This consumer does not share worker state with Admin, Tactics, or Play training.

## 1. Legacy Play Stockfish service (not used by Play with AI)

> Since Play-refactor phase SVC1 these three functions live in
> `src/services/playEngineService.js`, not `src/pages/play.jsx`; `play.jsx` calls them through
> one-line same-name wrappers that bind `engineRef` (and `aiMoveTimerRef`/`aiThinkingRef` for
> `stopEngine`). The command order below is byte-identical to the pre-refactor sequence
> (runtime-verified in SVC1). Anchors are `file` + `symbol` until phase F2.

- **`ensureEngine(engineRef)`**: POST `uci`, then `isready`; resolves on `readyok`.
- **`requestBestMove(engineRef, fen, level)`**: after `readyok`,
  1. `stop`
  2. `setoption name Skill Level value {0..20}`
  3. `ucinewgame`
  4. `position fen {fen}`
  5. For regular levels, `go depth {depthCap} movetime {moveTimeCap}`.
- **Per-level caps:** `getPlayStrengthConfig()` in `playStrengthConfig.js` provides
  the depth and move-time values documented in the root `Readme`. Stockfish stops
  when either UCI limit is reached first. Levels 2 and 3 use their tactical filter
  handlers, and their candidate plus filter searches share the same configured
  move-time budget.
- **Skill Level range:** `STOCKFISH_MIN_LEVEL=0` .. `STOCKFISH_MAX_LEVEL=20`
  (`src/constants/playConstants.js`).

## 2. Admin (`src/hooks/useAdminEngine.js`)

- **`ensureEngine(i)`** (`useAdminEngine.js:129`): POST `uci`, then `getUCIOptionCommands`
  (MultiPV/Threads/Hash via `src/models/EngineSettings.js:135`), then
  `setoption name Skill Level value 20`, `setoption name UCI_LimitStrength value false`,
  `ucinewgame` (`useAdminEngine.js:147-151`).
  - **Gap (QA_REPORT Â§1.2):** there is NO `isready`/`readyok` handshake here â€” the first
    `go` may be queued before init completes.
- **`runMultipv(worker, fen, boardIndex, side)`** (`useAdminEngine.js:212`):
  1. `stop` (`useAdminEngine.js:344`)
  2. `ucinewgame` (`useAdminEngine.js:345`)
  3. `getUCIOptionCommands(settings)` (`useAdminEngine.js:346`)
  4. `position fen {fen}` (`useAdminEngine.js:347`)
  5. `go depth {depthLimit}` OR `go movetime {searchTime}` (`useAdminEngine.js:349-352`)
- **MultiPV default 5** (`src/models/EngineSettings.js:17`, used in `DEFAULT_ENGINE_SETTINGS`
  `:21-28`). Commands built by `getUCIOptionCommands` (`EngineSettings.js:135-142`):
  `MultiPV`, `Threads`, `Hash`.
- **4 workers:** `BOARD_COUNT = 4` (`useAdminEngine.js:29`) â€” one Stockfish worker per board.
- **Empty-result restart:** `emptyAnalyzeCountRef >= 2` triggers `restartEngineWorker`
  (`useAdminEngine.js:442-445`) â€” aggressive restart on checkmate/stalemate (QA_REPORT Â§1.6).
- **Diagnostics:** emits `[DIAG]` console tags; 4 Playwright specs depend on them
  (`tests/PLAYWRIGHT.md`, Phase 5). `remove-depth-debug.mjs` deletes these blocks.

## 3. Tactics (`src/components/tactics/TacticsEngine.js`)

- **`createTacticsEngine()`** (`TacticsEngine.js:78`): POST `uci`; on `uciok`, apply
  `getUCIOptionCommands({ multiPV: ALT_MOVE_MULTIPV, threads: 1, hash: 16 })`, then
  `setoption name Skill Level value 20`, `setoption name UCI_LimitStrength value false`,
  `isready`; resolves on `readyok` (`TacticsEngine.js:84-99`).
- **`analyzePosition(worker, fen, multipv, timeMs)`** (`TacticsEngine.js:32`):
  1. `position fen {fen}` (`TacticsEngine.js:67`)
  2. `setoption name MultiPV value {multipv}` (`TacticsEngine.js:68`)
  3. `go movetime {timeMs}` (`TacticsEngine.js:69`)
  - Note: NO `ucinewgame` per analysis; the engine stays initialized and just gets a new
    `position fen` + `go movetime`.
- `ALT_MOVE_MULTIPV` comes from `EngineConstants.js` (imported at `TacticsEngine.js:1`).

## 4. Play Opportunity Training (`src/engine/stockfish/consumers/trainingAdapter.js`)

- The adapter parses UCI `info score cp|mate`, depth, the full PV, and `bestmove` messages.
- A new training worker completes `uci` → `uciok` → `isready` → `readyok` before its first search. Reused workers request and await `readyok` before each evaluation; position and `go` are not sent until then.
- Training evaluations use fixed-depth `go depth 18` searches (`PLAY_TRAINING_DM_EVAL_DEFAULTS`, `trainingAdapter.js:5-8, 27-40`). The Winning Accuracy restricted search uses `go searchmoves <studentUCI> depth 18`; neither has a movetime cap. A separate 60-second watchdog covers readiness and search, reports `DM_EVAL_TIMEOUT` with the phase, rejects partial-depth results, and terminates a worker that does not drain after `stop` (`trainingAdapter.js:49-57, 124-198, 206-240`).
- `usePlayTraining` starts the original-position root search when the student's turn opens. Choosing a move executes it without waiting for score completion and reuses the root result. In Play's CPL mode, if the student's exact canonical UCI differs from Stockfish's best move, a second search from that same root FEN is restricted to the selected move. The after-move position is still searched for Decision Making Quality (`usePlayTraining.js:294-316, 886-920`; `playTrainingEvaluationService.js:390-450`). An exact best-move match skips the restricted search.
- Winning Accuracy calculates raw student-perspective CPL from those same-root results and applies `100 * exp(-CPL / 250)`. Confirmed mate outcomes use separate CPL calibration; ambiguous mate transitions produce no score. Decision Making Quality still uses the existing best-root versus after-move analysis and classification thresholds. PlayOnline does not opt into CPL mode.
- Actual depth 18, exact FEN, legal best/student UCI moves, the one-move `searchmoves` restriction, and a turn/FEN request id are checked before Play Winning Accuracy is accepted. Incomplete, cancelled, stale, or mismatched searches are unavailable. Cancelling, resetting, or replacing the active turn can stop an outstanding search; choosing a move preserves and reuses the root result (`usePlayTraining.js:284-316, 326`).
- This consumer computes Play training Winning Accuracy and Decision Making Quality/CPL. It is separate from Play-vs-AI strength requests and Admin board MultiPV analysis.
## Comparison

| Step | Play AI | Admin | Tactics | Play Training |
|---|---|---|---|---|
| handshake | `uci`â†’`isready` | `uci` (no `isready`) | `uci`â†’`uciok`â†’`isready` | new worker: `uci`â†’`uciok`â†’`isready`â†’`readyok`; reused worker: await `readyok` |
| skill | dynamic 0â€“20 | fixed 20 | fixed 20 | default engine strength |
| new game | `ucinewgame` per move | `ucinewgame` per analysis | none (kept warm) | `ucinewgame` per evaluation |
| search | `go depth {depthCap} movetime {moveTimeCap}` | `go depth`/`go movetime` | `go movetime {timeMs}` | `go depth 18` at root; for non-best Play moves, `go searchmoves {studentUCI} depth 18` at the same root; plus existing `go depth 18` after-move search for quality |
| multipv | n/a | default 5 | `ALT_MOVE_MULTIPV` | default 1 |

## Related Documents

- STOCKFISH.md
- ../ARCHITECTURE.md
- ../GLOSSARY.md
- firebase/SCHEMA.md
- modules/admin/WIRING.md
- ../modules/play/TRAINING.md
