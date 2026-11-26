Module: Tactics
Document: File Map
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, ../README.md, ../INDEX.md
Owner: Docs System

# Tactics File Map

| File | Lines | Owns |
|---|---|---|
| `src/pages/tactics.jsx` | ~617 | Thin orchestrator (`export default function Tactics()` at `:34`); all state/refs/effects extracted to 20 hooks under `src/hooks/tactics/*` + `src/components/tactics/TacticsLayout.jsx` |
| `src/hooks/tactics/useTacticsBoardControlsLock.js` | — | Board Controls Lock mirror + `boardControlsLocks/{uid}` subscription |
| `src/components/tactics/TacticsEngine.js` | 143 | `createTacticsEngine` (`:78`), `analyzePosition` (`:32`) |
| `src/components/tactics/PuzzleValidator.js` | — | `validatePuzzleMove` (exact/alt_mate/top_multipv) |
| `src/components/tactics/puzzleUtils.js` | — | `parseCsv`, `findColumnIndex` (`puzzleUtils.js:40` in page), `parseMoves`, `getDests` |
| `src/components/tactics/EngineConstants.js` | — | `ALLOW_ALTERNATIVE_MOVES=true`, `ALT_MOVE_MULTIPV=3` |
| `src/assets/tactics/*.csv` | 56 files | Puzzle data (schema `PuzzleId,FEN,Moves,Rating,Themes,SAN`) |

## Where things live

- CSV parse: `useTacticsCsvLoad.js (E13 CSV load effect)`.
- Move validation: `PuzzleValidator.js` (called from `completePlayerMove` `tactics.jsx:389`).
- Engine: `TacticsEngine.js` (init at `useTacticsBoardInit.js:141`).

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- ../README.md
- ../INDEX.md

