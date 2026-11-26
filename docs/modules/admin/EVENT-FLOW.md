Module: Admin
Document: Event Flow
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, REF-OWNERSHIP.md, DATA-FLOW.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Admin Event Flow

## Chessground events

- Wired inside `useChessgroundBoards` (per board). Admin boards are mostly view/mirror;
  teacher interactions (flip, position push) go through `useBoardActions`.

## Firebase listeners

- `usePresenceSubscriptions` — presence/profiles.
- `useAdminWatch` — student `liveBoards/{uid}` (`listenLiveBoard`, `firebase.js:747`).
- `useNotationSync` — notation sync.
- `useAdminDebugLogs` — `[AL]` runtime logging.

## Engine events

- `useAdminEngine.runMultipv` attaches a `worker.addEventListener("message", onMessage)`
  (`useAdminEngine.js:343`) for `info … multipv` and `bestmove` lines, and emits `[DIAG]`
  console tags (`:229`, `:271`, `:285`, `:374`, `:458`).

## Click handlers

- `EngineSettingsBar`, `HeaderBar`, `BoardCard` components; `useBoardActions`,
  `useMatchLink`, `useUndoLock`, `useAnswerLock`.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- REF-OWNERSHIP.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
