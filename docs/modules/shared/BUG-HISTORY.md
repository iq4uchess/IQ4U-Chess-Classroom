Module: Shared
Document: BUG-HISTORY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../engine/STOCKFISH.md
Owner: Docs System

# Shared — Bug History

## Entries

### S1 — Engine version double-hardcode footgun
- **Symptom:** Engine fails to load after a Stockfish upgrade.
- **Root cause:** version string hardcoded in `StockfishWorker.js:7` and `scripts/copy-engine.js`.
- **Fix status:** Not fixed; tracked in `../engine/STOCKFISH.md`.
- **Guard test:** none.

### S2 — `__engineLogs` shape coupling
- **Symptom:** Test harness loses engine telemetry.
- **Root cause:** telemetry shape `{ type, workerId, line, timestamp }` must stay stable.
- **Fix status:** Documented contract.
- **Guard test:** engine test contract.

## Related Documents

- README.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../engine/STOCKFISH.md
