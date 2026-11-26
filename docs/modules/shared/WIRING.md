Module: Shared
Document: WIRING
Version: 1.1
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DEBUG-GUIDE.md, ../engine/STOCKFISH.md, ../firebase/FUNCTIONS.md
Owner: Docs System

# Shared — Wiring

## Engine wiring

- `getEngineUrl()` (`StockfishWorker.js:13`) → `<BASE_URL>/engine/stockfish-17.1-asm-341ff22.js`.
- `createStockfishWorker()` (`:21`) → `new Worker(getEngineUrl())` (or global `Stockfish()`).
- `getUCIOptionCommands` (`EngineSettings.js:135`) builds the `setoption` commands used by
  all engine consumers.

## Firebase wiring

- All RTDB access goes through `src/services/firebase.js` exports (46). See
  `../firebase/FUNCTIONS.md` for the full index and `../firebase/SCHEMA.md` for paths.

## Hook wiring

- Admin imports hooks from `src/hooks/*` (see `../admin/WIRING.md`).
- `useAuth` is provided by `src/auth/AuthProvider.jsx` and consumed by every page.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DEBUG-GUIDE.md
- ../engine/STOCKFISH.md
- ../firebase/FUNCTIONS.md
