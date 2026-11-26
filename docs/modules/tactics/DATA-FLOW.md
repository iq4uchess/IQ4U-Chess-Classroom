Module: Tactics
Document: Data Flow
Version: 1.1
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, ../ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Tactics Data Flow

## CSV → queue

- `import.meta.glob` (`tactics.jsx:29`) builds a map of hashed CSV asset URLs; `useTacticsCsvLoad` fetches only the selected set, then `parseCsv` (`puzzleUtils.js:3`) → `findColumnIndex` (`puzzleUtils.js:40`)
  → row mapping (`puzzleUtils.js`). `minRating` auto-floor (`useTacticsCsvLoad.js-446`); `handleLoad` shuffle/sort
  (`useTacticsQueue.js:270-901`).

## Local playback

- `loadPuzzle` (`useTacticsQueue.js:229`) → `scheduleAutoMove` → `performAutoMove` (`useTacticsBoard.js:162`) applies opponent
  move. Student move → `handlePlayerMove` (`tactics.jsx:339`) → `completePlayerMove` (`tactics.jsx:389`) →
  `validatePuzzleMove` (PuzzleValidator) → advance or mark incorrect.

## Firebase mirror

- Every move / drawable change / 5 s heartbeat (`useTacticsLiveBoardPush.js:80-302`) → `updateLiveBoard` (`firebase.js:716`).
- Drawable annotations also write to `boardAnnotations/students/{uid}`; `BoardAnnotationSync` listens there and applies Admin/Play arrows and circles to Tactics with live-write suppression, without changing the Admin–Play path.
- `updateProfilePuzzleStats` (`firebase.js:734`) writes **lifetime** counters (seeded from RTDB at `useTacticsLifetimeSeed.js:62`
  so a session reset never wipes history).

## Local vs remote

- Tactics is single-player; `liveBoards/{uid}` mirrors board/session state to Admin, while `boardAnnotations/students/{uid}` syncs arrows and circles between Admin, Play, and Tactics.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
