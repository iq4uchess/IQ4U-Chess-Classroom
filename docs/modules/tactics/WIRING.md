Module: Tactics
Document: Wiring
Version: 1.2
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, EVENT-FLOW.md, ../ARCHITECTURE.md, firebase/SCHEMA.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Tactics Wiring

## Import map (`src/pages/tactics.jsx` — 23 hook imports + constants/components, ~lines 1-30)

- `Chess` from `chess.js` (`:1`); `LICHESS_KEY` / `AUTO_MOVE_DELAY_MS` from `constants/tacticsConstants.js`.
- 20 extracted hooks imported from `src/hooks/tactics/*` (identity, board, stats, queue, session, mirror,
  counters, restore-payload, puzzle-sets, board-init, live-board-push, lifetime-seed, unmount-cleanup,
  csv-load, admin-board-listener, guides-redraw, auto-load, persist, stats-emit, session-restore,
  answer-lock) — called in fixed order in the body.
- `validatePuzzleMove` from `components/tactics/PuzzleValidator.js`; `TacticsLayout` from
  `components/tactics/TacticsLayout.jsx`; page CSS (`styles/play.css`, `styles/tactics.css`).
- Firebase helpers (`db`, `get`, `ref`, `updateLiveBoard`, `listenLiveBoard`, `updateProfilePuzzleStats`,
  `listenAnswerLock`) are now imported inside the owning hooks, **not** in the page.

## Export

- Only `export default function Tactics()` (`tactics.jsx:34`).

## Firebase paths used

- `liveBoards/{uid}` — `updateLiveBoard` (`useTacticsLiveBoardPush.js:72`, `useTacticsBoard.js:133`, `useTacticsLiveBoardPush.js`, `firebase.js:716`), `listenLiveBoard`
  (`useTacticsAdminBoardListener.js:87`).
- `boardAnnotations/students/{uid}` — writes from `useTacticsBoardInit.js`; `BoardAnnotationSync` listens in `TacticsLayout`. Admin and Play use the same student-scoped annotation channel.
- `profiles/{uid}/puzzleStats` — `updateProfilePuzzleStats` (`useTacticsStats.js`, `firebase.js:716`); read at `useTacticsLifetimeSeed.js:62`.
- `answerLocks/{uid}` — `listenAnswerLock` (`useTacticsAnswerLock.js:75`).

## Recent Firebase paths

- `users/{uid}/tacticsReview/{attemptId}` and `adminWatchIndex/tacticsReviews/{uid}/{attemptId}` hold compact expiring attempts and Admin selector summaries, submitted through `recordTacticsReviewCallable` (`src/services/playTrainingService.js`, `src/hooks/tactics/useTacticsStats.js`, `functions/src/tacticsReview.js`).
- `boardControlsLocks/{uid}` is subscribed through `useTacticsBoardControlsLock` and the shared `useRealtimeBoardControlsLock` hook; Board Size stays accessible.
- `liveBoards/{uid}` transient fields are cleared on unmount by `useTacticsUnmountCleanup.js`.

## Engine hooks

- `createTacticsEngine()` (`useTacticsBoardInit.js:141`) → `src/components/tactics/TacticsEngine.js`. Sequence in
  `engine/UCI-PROTOCOL.md` (Tactics section). Used only by `validatePuzzleMove`.

## Chessground config

- Constructed in a `[]`-ish effect (deps `[user?.uid]`, `useTacticsBoardInit.js:75`); `events.move` →
  `handlePlayerMove` (`tactics.jsx:339`). Double board-creation risk under StrictMode (see `DEBUG-GUIDE.md`).

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- engine/UCI-PROTOCOL.md

