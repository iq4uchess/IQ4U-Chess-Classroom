Module: Admin
Document: Glossary
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, ../INDEX.md
Owner: Docs System

# Admin Glossary

Module-specific terms (global terms in `../GLOSSARY.md`).

- **`[AL]` Answer Lock** — admin-flagged lock disabling student move input in Tactics;
  runtime instrumentation in `src/utils/alLogger.js` (`AL_BUILD_ID`).
- **`[DIAG]`** — diagnostic console tags in `admin.jsx` / `useAdminEngine.js`; required by 4
  Playwright specs; `remove-depth-debug.mjs` deletes them.
- **`CENTRAL_SETTINGS_KEY`** — `iq4u_engine_settings` localStorage key for shared engine
  settings (`src/models/EngineSettings.js:30`).
- **MultiPV arrows** — the 1–5 candidate move arrows drawn per board by `useAdminEngineArrows`.
- **Board count** — 1–12 visible Admin boards (default 1); per-board state capacity is `ADMIN_MAX_BOARDS`. Reducing the count clears the hidden boards.

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- ../INDEX.md
