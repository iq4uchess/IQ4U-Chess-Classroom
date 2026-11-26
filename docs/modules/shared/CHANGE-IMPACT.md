Module: Shared
Document: CHANGE-IMPACT
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, WIRING.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../engine/STOCKFISH.md, ../firebase/SCHEMA.md
Owner: Docs System

# Shared — Change Impact

## Blast-radius matrix

| If you change… | Also check… |
|---|---|
| `StockfishWorker.js` `ENGINE_FILE` (`:7`) | `copy-engine.js` double-hardcode; `../engine/STOCKFISH.md` |
| `EngineSettings.js` defaults/`options` | all engine consumers (Play/Admin/Tactics) |
| `firebase.js` export signature | every caller (see `../firebase/FUNCTIONS.md`) |
| `src/hooks/*` | Admin module docs |
| `AuthProvider.jsx` context | every page using `useAuth` |

## Related Documents

- README.md
- WIRING.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../engine/STOCKFISH.md
- ../firebase/SCHEMA.md
