Module: Tactics
Document: README
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, RENDER-TREE.md, CHANGE-IMPACT.md, BUG-HISTORY.md, GLOSSARY.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md
Owner: Docs System

# Tactics Trainer Module

## Overview

`Tactics` is a self-contained puzzle trainer whose page (`src/pages/tactics.jsx`) is a thin
orchestrator (~617 lines) that wires 20 extracted hooks under `src/hooks/tactics/*`; the
presentational tree lives in `src/components/tactics/TacticsLayout.jsx`, with a small
engine/validator/parser under `src/components/tactics/`. It loads puzzles from CSV files,
plays the solution line against the student, validates moves (exact → alt-mate → Stockfish
MultiPV), and mirrors board state to `liveBoards/{uid}` for the Admin watch.

## Responsibilities

- Enumerate CSV puzzle sets via `import.meta.glob` in URL mode; the selected CSV is fetched on demand, so puzzle rows are emitted as static `.csv` assets rather than large JavaScript chunks.
- Parse CSV, filter by min rating, build a queue.
- Drive Chessground + chess.js through the solution line (opponent auto-moves, student plays).
- Validate student moves; mirror to Firebase; honor admin Answer Lock.
- Sync arrows and circles with the student's `boardAnnotations` channel in both directions; remote application is guarded from echoing back into `liveBoards` or the annotation channel.

## Entry Point

- `src/pages/tactics.jsx (Tactics() export)` — `export default function Tactics()`.
- Lazy-loaded at `src/App.jsx:9`, routed at `src/App.jsx:28` (`/tactics`).

## Public API (module-internal)

- `createTacticsEngine` (`useTacticsBoardInit.js:141`) → `src/components/tactics/TacticsEngine.js`.
- `validatePuzzleMove` → `src/components/tactics/PuzzleValidator.js`.
- Helpers from `src/components/tactics/puzzleUtils.js`: `parseCsv`, `findColumnIndex`,
  `parseMoves`, `getMoveHintAtIndex`, `getLineIndexForFen`, `getDests`.

## Related Documents

- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- RENDER-TREE.md
- CHANGE-IMPACT.md
- BUG-HISTORY.md
- GLOSSARY.md
- ../README.md
- ../ARCHITECTURE.md
- ../INDEX.md

