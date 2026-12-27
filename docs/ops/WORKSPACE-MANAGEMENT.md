Module: Operations
Document: Workspace Management
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5C/5D validation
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

The canonical checkout is the only permanent active development workspace. Existing local
copies are recovery or investigation inputs. Do not make another clone, full project copy,
backup checkout, or permanent worktree under `F:\VS Code` or another general workspace folder.
Check `git worktree list --porcelain` before creating temporary work so an existing linked tree
is not mistaken for an independent repository. Use `F:\IQ4U-Temporary\<task-id>\worktrees\`
for authorized parallel or disposable work, with a metadata file recording the task, owner,
base commit, purpose, creation time, expiry or review date, and cleanup eligibility. Never
create permanent duplicate project folders under `F:\VS Code`.

Historical workspaces are recovery sources, never active development roots. Phase 5D has
owner authorization to relocate individually verified items into the archive tree below.
Check `docs/PHASE5C-5D-FINAL-VALIDATION-AND-ARCHIVAL.md` before touching any recovery path;
paths still listed there as remaining must stay in place until their exact dependency and
privacy blockers are cleared. PositionLab, Maia research and existing ZIP files remain outside
this project's workspace-management scope.

## Temporary workspaces and build output

Use `F:\IQ4U-Temporary` for isolated builds, test artifacts, disposable fixtures and Git
worktrees. Each run or worktree must have a unique subdirectory and a metadata file that
records its purpose, owning task, source commit when available, creation time, expiry or
review date and cleanup eligibility. For example, the Phase 6 runner writes to
`F:\IQ4U-Temporary\runs\phase6-*`. Do not write routine logs or JSON reports to the
repository root. Do not automatically delete temporary run directories; cleanup is eligible
only after results are recorded and no process or task depends on the files.

### Temporary worktree cleanup

Before cleanup, confirm the owning task is complete, preserve its test or build evidence, and
check for processes using the path. For a linked worktree, inspect the common Git store and
`git worktree list --porcelain`; use `git worktree remove <exact-path>` only when removal is
explicitly authorized for that path. Otherwise preserve or relocate it with
`git worktree move`. Never use filesystem deletion, force removal, ACL changes, or ownership
taking as a cleanup shortcut. Record the final status and the next eligible review date in the
metadata and central task handover.

Task logs belong under that task's temporary subdirectory or centralized AI memory. Never
leave ad hoc `*.log`, `debug*.json`, emulator exports, or browser traces at the project root.
Use `.gitignore` only for known local outputs; do not ignore a new path to conceal unreviewed
user data.

## Archive location

Use `F:\Project-Archives\IQ4U-Chess-Classroom` for explicitly retained release evidence and
historical reports. Each archive item must identify its source, purpose, date and owner/task.
Use the owner-approved archive categories `Historical-Projects`, `Production-Releases`,
`Git-Recovery`, `Experimental-Versions`, `Test-Evidence`, and `Historical-Documentation`.
Every relocated item needs a manifest with its original path, archive path, purpose, Git
dependency, commit identity, integrity result and recovery instructions. The Phase 5D owner
authorization covers only safe relocations recorded in the final validation report; it does
not authorize deleting ZIPs, changing Git history, or moving a path whose dependencies or
active use cannot be established.

The earlier preparation folders (`Old-Workspaces`, `Release-Candidates`, `Deployment-Reports`,
`Historical-Documents`, and `Investigation-Evidence`) are retained as empty compatibility
folders. The Phase 5D inventory documents the new category structure and the one verified
relocation. A move within `F:` preserves evidence but frees no disk space.

## Cleanup eligibility

Temporary artifacts are eligible for later cleanup when their task is complete, the test or
build result is recorded in centralized memory, no process/worktree is using them, and the
task owner has no unresolved need for them. Archived evidence is retained until separately
approved for removal. Never infer permission to delete from age, size, duplicate names or
successful tests.

## Git-aware cleanup sequence

1. Recheck the canonical `main` commit and clean state; capture each old root's `git status`,
   branch, `HEAD`, common Git directory, local refs, and `git worktree list --porcelain`.
2. Keep every dirty/untracked path until it has been reconciled by filename and content hash
   against the canonical tree or a separately approved archive manifest. Do not use `git clean`,
   `reset --hard`, recursive directory deletion, or force worktree removal.
3. Move a linked worktree only with `git worktree move`. Remove one only with plain
   `git worktree remove` after the owner approves the exact path and the registered common Git
   directory, branch refs, and other linked worktrees are confirmed. Preserve the common Git
   repository and all unique refs.
4. Treat independent clones and nested release repositories separately. Archive their complete
   `.git` data when historical commits or local refs are unique. Never remove the common Git
   directory while any registered worktree points to it.
5. Keep ZIP backups, Maia research, PositionLab, `F:\VS Code\.git`, secrets, authentication
   state, student data, production exports, and private logs outside this cleanup workflow.
   Generated dependencies/builds are candidates only after evidence and active-process checks.
