Module: Admin
Document: Architecture
Version: 1.5
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 1
Related Documents: README.md, FILE-MAP.md, WIRING.md, DATA-FLOW.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, GLOSSARY.md, ../ARCHITECTURE.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Admin Architecture

`Admin()` (`src/pages/admin.jsx:69`) is a thin component that calls ~15 hooks and renders
3 components. **100% of state/refs/effects/Firebase subscriptions/Stockfish orchestration
reside in the hooks** (per the admin-refactor-plan: the component retains none of the old
logic).

## Hook tree (imports at `admin.jsx:32-46`)

| Hook | One-line purpose |
|---|---|
| `useMoveHistories` | per-board move history; subscribes via `listenMoveHistory` |
| `useChessgroundBoards` | board refs, grounds, games, sizes, flip, resize |
| `useAdminEngineArrows` | local MultiPV `autoShapes`, separate from user annotation shapes |
| `usePresenceState` | online-presence list |
| `useAdminPuzzleStats` | puzzle stats display |
| `useUndoLock` | admin-side undo lock state |
| `useAnswerLock` | admin-side answer lock state (`[AL]`) |
| `useBoardControlsLock` | admin-side board-controls lock state |
| `useMatchLink` | match duration input, create White/Black seat links, copy both |
| `useAdminEngine` | engine workers + analysis pipeline (E1) — see `engine/UCI-PROTOCOL.md` |
| `useNotationSync` | notation ↔ FEN sync |
| `usePresenceSubscriptions` | presence/Firebase listeners |
| `useAdminWatch` | watch student `liveBoards/{uid}` |
| `useAdminDebugLogs` | `[AL]` Answer-Lock runtime instrumentation |
| `useEngineTeardown` | engine cleanup on unmount |
| `useBoardActions` | board action handlers |

Components: `EngineSettingsBar`, `HeaderBar`, `BoardCard` (`admin.jsx:47-49`).

`HeaderBar` lets the teacher set match duration in whole minutes (1–180, default 10).
`useMatchLink` passes that duration to `createMatchRoom`; the created room stores its initial
`clockState` and exposes one link per seat. The teacher UID is stored as `meta.createdBy` and
is not inserted as a player participant. Play joins these Admin matches through the dedicated `joinAdminMatchSeat` service; ordinary Play invite joins retain their existing path.

## Subsystems (component-level)

- Board grid/list: user-selected 1–12 `BoardCard` components (default 1), driven by `useChessgroundBoards` + `useAdminEngine`; per-board state is indexed independently. Hiding boards clears their watch and analysis state; expanding creates fresh boards. Every Admin visit starts with unassigned boards and requires manual watch selection.
- Watch selector: `BoardCard` passes the current board size into `WatchSelector`, which caps the native select to `min(100%, boardSize)` so it stays board-width on wide List layouts and shrinks with the board (`BoardCard.jsx:69`; `WatchSelector.jsx:1-9`).
- Offline student games are discovered from each watched `liveBoards/{uid}` snapshot. The compact
  saved-game index (`adminWatchIndex/savedGames/{uid}`) carries `email`/`label` per game, so offline
  labels prefer the index and only fall back to a platform-admin-only
  `listAuthorizationAccountsCallable` request when the index label is missing; labels show the email
  prefix and retain Finished/Left state. Non-platform admins do not request the full account directory.
  Training-color fallback from the live session is accepted only if its `gameId` matches the
  selected saved game (`BoardCard.jsx`); otherwise saved-game score data supplies the inference.
- Presence child events are coalesced: `listenAdminPresence` batches `onChildAdded/Changed/Removed`
  into a single ~50 ms fallback publish instead of rebuilding the online list per event. The lazily
  created history-normalization worker is terminated on Admin unmount (`useEngineTeardown`) and
  recreated on demand; saved-game notation drops late worker output whose FEN no longer matches the
  board (`useAdminWatch`).
- `GameAnalysisPanel` and `useAdminGameAnalysis` own an on-demand, session-only PGN/SAN analysis
  workflow. The dedicated service owns the Stockfish Lite worker, depth/time limits, and metric
  calculation; this workflow is independent of the Admin live-board engine toggle.
- Training Move Assessment: Admin displays Winning Accuracy, a prominent Decision Making Quality badge, and Best Move by default; a closed native disclosure contains engine details (`EnginePanel.jsx:493-647`; `TrainingScoreResult.jsx:99-158`).
- Engine panel: `EngineSettingsBar` + `useAdminEngine` (MultiPV arrows).
- Watch: `useAdminWatch` subscribes to student `liveBoards/{uid}`.
- Locks: `useAnswerLock` / `useUndoLock` / `useBoardControlsLock` write `answerLocks/{uid}` / `undoLocks/{uid}` / `boardControlsLocks/{uid}`.
- Teacher controls use callable-backed writes (`setTeacherControlCallable`) that project to the
  existing student lock booleans; listeners remain on those lock nodes. Teacher/student session
  membership and per-teacher view generations live server-side in
  `studentTeachingControl/{studentUid}`. Ending a session clears active locks, annotations and
  live-board/watch-index projections while retaining saved-game archives and audit receipts
  (`functions/src/teachingSessions.js`).

## Cross-module dependencies

- Reads student mirrors from `liveBoards/{uid}` (written by Play/Tactics — `firebase.js:716`).
- Shares the engine factory with Play/Tactics (`engine/UCI-PROTOCOL.md`).
- `CENTRAL_SETTINGS_KEY` = `iq4u_engine_settings` (`src/models/EngineSettings.js:30`).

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
- engine/UCI-PROTOCOL.md
