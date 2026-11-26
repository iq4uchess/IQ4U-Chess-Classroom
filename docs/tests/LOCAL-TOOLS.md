Module: Tests
Document: LOCAL-TOOLS
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7db9538333f2d445e2b83c7a7ca07998950526a0
Lifecycle: Current
Priority: 4
Related Documents: OVERVIEW.md, PLAYWRIGHT.md, ../shared/DEBUG-GUIDE.md, ../engine/STOCKFISH.md
Owner: Docs System

# Tests — Local Tools (Node scripts)

These are standalone Node scripts (no browser) used to validate engine/puzzle behavior
offline. They are **not** part of the Playwright suite.

## `scripts/sim_tactics.mjs`

- **Purpose:** offline validation of the Tactic Trainer solution lines across the puzzle
  CSVs in `src/assets/tactics/` (the blueprint calls this "197k-puzzle validation").
- **Evidence:** `TACTICS_DIR = ../src/assets/tactics` (`:7`); it re-implements
  `parseCsv`/`findColumnIndex`/`parseMoves` copied from `src/pages/tactics.jsx`
  (`:9`–`:53`) and faithfully replicates `updateGround`'s `movable.color` decision
  (`:56`–`:58`).
- **Run:** `node scripts/sim_tactics.mjs`. Emits `sim_summary.json` / `sim_broken.json`
  (present in `scripts/`).

## `verify_skill_levels.mjs` (repo root)

- **Purpose:** offline Stockfish handshake check — confirms the engine loads, reaches
  `readyok`, and returns a `bestmove` for the start position.
- **Evidence:** spawns `node_modules/stockfish/src/stockfish-17.1-asm-341ff22.js` via
  `worker_threads` (`:8`, `:15`); command sequence `uci` → `isready` →
  `setoption Skill Level 20` → `ucinewgame` → `position fen <startpos>` →
  `go movetime 2800` (`:27`–`:38`); 10s timeout (`:17`).
- **Note:** uses the **single-threaded asm.js** worker directly (same engine the app ships),
  fixed 2800ms floor matching Play (see `../engine/UCI-PROTOCOL.md`).
- **Run:** `node verify_skill_levels.mjs`.

## `remove-depth-debug.mjs` (repo root)

- **Purpose:** strips the `[DIAG]` instrumentation blocks from `src/pages/admin.jsx` that
  populate `window.__DEPTH_DEBUG__` (and `[DIAG]` log tags).
- **Evidence:** reads `src/pages/admin.jsx` (`:4`); removes 3 hardcoded blocks referencing
  `window.__DEPTH_DEBUG__` engineDepth/refDepth/stateDepth (`:7`–`:11`); writes back if
  found (`:22`–`:24`).
- **Coupling:** the diagnostic specs `depth-divergence.spec.js` and
  `slider-bug-diagnostic.spec.js` (see `OVERVIEW.md`) read `window.__DEPTH_DEBUG__`, so they
  pass **only while these blocks are present**. Running `remove-depth-debug.mjs` will break
  those specs.

## Related Documents

- OVERVIEW.md
- PLAYWRIGHT.md
- ../shared/DEBUG-GUIDE.md
- ../engine/STOCKFISH.md
