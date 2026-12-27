Module: Tests
Document: OVERVIEW
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 4
Related Documents: PLAYWRIGHT.md, LOCAL-TOOLS.md, ../README.md, ../INDEX.md, ../AI/AI-DEBUGGING.md, ../engine/STOCKFISH.md
Owner: Docs System

# Tests — Overview

For the permanent regression suite and change-impact mapping, run
`npm run test:regressions:phase6` and consult `REGRESSION-REGISTRY.md`. The isolated
command uses Auth, RTDB, and Functions emulators and excludes the production `tests/bugs/`
suite.

## Current inventory and regression ownership

The earlier Phase 3 count and per-file inventory below this heading were snapshots from an
older test tree and no longer describe the canonical workspace. The current tree contains 46
JavaScript/TypeScript test and spec files under `tests/`, including unit, emulator, browser,
contract and historical bug suites. Use `tests/REGRESSION-REGISTRY.md` for current suite
ownership and `tests/PLAYWRIGHT.md` for browser/emulator selection. This documentation pass did
not run test suites.

The saved offline-game crash fix is present in `BoardCard.jsx` and has a source-contract guard.
A focused behavior-level regression for a selected saved game whose ID differs from the live
training session was not found in the reviewed test paths; see
`../PHASE5B-SOURCE-RECONCILIATION.md`. This is a proposed test-only follow-up, not an active task.

## Related Documents

- PLAYWRIGHT.md
- LOCAL-TOOLS.md
- ../README.md
- ../INDEX.md
- ../AI/AI-DEBUGGING.md
- ../engine/STOCKFISH.md
