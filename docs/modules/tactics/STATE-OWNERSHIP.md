Module: Tactics
Document: STATE-OWNERSHIP
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, WIRING.md, REF-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, ../CODE-OWNERSHIP.md, firebase/SCHEMA.md
Owner: Docs System

# Tactics — State Ownership

## Overview

All UI state for the Tactics trainer lives inside the single `Tactics` component
(`src/pages/tactics.jsx`). The page is now a **thin orchestrator** — every `useState`/`useRef` and all
  22 effects live in 20 hooks under `src/hooks/tactics/*` (the page calls them in fixed order and passes
  identifiers down). Ownership detail is in `REF-OWNERSHIP.md`.
declared inline. State that must survive React's stale-closure problem inside the
Stockfish message handler / timer callbacks is mirrored into a companion `useRef`.

## State Table (useState)

| State | Concern | Declared | Mutated by |
|---|---|---|---|
| `boardSize` | board pixel size | `useTacticsBoard.js (boardSize)` | `handleResize` (`useTacticsBoard.js:223`) |
| `answerLocked` | admin Answer Lock visible state | `useTacticsMirror.js (answerLocked)` | `listenAnswerLock` sub (`useTacticsAnswerLock.js:75`) |
| `boardControlsLocked` | admin Board Controls Lock visible state | `useTacticsMirror.js (boardControlsLocked)` | `listenBoardControlsLock` sub (`useTacticsBoardControlsLock.js`) |
| `promotionRequest` | pending pawn-promotion dialog | `useTacticsBoard.js (promotionRequest)` | `handlePlayerMove` (`tactics.jsx:339`), `handlePromotionChoice` (`useTacticsBoard.js:186`) |
| `puzzleSets` | available CSV set options | `useTacticsQueue.js (puzzleSets)` | effect `useTacticsPuzzleSets.js:56` |
| `selectedSet` | chosen puzzle set path | `useTacticsQueue.js (selectedSet)` | select `onChange` (`useTacticsQueue.js`) |
| `themes` | lichess theme tokens | `useTacticsQueue.js (themes)` | set-loader effects `useTacticsCsvLoad.js`,`useTacticsCsvLoad.js` |
| `selectedTheme` | chosen theme | `useTacticsQueue.js (selectedTheme)` | select `onChange` (`useTacticsQueue.js`) |
| `isSetLoading` | loader in-flight flag | `useTacticsQueue.js (isSetLoading)` | set-loader effect |
| `puzzles` | parsed puzzle rows | `useTacticsQueue.js (puzzles)` | set-loader effect `useTacticsCsvLoad.js:110` (E13) |
| `queue` | ordered puzzle queue (session) | `useTacticsQueue.js (queue)` | `handleLoad` (`useTacticsQueue.js:270`), restore `useTacticsSessionRestore.js` |
| `queueIndex` | position in queue | `useTacticsQueue.js (queueIndex)` | `loadNextPuzzle` (`useTacticsQueue.js:261`), `handlePrevious` (`useTacticsQueue.js:326`) |
| `currentPuzzle` | active puzzle object | `useTacticsQueue.js (currentPuzzle)` | `loadPuzzle` (`useTacticsQueue.js:229`) |
| `currentMoves` | parsed solution tokens | `useTacticsQueue.js (currentMoves)` | `loadPuzzle` (`useTacticsQueue.js:229`) |
| `currentFormat` | `"san"` | `"uci"` | `useTacticsQueue.js (currentFormat)` | `loadPuzzle` (`useTacticsQueue.js:229`) |
| `moveIndex` | step within solution | `useTacticsQueue.js (moveIndex)` | `performAutoMove` (`useTacticsBoard.js:162`), `completePlayerMove` (`tactics.jsx:389`) |
| `minRating` | rating floor filter | `useTacticsQueue.js (minRating)` | number input `useTacticsBoard.js` |
| `minRatingAuto` | auto-floor toggle | `useTacticsQueue.js (minRatingAuto)` | set-loader `useTacticsCsvLoad.js` |
| `puzzlesCount` | **session** solved count | `useTacticsStats.js (puzzlesCount)` | `finishPuzzle` (`tactics.jsx:327`), `handleResign` (`useTacticsQueue.js:336`) |
| `incorrectCount` | **session** wrong count | `useTacticsStats.js (incorrectCount)` | `completePlayerMove` (`tactics.jsx:389`) |
| `lastRating` | last solved rating | `useTacticsStats.js (lastRating)` | `finishPuzzle` (`tactics.jsx:327`) |
| `orientation` | board side | `useTacticsBoard.js (orientation)` | `handleFlip` (`useTacticsBoard.js:198`) |
| `showSettings` | settings popover | `useTacticsBoard.js (showSettings)` | button `TacticsBoard.jsx` |
| `showGuides` | legal-move dots | `useTacticsBoard.js (showGuides)` | checkbox `TacticsBoard.jsx` |
| `drawings` | Chessground shapes (UI mirror) | `useTacticsBoard.js (drawings)` | drawable `onChange` (`useTacticsBoard.js:93`) |
| `sessionRestored` | restore completed flag | `useTacticsSession.js (sessionRestored)` | restore effect `useTacticsSessionRestore.js:130` |

## Lifetime vs Session counters

`puzzlesCount` / `incorrectCount` are **per-session** counters (reset in `handleLoad`,
`useTacticsStats.js`–`useTacticsStats.js`). The **lifetime** totals are kept in refs `lifetimeSolvedRef` /
`lifetimeIncorrectRef` (`useTacticsStats.js`, `useTacticsStats.js`), seeded from `profiles/{uid}/puzzleStats`
(`useTacticsLifetimeSeed.js:62`–`useTacticsLifetimeSeed.js:62`) and written to Firebase by `syncPuzzleStats` (`useTacticsStats.js`). They are never
reset by a new session — see `REF-OWNERSHIP.md`.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- ../CODE-OWNERSHIP.md
- firebase/SCHEMA.md

