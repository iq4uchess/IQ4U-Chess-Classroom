Module: Tactics
Document: CHANGE-IMPACT
Version: 1.1
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, WIRING.md, DATA-FLOW.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md, firebase/SCHEMA.md
Owner: Docs System

# Tactics — Change Impact

## Blast-radius matrix

| If you change… | Also check… |
|---|---|
| CSV column schema (puzzleUtils `findColumnIndex`) | `src/assets/tactics/*.csv` headers; `parseMoves` (`:49`); `getLineIndexForFen` (`useTacticsLiveBoardPush.js:72`) |
| `handlePlayerMove` acceptance logic | `PuzzleValidator.js` `validatePuzzleMove`; `EngineConstants.js` (`ALLOW_ALTERNATIVE_MOVES`, `ALT_MOVE_MULTIPV`) |
| Engine handshake (`TacticsEngine.js`) | `StockfishWorker.js` `getEngineUrl`; `EngineSettings.js` `sanitizeEngineSettings` / `getUCIOptionCommands` |
| `liveBoards/{uid}` push shape | `firebase/SCHEMA.md`; Admin `useAdminWatch` liveBoard read |
| `listenAnswerLock` key | `firebase.js` `listenAnswerLock`; Admin `useAnswerLock` |
| `TACTICS_STORAGE_KEY` payload | restore effect (`useTacticsSessionRestore.js:130`) and `abandonStaleRestore` (`useTacticsSession.js:50`) |
| `AUTO_MOVE_DELAY_MS` (`tactics.jsx:29`, 1500) | auto-move timing + finish delay (`useTacticsBoard.js:162`) |
| Lifetime counter seeding | `profiles/{uid}/puzzleStats` read (`useTacticsLifetimeSeed.js:62`); `updateProfilePuzzleStats` |

## Cross-module coupling

- **Admin** consumes `liveBoards/{uid}` and `answerLocks/{uid}` written here → keep the
  shapes identical (see `WIRING.md`, `firebase/SCHEMA.md`).
- **Engine** (`src/shared/stockfish`) is shared with Play/Admin; a Stockfish version bump
  or `getEngineUrl` change affects all three — see `engine/STOCKFISH.md`.

## Related Documents

- README.md
- WIRING.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- firebase/SCHEMA.md
