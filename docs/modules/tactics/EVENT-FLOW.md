Module: Tactics
Document: EVENT-FLOW
Version: 1.1
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, REF-OWNERSHIP.md, DATA-FLOW.md, DEBUG-GUIDE.md, ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Tactics — Event Flow

## Overview

Tactics has no DOM event bus; events arrive from three sources: Chessground
callbacks, the Stockfish worker message handler, and Firebase `onValue` subscriptions.

## Chessground events

- `events.move(orig, dest)` (`useTacticsBoardInit.js:75`) → `handlePlayerMove` (`tactics.jsx:339`). This is the student's
  move entry point (only honored when `moveIndexRef % 2 === 1`, i.e. the student's turn).
- `drawable.onChange(shapes)` (`useTacticsBoard.js:93`) → writes `drawingsRef`/`drawings` and pushes to
  `liveBoards/{uid}` via `updateLiveBoard` (`useTacticsBoard.js:133`).

## Stockfish message handler

- `createTacticsEngine` resolves on `readyok` (`TacticsEngine.js:99`).
- `analyzePosition` handler (`TacticsEngine.js:32`) resolves on `bestmove` and parses `info ... multipv`
  lines (`TacticsEngine.js:10`). Used by `validatePuzzleMove` (`PuzzleValidator.js:8`).

## Firebase subscriptions (onValue)

- `listenLiveBoard(uid, cb)` (`useTacticsAdminBoardListener.js:87`): applies an **admin** board/drawing push.
  Guarded by `suppressLiveWriteRef` and `ignoreNextAdminEventRef`.
- `listenAnswerLock(uid, cb)` (`useTacticsAnswerLock.js:75`): sets `answerLockedRef` / `answerLocked`.
  Logged via `console.log` (`useTacticsAnswerLock.js:75`) — see DEBUG-GUIDE.

## Click handlers (UI)

| Handler | Declared | Trigger |
|---|---|---|
| `handleUndo` | `useTacticsBoard.js:205` | Undo button |
| `handleRedo` | `useTacticsBoard.js:214` | Redo button |
| `handleFlip` | `useTacticsBoard.js:198` | Flip button |
| `handlePrevious` | `useTacticsQueue.js:326` | Previous button |
| `handleNext` | `useTacticsQueue.js:322` | Next button |
| `handleResign` | `useTacticsQueue.js:336` | Resign button |
| `handleShowAnswer` | `useTacticsQueue.js:346` | Answer button (blocked when `answerLocked`) |
| `handleResize` | `useTacticsBoard.js:223` | board-size slider |
| `handleLoad` | `useTacticsQueue.js:270` | auto-load / set change |
| `handlePromotionChoice` | `useTacticsBoard.js:186` | promotion dialog |
| `cancelPromotion` | `useTacticsBoard.js:193` | promotion dialog dismiss |

## Timer / interval chains

- `scheduleAutoMove` (`useTacticsBoard.js:162`, 1500ms) → `performAutoMove` (`useTacticsBoard.js:162`) plays the engine/opponent
  move and schedules the next auto-move or finishes the puzzle.
- 5s live-board heartbeat (`useTacticsLiveBoardPush.js:80`–`useTacticsLiveBoardPush.js:80`) → `pushLiveBoard`.

## Related Documents

- README.md
- REF-OWNERSHIP.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- firebase/SCHEMA.md
