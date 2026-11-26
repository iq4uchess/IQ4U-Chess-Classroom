Module: Tactics
Document: REF-OWNERSHIP
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Tactics — Ref Ownership (stale-closure pattern)

## Overview

Tactics uses the same stale-closure ref pattern as Play: any value read inside the
Stockfish message handler, `setTimeout`/`setInterval` callbacks, or the Firebase
`onValue` subscription must be read from a `useRef` mirror, not from closure state,
because those callbacks are created once and never see updated `useState` values.

## Ref Table

| Ref | Purpose | Mirrors | Declared |
|---|---|---|---|
| `boardRef` | Chessground mount node | — | `useTacticsBoard.js (boardRef)` |
| `chessRef` | `chess.js` instance | — | `useTacticsBoard.js (chessRef)` |
| `groundRef` | Chessground API handle | — | `useTacticsBoard.js (groundRef)` |
| `tacticsEngineRef` | Stockfish worker wrapper | — | `useTacticsBoard.js (tacticsEngineRef)` |
| `autoTimerRef` | auto-move timer id | — | `useTacticsBoard.js (autoTimerRef)` |
| `redoRef` | undo stack of moves | — | `useTacticsBoard.js (redoRef)` |
| `liveBoardUnsubRef` | `listenLiveBoard` unsub | — | `useTacticsMirror.js (liveBoardUnsubRef)` |
| `suppressLiveWriteRef` | guards re-entrant live writes | — | `useTacticsMirror.js (suppressLiveWriteRef)` |
| `answerLockedRef` | Answer Lock for handlers | `answerLocked` | `useTacticsMirror.js (answerLockedRef)` |
| `puzzlesCountRef` | session solved (handler read) | `puzzlesCount` | `useTacticsStats.js (puzzlesCountRef)` |
| `incorrectCountRef` | session wrong (handler read) | `incorrectCount` | `useTacticsStats.js (incorrectCountRef)` |
| `movesRef` | solution tokens (handler read) | `currentMoves` | `useTacticsQueue.js (movesRef)` |
| `formatRef` | format (handler read) | `currentFormat` | `useTacticsQueue.js (formatRef)` |
| `moveIndexRef` | step (handler read) | `moveIndex` | `useTacticsQueue.js (moveIndexRef)` |
| `drawingsRef` | shapes (handler read) | `drawings` | `useTacticsBoard.js (drawingsRef)` |
| `lastMoveRef` | last move (declared, unused write) | — | `useTacticsBoard.js (lastMoveRef)` |
| `queueRef` | queue (handler read) | `queue` | `useTacticsQueue.js (queueRef)` |
| `queueIndexRef` | queue pos (handler read) | `queueIndex` | `useTacticsQueue.js (queueIndexRef)` |
| `currentPuzzleRef` | active puzzle (handler read) | `currentPuzzle` | `useTacticsQueue.js (currentPuzzleRef)` |
| `showGuidesRef` | guides flag (handler read) | `showGuides` | `useTacticsBoard.js (showGuidesRef)` |
| `autoLoadSignatureRef` | de-dupe auto-load key | — | `useTacticsSession.js (autoLoadSignatureRef)` |
| `pendingAutoLoadRef` | auto-load requested | — | `useTacticsSession.js (pendingAutoLoadRef)` |
| `restoredPayloadRef` | localStorage restore payload | — | `useTacticsSession.js (restoredPayloadRef)` |
| `sessionRestoredRef` | restore completed (handler read) | `sessionRestored` | `useTacticsSession.js (sessionRestoredRef)` |
| `ignoreNextAdminEventRef` | swallow one admin push | — | `useTacticsSession.js (ignoreNextAdminEventRef)` |
| `lifetimeSolvedRef` | **lifetime** solved total | — | `useTacticsStats.js (lifetimeSolvedRef)` |
| `lifetimeIncorrectRef` | **lifetime** wrong total | — | `useTacticsStats.js (lifetimeIncorrectRef)` |

## Why each mirror exists

- `moveIndexRef` / `movesRef` / `formatRef` are read inside `performAutoMove`,
  `handlePlayerMove`, `completePlayerMove` which run from Chessground event + timer
  callbacks. If they read `useState`, the solver would always see the initial `0` /
  empty values.
- `puzzlesCountRef` / `incorrectCountRef` are read by `syncPuzzleStats` (`useTacticsStats.js`–`useTacticsStats.js`)
  called from timer/engine callbacks.
- `answerLockedRef` is read by `handleShowAnswer` (`useTacticsQueue.js:346`) and `handlePlayerMove` so a
  lock set by the admin subscription is honored even though the subscription was
  established once.

## Known stale-closure hazard (Flip)

Blueprint §6 flags a "stale-closure Flip bug". `updateGround` (`useTacticsBoard.js:93`) reads the
`orientation` **state** variable from its closure. Because `updateGround` is called from
many callbacks, a stale `orientation` can be applied after a flip in some timing
windows. **Evidence not found in current source — requires investigation** against
`handleFlip` (`useTacticsBoard.js:198`) and the auto-move path.

## Related Documents

- README.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md

