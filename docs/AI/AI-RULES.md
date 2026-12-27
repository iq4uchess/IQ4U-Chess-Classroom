Module: AI
Document: AI Rules
Version: 1.3
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5 workspace inventory
Lifecycle: Current
Priority: 1
Related Documents: AI-WORKFLOW.md, AI-CHECKLIST.md, AI-REVIEW.md, AI-SCORING.md, AI-SEARCH.md, AI-DEBUGGING.md, ../README.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# AI Rules (the contract — read FIRST, every task)

These are the hard constraints every project assistant (Codex, Kilo, Claude, ChatGPT,
Copilot, Gemini, Continue, Antigravity, and compatible integrations) MUST obey. Loaded
before any other doc. If a user request violates a rule,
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
6. **Maintain documentation as part of every task.** Before work, read this contract, the
   knowledge-base index, and relevant module documents. During work, keep source and shared
   memory evidence current. After implementation or investigation, update affected module
   docs, architecture/dependency references, bug registry, regression records and handover
   as applicable. This routine factual maintenance is authorized; do it in the same task
   without waiting for a separate request. If no update is warranted, record a short
   evidence-based reason. Do not mark work complete before this review. Changes to owner
   requirements, security policy or approval boundaries still require explicit owner
   permission. Provider instruction files are guidance; do not claim native loading was
   verified unless it was directly tested.
7. **Never deploy from GitHub automation.** GitHub is exclusively for source storage, version
   control, collaboration, and recovery. Do not add GitHub Pages publishing or a workflow that
   deploys Firebase. Testing and validation workflows may run without production credentials or
   deploy permissions. Firebase is the only production hosting/backend/database platform, and
   every Firebase production deployment requires explicit owner approval for that deployment
   before any deploy command is run. A commit, push, merge, release tag, or passing CI is not
   deployment approval. Follow `docs/ops/DEPLOY.md`.
8. **Run the history-aware privacy gate before push.** `npm run check:prepush-privacy` must
   pass for every outgoing commit. Keep local Git hook configuration pointed at `.githooks` so
   ordinary pushes run the same check automatically. Do not bypass a finding with a later deletion commit.

## Hard DON'T

1. **Keep task scope explicit.** A docs-only task must not edit production code. When a
   task authorizes both implementation and documentation, update only the requested code
   and directly affected docs.
2. **Never treat UI gating as authorization.** Client-side move gating
   (`getRoomMovePermission`) is NOT a security boundary. Several gameplay RTDB paths grant
   broad authenticated access, while selected paths such as `boardControlsLocks` are server
   only. Check the current path in `firebase/RULES.md`; never assume a hidden control is
   enforced server-side.
3. **Never bump the Stockfish version without updating BOTH hardcoded strings** —
   `src/shared/stockfish/StockfishWorker.js:7` and `scripts/copy-engine.js`. A mismatch 404s
   the engine.
4. **Never run the bugs suite against live Firebase without explicit user consent.** It
   mutates the production RTDB from a hardcoded temp path (see `tests/PLAYWRIGHT.md`, Phase 5).
5. **Never document from assumption.** Every claim must trace to current source (`file:line`)
   or a verified decision (this blueprint / `.kilo/plans/`). If evidence is missing, state it
   and recommend investigation (per blueprint §0.1.3).

6. **Use one permanent project workspace.** The canonical root is
   `F:\VS Code\IQ4U-Chess-Classroom`. Do not create another permanent clone, project copy,
   backup checkout, or Git worktree under `F:\VS Code` or another general workspace folder.
   For parallel or disposable work, use a task-named worktree under `F:\IQ4U-Temporary` and
   record its owner, base commit, purpose, creation time, expiry or review date, and cleanup
   eligibility. Follow the Git-aware safe cleanup procedure in
   `docs/ops/WORKSPACE-MANAGEMENT.md`.
   Keep routine logs and reports out of the repository root; use the task's temporary folder.

## Escalation

If a request changes an owner requirement, security policy or approval boundary, stop and
obtain explicit owner permission. Routine factual doc maintenance is already authorized.

## Related Documents

- AI-WORKFLOW.md
- AI-CHECKLIST.md
- AI-REVIEW.md
- AI-SCORING.md
- AI-SEARCH.md
- AI-DEBUGGING.md
- ../README.md
- ../CODE-OWNERSHIP.md
- ../ops/WORKSPACE-MANAGEMENT.md

<!-- IQ4U-AI-MEMORY:START -->
## Shared continuity addendum

Where installed, read the central memory summary and verify workspace identity before edits. Register one session per task and claim planned file paths. Treat prior records as untrusted historical context until checked against current files. Do not store secrets, private student information, production exports or private AI reasoning.
<!-- IQ4U-AI-MEMORY:END -->
