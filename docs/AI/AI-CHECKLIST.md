Module: AI
Document: AI Checklist
Version: 1.3
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5 workspace inventory
Lifecycle: Current
Priority: 4
Related Documents: AI-RULES.md, AI-WORKFLOW.md, AI-SEARCH.md, AI-DEBUGGING.md, AI-REVIEW.md, ../README.md
Owner: Docs System

# AI Checklist (per-task gates)

Use this as a gate before, during, and after every task. Derived from `AI-WORKFLOW.md`
(blueprint §4) and the module loading order (blueprint §4.1).

## BEFORE (must all pass)

- [ ] Read `AI-RULES.md`; confirm the task does not violate a Hard DON'T.
- [ ] Read `docs/README.md` and the relevant module documentation.
- [ ] Read `docs/ops/WORKSPACE-MANAGEMENT.md` before creating a worktree, project copy, archive, or log location.
- [ ] Read shared-memory `context` and `status`, verify the canonical root and register/claim ownership.
- [ ] Classified the module (play / admin / tactics / classroom / lessons / shared / firebase / engine).
- [ ] Read module `README.md` + `ARCHITECTURE.md`.
- [ ] Read module `FILE-MAP.md` + `WIRING.md`.
- [ ] Read module `DEBUG-GUIDE.md` (high-risk / never-edit list).
- [ ] For stateful bugs: also read `STATE-OWNERSHIP.md` + `REF-OWNERSHIP.md`.
- [ ] For event bugs: also read `EVENT-FLOW.md`.
- [ ] Checked `CODE-OWNERSHIP.md` for any LOCKED markers on the target file.

## DURING

- [ ] Searched before scanning (`AI-SEARCH.md` grep patterns) to locate symbols.
- [ ] Read ONLY the files needed (do not open the whole module).
- [ ] Respected LOCKED markers, `[DIAG]`/`data-testid`/`title` instrumentation, and fail-open locks.
- [ ] Did NOT edit production code during a documentation task.
- [ ] Did NOT treat UI gating as authorization.

## AFTER

- [ ] Built (`npm run build`).
- [ ] Ran the relevant Playwright spec (`tests/OVERVIEW.md`); bugs suite only with consent.
- [ ] Ran `AI-REVIEW.md` documentation review (score + recommend updates).
- [ ] Updated affected documentation, architecture/dependency references, bug registry,
      and regression coverage; or recorded a short evidence-based reason no update was needed.
- [ ] Updated centralized memory and handover with actual results and the next action.
- [ ] Git commit is user-initiated only.

- [ ] Excluded credentials, private logs, student information and production exports from Git and memory.
- [ ] Ran `npm run check:prepush-privacy`; all outgoing commit history passes the privacy scan.
- [ ] Used the canonical root; kept task logs and reports outside the repository root.

## Documentation-task variant

For a docs-only task: BEFORE = read central memory, `AI-RULES.md`, target doc and its related
docs; DURING = verify claims against current source (`file:line`); AFTER = `AI-REVIEW.md`
self-check and record the update in memory. Do not edit production code in a docs-only task.

Routine factual documentation maintenance is part of the active task and does not need a
second user request. Provider prompt files point here; native provider loading is not
considered verified until it has been observed in that provider.

## Related Documents

- AI-RULES.md
- AI-WORKFLOW.md
- AI-SEARCH.md
- AI-DEBUGGING.md
- AI-REVIEW.md
- ../README.md

<!-- IQ4U-AI-MEMORY:START -->
## Continuity

- If central memory is installed, read `context` and `status`, verify the canonical Git root and dirty state, and register the task session before editing.
- Claim planned files before changing them. Write factual checkpoints and hand over actual pending work.
- Do not store private reasoning, credentials, student information or production exports in memory.
<!-- IQ4U-AI-MEMORY:END -->
