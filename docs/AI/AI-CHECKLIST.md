Module: AI
Document: AI Checklist
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 4
Related Documents: AI-RULES.md, AI-WORKFLOW.md, AI-SEARCH.md, AI-DEBUGGING.md, AI-REVIEW.md, ../README.md
Owner: Docs System

# AI Checklist (per-task gates)

Use this as a gate before, during, and after every task. Derived from `AI-WORKFLOW.md`
(blueprint §4) and the module loading order (blueprint §4.1).

## BEFORE (must all pass)

- [ ] Read `AI-RULES.md`; confirm the task does not violate a Hard DON'T.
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
- [ ] Recommended doc updates as a separate, user-approved step — did NOT auto-edit docs.
- [ ] Git commit is user-initiated only.

## Documentation-task variant

For a docs-only task: BEFORE = read `AI-RULES.md` + the target doc + its `Related Documents`;
DURING = write/verify against current source (`file:line`); AFTER = `AI-REVIEW.md` self-check
and commit only docs.

## Related Documents

- AI-RULES.md
- AI-WORKFLOW.md
- AI-SEARCH.md
- AI-DEBUGGING.md
- AI-REVIEW.md
- ../README.md
