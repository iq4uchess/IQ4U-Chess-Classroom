Module: Shared
Document: DEBUG-GUIDE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, EVENT-FLOW.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../engine/STOCKFISH.md, ../firebase/RULES.md
Owner: Docs System

# Shared — Debug Guide

## High-Risk Areas

1. **Engine version double-hardcode.** `StockfishWorker.js:7` hardcodes
   `stockfish-17.1-asm-341ff22.js`; the copy script (`scripts/copy-engine.js`) hardcodes
   the same string. A version bump must update **both** or the engine 404s. See
   `../engine/STOCKFISH.md`.
2. **StockfishWorker.js is LOCKED.** Never edit the worker factory (per `../CODE-OWNERSHIP.md`).
3. **Firebase rules are open.** Client-side move gating is NOT a security boundary — see
   `../firebase/RULES.md` and `../AI/AI-RULES.md`.
4. **`window.__engineLogs` test contract.** Play/Admin write `window.__engineLogs`
   (shape `{ type, workerId, line, timestamp }`). Do not change the shape without updating
   the test harness.

## Never-Edit List

- `src/shared/stockfish/StockfishWorker.js` — LOCKED.
- `src/services/firebase.js` LESSON PROGRESS path — LOCKED per `../CODE-OWNERSHIP.md`.

## Related Documents

- README.md
- EVENT-FLOW.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- ../engine/STOCKFISH.md
- ../firebase/RULES.md
