# AGENTS.md — Workspace bootstrap and task policy

At task startup, verify the opened Git root, read centralized memory `context` and
`status`, identify the current task, and register/claim ownership before edits. Read
`docs/AI/AI-RULES.md`, then follow `docs/README.md` and the relevant module documents.

Project architecture and technical knowledge live under `docs/`. Keep this file to
bootstrap and durable workspace rules. Routine factual documentation updates are
authorized and required after changes; do not mark development work complete without
reviewing and updating affected docs, or recording why no update is needed.

The permanent development workspace is `F:\VS Code\IQ4U-Chess-Classroom`. Preserve
the old `IQ4U-GitHub-Integration-20261225` and `IQ4U-Chess-Lessons` folders until a
separate owner instruction authorizes archival or removal. Use `F:\IQ4U-Temporary`
for isolated build/worktree outputs and `F:\Project-Archives\IQ4U-Chess-Classroom`
for approved release evidence and historical reports. Firebase is the exclusive
production platform; every production deployment still requires explicit owner approval.

For the active Stockfish Lite migration, read `docs/engine/STOCKFISH-LITE-MIGRATION-PLAN.md` and resume from its phase ledger.

For the Maia-2 Rapid INT8-FP16 migration, read `docs/modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md` and resume from its phase ledger.

For the AI Match Lab (`/games`), read `docs/engine/AI-MATCH-LAB-PLAN.md` and resume from its phase ledger.

<!-- IQ4U-AI-MEMORY:START -->
Permanent workspace: ``F:\VS Code\IQ4U-Chess-Classroom``. Preserve recovery roots ``F:\VS Code\IQ4U-Chess-Lessons`` and ``F:\VS Code\IQ4U-GitHub-Integration-20261225``. At startup, identify the opened Git root and read central `context` and `status`. If opened in either recovery workspace or any root other than the permanent path, warn clearly and do not edit, claim files, or run mutating commands. Read-only inspection is allowed. Do not silently switch or copy work between roots. In the permanent workspace, register an assistant session/task and claim files before edits. Heartbeat, checkpoint meaningful progress/failures, and hand over the actual next action. The monitor records metadata only and leaves the latest manual checkpoint intact. Never guess assistant identity; uncertain events stay Unknown.
<!-- IQ4U-AI-MEMORY:END -->
