Module: Tactics
Document: Architecture
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 1
Related Documents: README.md, FILE-MAP.md, WIRING.md, DATA-FLOW.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, GLOSSARY.md, ../ARCHITECTURE.md, firebase/SCHEMA.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Tactics Architecture

## Subsystems (`src/pages/tactics.jsx`)

| Region | Lines | Purpose |
|---|---|---|
| Imports + constants | 1–24 | `PUZZLE_SOURCES` glob (`tactics.jsx:29`), `LICHESS_KEY`, `AUTO_MOVE_DELAY_MS=1500`, `DEFAULT_FEN` |
| State | 39–135 | board/queue/puzzle/rating state + refs |
| CSV load effect | 346–460 | glob → `parseCsv` → `findColumnIndex` (`puzzleUtils.js:40`) → row map (`puzzleUtils.js`) |
| Theme extraction | 386–403 | `themes` split (gated on `LICHESS_KEY`) |
| Rating/filter | 437–446, 852–901 | auto floor + `handleLoad` |
| Solution playback | 659–841 | `performAutoMove` `useTacticsBoard.js:162`, `finishPuzzle` `tactics.jsx:327`, `loadPuzzle` `useTacticsQueue.js:229`, `handlePlayerMove` `tactics.jsx:339`, `completePlayerMove` `tactics.jsx:389` |
| Engine | 266–284 | `createTacticsEngine` |
| Firebase mirror | 99–113, 232–341, 550–572, 1019–1035, 1180 | `updateLiveBoard`, `listenLiveBoard`, `updateProfilePuzzleStats`, `listenAnswerLock`, `listenBoardControlsLock` |
| JSX | ~1042–1443 | board, picker, stats |

## Data ownership (four sources of truth)

Same pattern as Play: `chessRef` (`useTacticsBoard.js`), `groundRef` (`useTacticsBoard.js`), and the Admin mirror
`liveBoards/{uid}` (`firebase.js:716`); Tactics has no `rooms` (single-player).

## Cross-module dependencies

- Writes `liveBoards/{uid}` so Admin can watch (`useTacticsLiveBoardPush.js:72`).
- Submits compact, expiring attempt reviews through `recordTacticsReviewCallable` to
  `users/{uid}/tacticsReview/{attemptId}` and the Admin selector index. Permanent puzzle
  statistics and lesson progress remain separate (`src/hooks/tactics/useTacticsStats.js`,
  `src/hooks/tactics/useTacticsQueue.js`).
- Subscribes to `boardControlsLocks/{uid}` through `useTacticsBoardControlsLock`; Board Size
  remains available while the lock is active (`src/pages/tactics.jsx`, `TacticsBoard.jsx`).
- Uses shared engine factory (`engine/UCI-PROTOCOL.md`, Tactics section).
- Puzzle stats persist to `profiles/{uid}/puzzleStats` (`useTacticsStats.js`, `firebase.js:734`).

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- GLOSSARY.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- engine/UCI-PROTOCOL.md
