Module: AI
Document: AI Workflow
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 1
Related Documents: AI-RULES.md, AI-CHECKLIST.md, AI-SEARCH.md, AI-DEBUGGING.md, AI-REVIEW.md, AI-SCORING.md, ../README.md, ../INDEX.md
Owner: Docs System

# AI Workflow (end-to-end task flow)

This is the canonical flow for Codex, Kilo, Copilot, Gemini, Antigravity, and other
project assistants. It bakes in the blueprint's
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
Documentation Review       (AI-REVIEW.md: score + recommend doc updates)
  ↓
Update Requested Docs      (otherwise list evidence-based recommendations)
  ↓
Git Commit                 (user-initiated only)
  ↓
Finish
```

## Improvements over a naive flow

- Explicit "Read AI-RULES first / abort if violated" gate.
- "Classify module" gate so the right docs are loaded.
- "Search before scan" — grep via `AI-SEARCH.md` before opening files.
- "Update only requested docs" — otherwise list evidence-based recommendations.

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
authorization.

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
