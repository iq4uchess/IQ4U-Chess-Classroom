Module: Tactics
Document: Architecture
Version: 1.1
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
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
