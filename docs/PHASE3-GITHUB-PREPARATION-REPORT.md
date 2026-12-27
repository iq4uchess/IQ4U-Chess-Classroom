Module: Root
Document: Phase 3 Documentation Consolidation and GitHub Preparation
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 1
Related Documents: README.md, INDEX.md, AI/AI-RULES.md, AI/AI-WORKFLOW.md, AI/AI-CHECKLIST.md, AI/AI-REVIEW.md, AI/AI-MEMORY-MIGRATION-REPORT.md, ops/WORKSPACE-MANAGEMENT.md, tests/REGRESSION-REGISTRY.md
Owner: Shared AI Workflow

# Phase 3 — Documentation Consolidation and GitHub Preparation

This report records documentation reconciliation, provider maintenance guidance, Git readiness,
artifact exclusions, and old-workspace archival eligibility. No old workspace was changed or
moved. No GitHub push or Firebase deployment was performed.

## Documentation reconciliation

Recovery differences were checked against current application source, `database.rules.json`,
Functions exports, and the regression registry. Valid current facts were integrated into the
canonical docs. Stale or conflicting text remains excluded.

| Recovery document / difference | Phase 3 decision |
|---|---|
| `docs/ARCHITECTURE.md` | Added source-linked Phase 6 ownership pointers for Admin review, Tactics reviews, Play training, and Board Controls Lock. |
| `docs/GETTING-STARTED.md` | Kept the canonical Firebase-only deployment guidance. Rejected the recovery-only `npm run deploy:gh` / GitHub Pages instruction. |
| `docs/engine/STOCKFISH.md` | Kept current Stockfish Lite documentation. Rejected stale Stockfish 17.1 and GitHub Pages claims. |
| `docs/engine/UCI-PROTOCOL.md` | Kept the canonical copy. The recovery variant contained a BOM and corrupted UTF-8 punctuation; no unique verified behavior needed it. |
| `docs/firebase/FUNCTIONS.md` | Documented the currently exported watch, presence, local-game final-score, and Tactics-review Functions; clarified the server-owned Board Controls Lock. |
| `docs/firebase/RULES.md` | Updated Board Controls Lock and Tactics-review permissions from `database.rules.json`; retained the warning that several gameplay paths still allow broad authenticated access. |
| `docs/firebase/SCHEMA.md` | Added saved-game expiry, compact Tactics review paths, and server-only Board Controls Lock ownership. Read access now follows the actual rules. |
| `docs/modules/admin/DATA-FLOW.md` | Added saved-game expiry and compact review reconstruction, Offline Tactics Reviews, and turn-key-scoped Training mirror behavior. |
| `docs/modules/admin/WIRING.md` | Recovery copy matched the target; no additional change was needed. |
| `docs/modules/play/ARCHITECTURE.md` | Recovery copy matched the target; no additional change was needed. |
| `docs/modules/play/WIRING.md` | Added source-backed callable and Board Controls Lock notes; removed unsupported recovery wording about exactly when game finalization runs. |
| `docs/modules/tactics/ARCHITECTURE.md`, `WIRING.md` | Added the callable-backed expiring review, Admin selector, Board Controls Lock, and unmount cleanup relationships. |
| `docs/tests/OVERVIEW.md` | Added the isolated Phase 6 command and its production Bugs-suite exclusion. |

`docs/AI/RETENTION-DEFECT-INVESTIGATION.md` exists only in the old recovery workspace. A
metadata-only privacy screen found eight phone-shaped spans, so its contents were not copied or
included in Git. Review and redact it before any future migration. Other historical deployment
and handover text is retained only where already copied as a dated record and is labeled as
historical; current policy remains Firebase-only with fresh approval for each production deploy.

## Automatic documentation maintenance guidance

The same before/during/after policy is now present in the central AI workflow and provider
instruction locations for Codex/AGENTS, Claude, GitHub Copilot, Gemini, Continue, Kilo, and
agents-compatible integrations:

- Before work: verify root and memory state, read `AI-RULES.md`, `docs/README.md`, and relevant
  module docs.
- During work: verify source claims and maintain task/checkpoint evidence.
- After work: apply `AI-REVIEW.md`, update affected docs/regression records/handover, and record
  actual results and the next action. Routine factual maintenance is part of the task.

Instruction files are present in the permanent workspace. Native provider loading was not tested,
so this report does not claim that each provider automatically loaded its file.

## Verified local corrections and AI memory tooling

- `src/components/admin/BoardCard.jsx` declares and uses `savedGameMatchesLiveSession`; the
  focused regression contract covers the reported blank Admin page error.
- `tests/phase6-regression-contract.test.js` contains the saved-game regression contract.
- `scripts/ai-memory/` contains the verified CLI, monitor/watchdog installer and recovery scripts,
  and 18-check verifier. Provider-specific instructions and the Kilo config reference are present.
- The Phase 6 runner and Playwright emulator config use task-owned temporary output paths. The
  existing full Phase 6 pass and build are reused; Phase 3 did not rerun tests.

The `IQ4U-GitHub-Integration-20261225` worktree's safe changed/untracked paths were compared by
path and hash; all 22 candidate paths were present in the permanent workspace. Some differ because
the target contains the Phase 2 consolidation and watchdog version. No recovery-root edit was made.

## GitHub synchronization readiness

- Canonical root: `F:\VS Code\IQ4U-Chess-Classroom`.
- Branch: `main`; origin fetch and push URL:
  `https://github.com/iq4uchess/IQ4U-Chess-Classroom.git`.
