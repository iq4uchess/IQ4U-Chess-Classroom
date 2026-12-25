Module: AI
Document: AI Rules
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 1
Related Documents: AI-WORKFLOW.md, AI-CHECKLIST.md, AI-REVIEW.md, AI-SCORING.md, AI-SEARCH.md, AI-DEBUGGING.md, ../README.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# AI Rules (the contract — read FIRST, every task)

These are the hard constraints every AI assistant (Kilo, Claude, ChatGPT, Gemini,
Continue) MUST obey. Loaded before any other doc. If a user request violates a rule,
abort or refuse that part of the task.

## Hard DO

1. **Read the module README + ARCHITECTURE before editing.** Follow `AI-WORKFLOW.md`.
   Do not edit a module you have not read top-to-bottom via its docs.
2. **Preserve test/instrumentation surface.** Keep `data-testid`, `title`, and `[DIAG]`
   attributes/labels intact. They are consumed by Playwright specs (see
   `docs/tests/PLAYWRIGHT.md`, Phase 5). The admin `[DIAG]` blocks are required by 4 specs;
   `remove-depth-debug.mjs` is the only sanctioned remover.
3. **Treat LOCKED markers as immutable.** These files/regions MUST NOT be changed without a
   deliberate, documented reason:
   - `src/main.jsx:6` — `CHESSGROUND (LOCKED – DO NOT CHANGE)` (the 3 chessground CSS imports).
   - `src/shared/stockfish/StockfishWorker.js:1-5` — shared by Play/Admin/Tactics; no engine
     commands/chess logic/UI may be added here.
   - `src/lessons/index.js:1` — `AUTO-GENERATED — DO NOT EDIT MANUALLY`.
   - `src/pages/level.jsx:10` — `LEVEL FILTER RULES (LOCKED)`.
4. **Never hardcode new credentials.** Use `.env` / existing Firebase config
   (`src/services/firebase.js:27-36`). Treat the hard-coded apiKey as compiled config, not a
   secret to invent around.
5. **Fail open for locks.** Answer Lock and Undo Lock MUST never trap a student. The code
   enforces this (evidence: `src/services/firebase.js:781`, `:828`); match it in any logic you
   add.
6. **Recommend doc updates; do not auto-edit docs.** Documentation changes are a separate,
   user-approved step (see `AI-REVIEW.md` and blueprint §9).
7. **Never deploy from GitHub automation.** GitHub is exclusively for source storage, version
   control, collaboration, and recovery. Do not add GitHub Pages publishing or a workflow that
   deploys Firebase. Testing and validation workflows may run without production credentials or
   deploy permissions. Firebase is the only production hosting/backend/database platform, and
   every Firebase production deployment requires explicit owner approval for that deployment
   before any deploy command is run. A commit, push, merge, release tag, or passing CI is not
   deployment approval. Follow `docs/ops/DEPLOY.md`.

## Hard DON'T

1. **Never edit production code during a documentation task.** This includes the current
   phase. Docs only.
2. **Never treat UI gating as authorization.** Client-side move gating
   (`getRoomMovePermission`) is NOT a security boundary; Firebase rules are effectively open
   (see `firebase/RULES.md`, Phase 3). Never assume a hidden control is enforced server-side.
3. **Never bump the Stockfish version without updating BOTH hardcoded strings** —
   `src/shared/stockfish/StockfishWorker.js:7` and `scripts/copy-engine.js`. A mismatch 404s
   the engine.
4. **Never run the bugs suite against live Firebase without explicit user consent.** It
   mutates the production RTDB from a hardcoded temp path (see `tests/PLAYWRIGHT.md`, Phase 5).
5. **Never auto-edit documentation.** Recommend only (see `AI-REVIEW.md`).
6. **Never document from assumption.** Every claim must trace to current source (`file:line`)
   or a verified decision (this blueprint / `.kilo/plans/`). If evidence is missing, state it
   and recommend investigation (per blueprint §0.1.3).

## Escalation

If a request conflicts with these rules, stop and ask the user rather than silently
complying or silently skipping.

## Related Documents

- AI-WORKFLOW.md
- AI-CHECKLIST.md
- AI-REVIEW.md
- AI-SCORING.md
- AI-SEARCH.md
- AI-DEBUGGING.md
- ../README.md
- ../CODE-OWNERSHIP.md
