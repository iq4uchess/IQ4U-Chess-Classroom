Module: Shared
Document: DATA-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, ../firebase/SCHEMA.md, ../engine/STOCKFISH.md
Owner: Docs System

# Shared — Data Flow

## Engine data flow (shared)

```
consumer (Play/Admin/Tactics)
  → createStockfishWorker() → new Worker(/engine/stockfish-17.1-asm.js)
  → postMessage("uci" / "setoption" / "position" / "go")
  ← onmessage: "uciok" / "readyok" / "info ..." / "bestmove"
```

Engine command sequences per consumer are documented in `../engine/UCI-PROTOCOL.md`.

## Firebase data flow (shared)

```
page/hook → src/services/firebase.js export → RTDB path
  ← onValue callback → page/hook state
```

Paths: `../firebase/SCHEMA.md`.

## Settings flow

- `saveEngineSettings` → `localStorage[CENTRAL_SETTINGS_KEY]` (`EngineSettings.js:106`).
- `loadEngineSettings` reads it back (`:85`); `DEFAULT_ENGINE_SETTINGS` is the fallback.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- ../firebase/SCHEMA.md
- ../engine/STOCKFISH.md