- Canonical `.git` and `.git-common-dir` are both local to this workspace.
- Local HEAD and read-only `origin/main` both resolve to
  `e67697205e0b14f23a0258ec781750fc6085d980`; the independent target history is connected and
  `git fsck --no-reflogs --connectivity-only` passed in Phase 2.
- Reviewed application, documentation, and AI-memory changes are prepared as separate local
  commits. No push was run. After commit creation, `main` will be ahead only by these reviewed
  commits; GitHub remains unchanged.

The old `IQ4U-Chess-Lessons` repository is a separate lineage: compared with the canonical commit,
its history has 182 commits unique to the old side and 34 unique to the canonical side. It also has
hundreds of changed and untracked files. No whole-branch merge or cherry-pick was attempted. This
history stays preserved for a future path-by-path review and is not part of the prepared push.

## Git ignore and artifact screening

`.gitignore` covers dependencies/builds, emulator and Phase 6 output, test reports, traces and
temporary files, environment/credential files, local checkpoints/sessions, private `.log` and
`.jsonl` logs, and student/user/production-export directories. Phase 2 generated outputs in the
permanent root were already ignored. The staged-file review found no excluded paths tracked.

ZIP backups, Maia research, and PositionLab were not opened, changed, or included. Sindrasu AI was
excluded from the task.

## Old-workspace archival and cleanup eligibility

Archival and cleanup remain unperformed. The following are candidates only; retain both workspace
trees and user changes until a later authorized archive review. Values are recursive byte totals of
rebuildable/generated directories only, not the old workspaces' source or Git history.

This was a Phase 3 snapshot. Its byte and Git-history values are superseded by the read-only
Phase 5 inventory in [`PHASE5-WORKSPACE-CLEANUP-PLAN.md`](PHASE5-WORKSPACE-CLEANUP-PLAN.md).

| Workspace | Dependencies (`node_modules` + Functions) | Build `dist` | Phase 6 temp output | Other measured output | Candidate total |
|---|---:|---:|---:|---:|---:|
| `IQ4U-GitHub-Integration-20261225` | 578,108,782 B | 156,724,734 B | 129,314,293 B | 45 B test output | 864,147,854 B (0.805 GiB) |
| `IQ4U-Chess-Lessons` | 587,100,186 B | 156,724,366 B | 133,927,853 B | 55,915 B Firebase cache + 45 B test output | 877,808,365 B (0.817 GiB) |
| **Combined conditional rebuildable total** | **1,165,208,968 B** | **313,449,100 B** | **263,242,146 B** | **55,960 B** | **1,741,956,219 B (1.622 GiB)** |

`IQ4U-Chess-Lessons/test-results-preserved` contains another 321,896,001 B (0.300 GiB) of
preserved results and is not counted as cleanup-eligible. Keeping those records makes the measured
candidate total 2,063,852,220 B (1.922 GiB), but they should remain until separately reviewed.
Dependency trees are reinstallable from their lockfiles; `dist` and Phase 6 output are rebuildable,
but should be archived or explicitly approved before cleanup.

Remaining valuable or review-worthy files exclusive to old workspaces include the old-only
`docs/AI/RETENTION-DEFECT-INVESTIGATION.md` (privacy review required), historical `.kilo/plans/*`,
root-level `CODEX_ADMIN_OPTIMIZATION_PLAN.md`, `FIREBASE_BACKEND_REPORT.md`,
`KILO_EXECUTION_STATE.md`, `PROJECT_CLEANUP_AUDIT.md`, and `RELEASE-SCOPE.json`, plus the Admin
analysis-arrow sources `src/hooks/useAnalysisArrows.js`,
`src/services/engineSuggestionsService.js`, and `src/utils/analysisArrows.js`. They remain in place
for later scope/source review. The old tree also contains emulator/provisioning scripts, old
Stockfish 17.1 assets, generated liveBoards/presence/game JSON, deployment outputs, and an obsolete
Pages workflow; these were not copied. Treat suspected Firebase exports and generated logs as
private and exclude them from Git/archive bundles unless reviewed and sanitized.

## Phase 5B correction to lesson comparison

The Phase 3 inventory described lesson and translation differences from raw file comparisons.
Phase 5B compared the relevant recovery copies with line endings and trailing whitespace
normalized: all 120 old Lessons tracked lesson JS/JSX paths and all 121 upload paths compared
match canonical content; the reviewed Tamil lesson translation also matches. Treat the earlier
raw-difference counts as formatting noise, not missing lesson functionality. See
[`PHASE5B-SOURCE-RECONCILIATION.md`](PHASE5B-SOURCE-RECONCILIATION.md) for method and scope.

## Related Documents

- `AI/AI-RULES.md`
- `AI/AI-WORKFLOW.md`
- `AI/AI-MEMORY-MIGRATION-REPORT.md`
- `ops/WORKSPACE-MANAGEMENT.md`
- `tests/REGRESSION-REGISTRY.md`

## Phase 4 privacy gate

The permanent outgoing-history check is `scripts/check-prepush-privacy.mjs`, exposed as `npm run check:prepush-privacy`. It examines each commit after the verified `origin/main` base, so removing an item in a later commit cannot hide its earlier introduction. It rejects personal home paths, credential patterns, private-key material, authentication-state payloads and sensitive data or private-record paths. Findings report categories and filenames without printing matched values. The versioned `.githooks/pre-push` hook invokes the check; the canonical local clone keeps `core.hooksPath` set to `.githooks`. The check fails closed if the base commit cannot be inspected.

This section records the gate design. The final synchronization result is maintained in centralized task memory and the task completion report.
