Module: Admin
Document: Debug Guide
Version: 1.1
Last Updated: 2026-12-03
Last Verified: 2026-12-03
Verified Against: working-tree source
Lifecycle: Current
Priority: 3
Related Documents: README.md, FILE-MAP.md, WIRING.md, EVENT-FLOW.md, BUG-HISTORY.md, ../CODE-OWNERSHIP.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Admin Debug Guide

## High-frequency debug logging (dev-only)

- `[ROOM DEBUG]` (`useAdminDebugLogs.js`, `usePresenceSubscriptions.js`) and `[admin.debug]`
  (`useAdminDebugLogs.js`) console output is gated behind `import.meta.env.DEV` and is stripped from
  production builds. These are diagnostics only and are NOT part of the test contract.
- `[AL]` / `[DIAG]` instrumentation is emitted elsewhere and is never gated here (see above).

## High-risk areas

- **`[DIAG]` instrumentation blocks** in `src/pages/admin.jsx` (and `useAdminEngine.js`):
  4 Playwright specs (`tests/depth-divergence.spec.js`, `stale-depth.spec.js`,
  `slider-bug-diagnostic.spec.js`, `diagnostic-depth.spec.js`) depend on the
  `window.__DEPTH_DEBUG__` / `window.__DEPTH_DIAG__` / `[DIAG]` tags. `remove-depth-debug.mjs`
  deletes them — deleting without coordination silently breaks those specs.
- **Answer Lock `[AL]` runtime** (`src/utils/alLogger.js`, `AL_BUILD_ID`): instrumentation
  logging; treat as load-bearing for the bugs suite.
- **Engine `isready` gap** (`useAdminEngine.js:147-151`): posts `uci`/setoption/`ucinewgame`
  but never waits for `readyok` — first `go` may queue before init completes (QA_REPORT §1.2).

## Never-edit list

- `data-testid` / `title` attributes used by `tests/admin.spec.js` (depth slider title
  "Maximum search depth used for analysis.").
- `[DIAG]` / `[AL]` instrumentation without updating the dependent specs.

## Stale-closure hazards

- Hooks run callbacks outside render (engine `onMessage`, Firebase). Mirror state into refs
  (`REF-OWNERSHIP.md`). `useEngineTeardown` preserves effect ordering intentionally
  (comment in `useEngineTeardown.js:7-13`).

## Test contract

- `tests/admin.spec.js` (14 tests) locates controls by title/attribute and asserts worker
  lifecycle (exactly N `terminate` on toggle). Don't change engine command order without
  updating `engine/UCI-PROTOCOL.md`.

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- EVENT-FLOW.md
- BUG-HISTORY.md
- ../CODE-OWNERSHIP.md
- engine/UCI-PROTOCOL.md
