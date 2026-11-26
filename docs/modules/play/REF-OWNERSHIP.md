Module: Play
Document: Ref Ownership
Version: 1.3
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Parent SHA (phase C7 baseline): 9a7f5c999d796b7af0d3e66134da7242dff02f86
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Play Ref Ownership

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.

Play uses **45 `useRef`** (all in `src/pages/play.jsx`). The pattern: callbacks created
once at mount would otherwise read stale `useState` closures, so state is mirrored into a
`*Ref` and the ref is the real source of truth inside callbacks.

## Suppression refs (re-entrancy protection — DO NOT break)

| Ref | Declared in | Purpose |
|---|---|---|
| `suppressLiveWriteRef` | board/sync ref block of `src/pages/play.jsx` | prevents echo when applying admin live-board data |
| `suppressChangeRef` | board/sync ref block of `src/pages/play.jsx` | guards `events.change` (editor mode) |
| `roomMovePendingRef` | board/sync ref block of `src/pages/play.jsx` | serializes room moves; a stuck value silently swallows all moves |

These are set/cleared in `try/finally`. An early `return` added in the wrong place can
permanently wedge the board (e.g. a stuck `roomMovePendingRef` inside `syncRoomMove`).

## Shadow refs (state mirrors)

`orientationRef`, `showGuidesRef`, `moveHistoryRef`, `undoLockedRef`, `editorModeRef`,
`aiModeRef`, `currentRoomRef`, `roomStatusRef`, `gameEndedRef`, `isParticipantRef`,
`spectatingRef`, `userUidRef`, `aiThinkingRef`, `engineRef`, `clockServerOffsetRef`,
`liveSyncRevisionRef`.

## Rule

**Any new state read inside a Chessground `events.*` or Firebase `onValue` callback MUST be
mirrored into a ref.** Adding a plain `useState` read inside such a callback reads the
mount-render value (a known source of bugs — see `DEBUG-GUIDE.md`, stale-closure hazards).

## Refs passed OUT of `play.jsx` (phase C7 onward)

All 45 refs are still **declared and owned** by `src/pages/play.jsx`; none has moved. What
changed in phase C7 is that a pure util may now receive some of them as an argument:

`getRoomMovePermission` (`src/utils/playRoomPerm.js`) takes one destructured object holding
eight ref objects — `currentRoomRef`, `isParticipantRef`, `spectatingRef`,
`roomGameConfigLoadedRef`, `roomStatusRef`, `roomGameConfigRef`, `userUidRef`, `chessRef`.
`play.jsx` keeps a zero-argument wrapper of the same name that supplies them, so the three
call sites (`updateGround`, `handlePlayerMove`, `syncRoomMove`) are unchanged.

**Rule for this pattern:** pass the **ref object**, never `ref.current`. Passing the object
keeps the read inside the util, at call time, which is exactly what the original
render-closure code did — that is why the gate could be extracted while a state-reading
helper such as `getPlayerDisplayName` (phase C6) had to take explicit *values* instead.
Reading `.current` at the call site and passing the value would re-introduce the stale-capture
class of bug this whole document exists to prevent, because `updateGround` and the room-sync
functions are reachable from mount-captured Chessground `events.*` callbacks.

## Related Documents

- README.md
- ARCHITECTURE.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
