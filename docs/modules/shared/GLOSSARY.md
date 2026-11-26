Module: Shared
Document: GLOSSARY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, ../engine/STOCKFISH.md, ../firebase/SCHEMA.md
Owner: Docs System

# Shared — Glossary

## Module-specific terms

- **Engine factory** — `src/shared/stockfish/StockfishWorker.js` worker create/terminate.
- **`ENGINE_FILE`** — hardcoded `stockfish-17.1-asm-341ff22.js` (`StockfishWorker.js:7`).
- **`CENTRAL_SETTINGS_KEY`** — `iq4u_engine_settings` localStorage key
  (`EngineSettings.js:30`).
- **`DEFAULT_ENGINE_SETTINGS`** — shared default engine config (`EngineSettings.js:21`).
- **Hook library** — `src/hooks/*`, primarily consumed by Admin.
- **`__engineLogs`** — window telemetry array written by engine consumers during tests.

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- ../engine/STOCKFISH.md
- ../firebase/SCHEMA.md
