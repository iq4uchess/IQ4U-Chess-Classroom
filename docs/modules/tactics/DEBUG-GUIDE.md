Module: Tactics
Document: DEBUG-GUIDE
Version: 1.1
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, EVENT-FLOW.md, REF-OWNERSHIP.md, STATE-OWNERSHIP.md, BUG-HISTORY.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md, engine/STOCKFISH.md
Owner: Docs System

# Tactics — Debug Guide

## High-Risk Files

- `src/pages/tactics.jsx` — now a thin orchestrator (~617 lines); engine lifecycle lives in
  `useTacticsBoardInit.js` (E07), session restore in `useTacticsSessionRestore.js` (E20), and the
  live-board subscriptions in `useTacticsLiveBoardPush.js` / `useTacticsAdminBoardListener.js`.
- `src/components/tactics/TacticsEngine.js` — Stockfish handshake; message handler
  resolves only on `bestmove`/`readyok`. A worker that never emits those events leaves
  `tacticsEngineRef.current = null` and `validatePuzzleMove` rejects alternative moves.
- `src/components/tactics/PuzzleValidator.js` — acceptance order is
  exact → alt-mate → top-MultiPV. Any change here changes which student moves are accepted.

## Never-Edit List

- `src/shared/stockfish/StockfishWorker.js` — shared engine factory (LOCKED per
  `CODE-OWNERSHIP.md`).
- `src/assets/tactics/*.csv` — puzzle data; edit only via the generation pipeline.

## Known Traps

1. **"All Puzzle file" 404.** `LICHESS_KEY` ("__lichess_db_puzzle__") fetches
   `../assets/lichess_db_puzzle.csv` (`useTacticsCsvLoad.js:114`, `useTacticsCsvLoad.js:114`) at runtime. That file does **not**
   exist in `src/assets/tactics/` (only themed CSVs are present). Selecting "All Puzzle
   file" will fail to load puzzles. **Evidence:** directory listing of `src/assets/tactics/`
   shows no `lichess_db_puzzle.csv`. Documented per blueprint §6 but not yet fixed.
2. **Stale-closure Flip hazard.** See `REF-OWNERSHIP.md` ("Known stale-closure hazard").
   `updateGround` reads `orientation` state from closure.
3. **Session-restore can block init.** The restore effect (`useTacticsSessionRestore.js:130`) abandons stale state
   via `abandonStaleRestore` (`useTacticsSession.js:50`) so it never blocks; if you change the priority of
   that effect, a bad localStorage payload could wedge initialization.
4. **PuzzleId lookup.** Blueprint §6 notes a "PuzzleId lookup bug". **Evidence not found in
   current source — requires investigation** (`id` falls back to `idx+1` at `useTacticsCsvLoad.js` when no
   `name/id` column is present).
5. **Answer Lock debug noise.** `console.log("ANSWER LOCK =", locked)` (`useTacticsAnswerLock.js:75`) and
   `console.log("BUTTON DISABLED =", answerLocked)` (`TacticsBoard.jsx:46`) are left in production code.

## Test Contract

- `window.__engineLogs` is owned by Play/Admin, not Tactics. Tactics drives its engine via
  `TacticsEngine.js` only.
- `data-testid` / `title` locators: the Answer button uses `title="Answer is locked by your
  coach"` (`TacticsBoard.jsx`) when locked.

## Related Documents

- README.md
- EVENT-FLOW.md
- REF-OWNERSHIP.md
- STATE-OWNERSHIP.md
- BUG-HISTORY.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- engine/STOCKFISH.md
