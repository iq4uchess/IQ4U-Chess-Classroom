Module: AI
Document: AI Workflow
Version: 1.3
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5 workspace inventory
Lifecycle: Current
Priority: 1
Related Documents: AI-RULES.md, AI-CHECKLIST.md, AI-SEARCH.md, AI-DEBUGGING.md, AI-REVIEW.md, AI-SCORING.md, ../ops/WORKSPACE-MANAGEMENT.md, ../README.md, ../INDEX.md
Owner: Docs System

# AI Workflow (end-to-end task flow)

This is the canonical flow for Codex, Kilo, Claude, ChatGPT, Copilot, Gemini, Continue,
Antigravity, and other project assistants. It bakes in the blueprint's
"read docs first, then code" principle (blueprint §4).

```
User Request
  ↓
Read AI-RULES.md            (hard constraints; abort if task violates)
  ↓
Classify module            (play / admin / tactics / classroom / lessons / shared / firebase / engine)
  ↓
Read module README.md       (responsibilities, entry points)
  ↓
Read module ARCHITECTURE.md (subsystems, big picture)
  ↓
Read module FILE-MAP.md     (which file owns what — locate target fast)
  ↓
Read module WIRING.md       (imports/exports, Firebase paths, engine hooks)
  ↓
Read module DEBUG-GUIDE.md  (known pitfalls, high-risk areas, "never edit" list)
  ↓
Search (AI-SEARCH.md)       (grep for symbol before opening files)
  ↓
Read only the NEEDED files  (do not scan the whole module)
  ↓
Understand + Investigate    (read STATE/REF/EVENT docs if stateful bug)
  ↓
Implement                  (respect LOCKED markers, instrumentation, fail-open)
  ↓
Build                      (npm run build / vite)
  ↓
Runtime Verification       (Playwright per tests/OVERVIEW.md; bugs suite ONLY w/ consent)
  ↓
Documentation Review       (AI-REVIEW.md: validate changed and dependent docs)
  ↓
Update Affected Docs       (routine factual maintenance is authorized)
  ↓
Update memory and handover (record evidence, failures and actual next action)
  ↓
Git Commit                 (user-initiated only)
  ↓
Pre-push Privacy Check     (all outgoing commit history)
  ↓
Finish
```

## Improvements over a naive flow

- Explicit "Read AI-RULES first / abort if violated" gate.
- "Classify module" gate so the right docs are loaded.
- "Search before scan" — grep via `AI-SEARCH.md` before opening files.
- Before: read AI-RULES.md, the knowledge-base index and the relevant module documents.
- During: verify facts against source and maintain the shared task/checkpoint record.
- After: update affected documentation, regression records and handover in the same task.
- Routine factual updates are authorized. Record an evidence-based reason if no update is needed.

## Phase 6 permanent regression gate

Before changing shared schema, gameplay, authorization, RTDB Rules, retention,
cleanup, Admin projection, Training, score, history, Board Lock, or annotations,
read `PHASE6-REGRESSION-GUARDRAILS.md` and its change-impact matrix. Run affected
suites while iterating. Before handover or a proposed deployment, run:

```powershell
npm run test:regressions:phase6
```

Record actual PASS/FAIL/SKIPPED results and exit codes in the active permanent
checkpoint. Never treat a dirty-tree release block as a reason to discard user
changes. Never run the production Bugs suite as part of the isolated command.
Post-deployment checks remain read-only Phase 7 work and require deployment
authorization. Each production Firebase deployment requires fresh explicit owner approval
before any deployment command.

## Automatic documentation maintenance contract

All project assistants must apply the same three-stage maintenance flow:

1. **Before work:** verify the canonical Git root and read central memory context and status; read docs/AI/AI-RULES.md, docs/README.md, and the relevant module docs.
2. **During work:** claim planned files where shared memory is installed, verify factual claims against source, and checkpoint meaningful changes or failures.
3. **After work:** use AI-REVIEW.md; update affected docs, bug/regression records and handover; record actual verification evidence and the next action. Routine factual updates are part of the authorized task. Never include private logs, credentials, student information or production exports in repository or shared memory.

Repository provider instruction files route assistants to this contract. Their presence does not prove a provider loaded the file; provider-native loading remains unverified unless tested in that provider.

## One permanent project workspace

Before creating or moving a worktree, clone, project copy, archive, or log location, read `docs/ops/WORKSPACE-MANAGEMENT.md`. Use `F:\VS Code\IQ4U-Chess-Classroom` as the only permanent active root. Never create permanent duplicate project folders under `F:\VS Code`. Keep parallel worktrees under `F:\IQ4U-Temporary` with task, owner, purpose, base commit, creation time, expiry or review date, and cleanup eligibility metadata. Use the documented Git-aware cleanup procedure. Keep routine logs and reports out of the repository root. Existing recovery workspaces stay read-only until a task explicitly authorizes a specific operation there.

Before pushing, run `npm run check:prepush-privacy`. The `.githooks/pre-push` hook runs the same check against `origin/main`; it scans each outgoing commit for personal home paths, credential patterns, authentication state, private AI records and production data/export artifacts. The hook fails closed if its base ref cannot be inspected. Keep local hook configuration pointed at `.githooks` for automatic enforcement.

## Permanent deployment boundary

GitHub stores and reviews source. It must not publish the app through GitHub
Pages or automatically deploy Firebase. Preserve build, test, and validation
workflows, but do not grant them production credentials or deployment
permissions. Firebase is the only production platform. Before any production
Firebase command, obtain explicit owner approval that names the verified
source and deployment scope. Never infer it from a commit, push, merge, tag,
or CI result. See `docs/ops/DEPLOY.md`.

## Per-module context loading order (MANDATORY)

For EVERY module, load context in this fixed order before touching production code
(blueprint §4.1). STATE/REF/EVENT docs are conditional (on-demand); the first five are
always read.

```
README.md
  ↓ ARCHITECTURE.md
  ↓ FILE-MAP.md
  ↓ WIRING.md
  ↓ DEBUG-GUIDE.md
  ↓ DATA-FLOW.md
  ↓ STATE-OWNERSHIP.md   (if stateful bug)
  ↓ REF-OWNERSHIP.md     (if adding a Chessground/Firebase callback)
  ↓ EVENT-FLOW.md        (if event-handler bug)
  ↓ GLOSSARY.md
  ↓ Production Code (read only the files FILE-MAP/WIRING point to)
```

Cross-module work adds an upstream hop: before the module README, read `docs/README.md` →
`docs/ARCHITECTURE.md` → the shared doc that owns the shared path (e.g. `firebase/SCHEMA.md`).

## Related Documents

- AI-RULES.md
- AI-CHECKLIST.md
- AI-SEARCH.md
- AI-DEBUGGING.md
- AI-REVIEW.md
- AI-SCORING.md
- ../README.md
- ../INDEX.md

<!-- IQ4U-AI-MEMORY:START -->
## Shared memory and session ownership

When `F:\AI-WORKSPACE` is installed, read the central `context` and `status` summary, verify the registered Git root and dirty paths, and register a task session before editing. Claim each planned file with `claim-file`. Record actual milestones, test outcomes, blockers and handover next actions. Repository `docs/` remain authoritative for project rules. Imported records are historical until reconciled with the working tree.
<!-- IQ4U-AI-MEMORY:END -->
