# AGENTS.md — Workspace bootstrap and task policy

At task startup, verify the opened Git root, read centralized memory `context` and
`status`, identify the current task, and register/claim ownership before edits. Read
`docs/AI/AI-RULES.md`, then follow `docs/README.md` and the relevant module documents.

Project architecture and technical knowledge live under `docs/`. Keep this file to
bootstrap and durable workspace rules. Routine factual documentation updates are
authorized and required after changes; do not mark development work complete without
reviewing and updating affected docs, or recording why no update is needed.

The permanent development workspace is `F:\VS Code\IQ4U-Chess-Classroom`. Treat other
IQ4U folders under `F:\VS Code` as recovery sources, never permanent development roots.
Do not create permanent duplicate project folders under `F:\VS Code`. Preserve recovery
folders until their itemized, dependency-safe archive move is verified. Use `F:\IQ4U-Temporary`
for isolated build/worktree outputs and `F:\Project-Archives\IQ4U-Chess-Classroom`
for approved release evidence and historical reports. Firebase is the exclusive
production platform; every production deployment still requires explicit owner approval.
Do not create extra permanent clones or write routine logs in the repository root. Every
temporary worktree needs a documented purpose, owner, base commit, creation time, expiry or
review date, and cleanup eligibility. Clean it only after task evidence is retained, no
process or worktree depends on it, and Git-aware checks confirm the exact registration; never
delete a linked worktree as a plain folder. Before using any recovery workspace, archive, or temporary worktree, follow
`docs/ops/WORKSPACE-MANAGEMENT.md`. Never move or remove Git worktrees as plain folders.

For the active Stockfish Lite migration, read `docs/engine/STOCKFISH-LITE-MIGRATION-PLAN.md` and resume from its phase ledger.

For the Maia-2 Rapid INT8-FP16 migration, read `docs/modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md` and resume from its phase ledger.

For the AI Match Lab (`/games`), read `docs/engine/AI-MATCH-LAB-PLAN.md` and resume from its phase ledger.

<!-- IQ4U-AI-MEMORY:START -->
Permanent workspace: ``F:\VS Code\IQ4U-Chess-Classroom``. Preserve ``F:\VS Code\IQ4U-Chess-Lessons`` while registered worktrees depend on its shared Git store. ``F:\VS Code\IQ4U-GitHub-Integration-20261225`` is archived under ``F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery``. At startup, identify the opened Git root and read central `context` and `status`. If opened in a recovery workspace, archive, or any root other than the permanent path, warn clearly and do not edit, claim files, or run mutating commands. Read-only inspection is allowed. Do not silently switch or copy work between roots. In the permanent workspace, register an assistant session/task and claim files before edits. Heartbeat, checkpoint meaningful progress/failures, and hand over the actual next action. The monitor records metadata only and leaves the latest manual checkpoint intact. Never guess assistant identity; uncertain events stay Unknown.
<!-- IQ4U-AI-MEMORY:END -->
