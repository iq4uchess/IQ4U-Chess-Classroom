Module: AI
Document: AI Debugging
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 3
Related Documents: AI-SEARCH.md, AI-WORKFLOW.md, ../README.md, ../CODE-OWNERSHIP.md, ../INDEX.md, firebase/SCHEMA.md, tests/PLAYWRIGHT.md
Owner: Docs System

# AI Debugging (docs-first debugging workflow)

Answer these in order, using documentation before code (blueprint §7).

## 1. Where do I start?

→ module `DEBUG-GUIDE.md`, then `FILE-MAP.md` to find the owner file.

## 2. Which file owns this feature?

→ `FILE-MAP.md` "owns X" column. Fallback: `CODE-OWNERSHIP.md`.

## 3. Which files are related?

→ `WIRING.md` (imports/exports) + `CHANGE-IMPACT.md` (blast radius).

## 4. What must NEVER be edited?

→ `CODE-OWNERSHIP.md` "NEVER EDIT" list + the module `DEBUG-GUIDE.md` "Never-Edit List".
Respect LOCKED markers (`main.jsx:6`, `StockfishWorker.js:1-5`, `lessons/index.js:1`,
`level.jsx:10`).

## 5. What is high risk?

→ module `DEBUG-GUIDE.md` "High-Risk Files". Examples:
- Play `src/pages/play.jsx` — engine/clock/room sections; 4-sources-of-truth reconciliation.
- Admin `src/pages/admin.jsx` — `[DIAG]` blocks that 4 Playwright specs depend on.
- Classroom `src/pages/classroom.jsx` — early returns before hooks (Rules-of-Hooks crash).

## 6. What tests should I run?

→ `tests/OVERVIEW.md` to pick a spec. `tests/PLAYWRIGHT.md` for config + the live-Firebase
warning. Bugs suite only with explicit user consent.

## Debugging principles (from the codebase)

- **Stale closures:** Chessground/Firebase callbacks capture mount-time state. New state read
  inside a callback MUST be mirrored into a `*Ref` (see module `REF-OWNERSHIP.md`).
- **Four sources of truth:** a position lives in chess.js, Chessground, `rooms/{id}/board`,
  and `liveBoards/{uid}`. Trace all four when a board desyncs (see `ARCHITECTURE.md`).
- **StrictMode double-init:** effects run twice in dev; expect doubled subscriptions/workers.
- **Fail open:** locks must never trap a student (`src/services/firebase.js:781`, `:828`).

## Related Documents

- AI-SEARCH.md
- AI-WORKFLOW.md
- ../README.md
- ../CODE-OWNERSHIP.md
- ../INDEX.md
- firebase/SCHEMA.md
- tests/PLAYWRIGHT.md
