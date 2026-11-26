Module: Shared
Document: EVENT-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../engine/STOCKFISH.md, ../firebase/FUNCTIONS.md
Owner: Docs System

# Shared — Event Flow

## Engine worker messages

- `onmessage` handler pattern in `TacticsEngine.js` and Admin's `useAdminEngine`.
- Messages: `uciok` → `readyok` → `info ...` → `bestmove`. See `../engine/UCI-PROTOCOL.md`.

## Firebase subscriptions

- `listenLiveBoard`, `listenAnswerLock`, `listenUndoLock`, `listenRoomBoard`,
  `listenMoveHistory`, etc. in `src/services/firebase.js` (see `../firebase/FUNCTIONS.md`).

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../engine/STOCKFISH.md
- ../firebase/FUNCTIONS.md
