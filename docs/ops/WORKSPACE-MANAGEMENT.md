Module: Operations
Document: Workspace Management
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: Owner-approved Phase 2 workspace requirements and repository workflow scripts
Lifecycle: Current
Priority: 1
Related Documents: DEPLOY.md, ../AI/AI-WORKFLOW.md, ../README.md
Owner: Project Owner

# Workspace Management

## Permanent project locations

- `F:\VS Code\IQ4U-Chess-Classroom` is the one permanent active development workspace and
  contains the authoritative `docs/` knowledge base.
- `F:\AI-WORKSPACE` is the single centralized external AI task, session, checkpoint and
  monitoring store. It is not a source checkout.
- `https://github.com/iq4uchess/IQ4U-Chess-Classroom` is the only project GitHub repository.
- Firebase remains the exclusive production hosting/backend/database platform. A production
  deployment requires explicit owner approval for that deployment before any deployment command.

The former `F:\VS Code\IQ4U-GitHub-Integration-20261225` and
`F:\VS Code\IQ4U-Chess-Lessons` workspaces are preserved recovery sources. Do not edit,
move, rename, delete or archive them during routine development. Any later archival or
removal requires a separate owner instruction. PositionLab, Maia research and existing ZIP
files are outside this project's workspace-management scope.

## Temporary workspaces and build output

Use `F:\IQ4U-Temporary` for isolated builds, test artifacts, disposable fixtures and Git
worktrees. Each run or worktree must have a unique subdirectory and a metadata file that
records its purpose, owning task, source commit when available, creation time and cleanup
eligibility. For example, the Phase 6 runner writes to
`F:\IQ4U-Temporary\runs\phase6-*`. Do not write routine logs or JSON reports to the
repository root. Do not automatically delete temporary run directories; cleanup is eligible
only after results are recorded and no process or task depends on the files.

## Archive location

Use `F:\Project-Archives\IQ4U-Chess-Classroom` for explicitly retained release evidence and
historical reports. Each archive item must identify its source, purpose, date and owner/task.
Archiving, moving or removing an existing workspace or historical Git metadata requires a
separate owner instruction. Creating the archive directory does not authorize moving older
work into it.

## Cleanup eligibility

Temporary artifacts are eligible for later cleanup when their task is complete, the test or
build result is recorded in centralized memory, no process/worktree is using them, and the
task owner has no unresolved need for them. Archived evidence is retained until separately
approved for removal. Never infer permission to delete from age, size, duplicate names or
successful tests.
