---
trigger: always_on
description: Always load IQ4U shared task and recovery context at workspace start.
---
<!-- IQ4U-AI-MEMORY:START -->
# IQ4U shared memory startup

Permanent workspace: ``F:\VS Code\IQ4U-Chess-Classroom``.
Preserved recovery roots: ``F:\VS Code\IQ4U-Chess-Lessons`` and ``F:\VS Code\IQ4U-GitHub-Integration-20261225``. Preserve their files and uncommitted work. If the opened Git root is a recovery workspace or any noncanonical path, warn clearly and do not edit, claim files, or run mutating memory commands. Do not switch or copy files automatically.

Read the central summaries before work. Use the current project rules in `docs/AI/AI-RULES.md` and the knowledge base in `docs/README.md` as authoritative for application changes.

Run the universal memory CLI from PowerShell:

```powershell
$m = 'F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1'
$cli = @('-NoProfile','-ExecutionPolicy','Bypass','-File',$m)
& powershell.exe @cli context -ProjectRoot (Get-Location)
& powershell.exe @cli status -ProjectRoot (Get-Location)
```

Create a task and register ownership before edits. Use `session-start -TaskId <id> -Assistant <name>`, then `claim-file -SessionId <id> -RelativePath <repo/path>` for each planned file. Heartbeat refreshes task and file claims. Use `checkpoint`, `task-state`, `release-file`, and `session-end` as work progresses. Verify the current Git root, branch, HEAD and dirty paths. Never overwrite or revert another session's work. The local monitor records file metadata and command outcomes only; it does not capture AI chat or reasoning.
<!-- IQ4U-AI-MEMORY:END -->
## Required documentation maintenance

Before work, verify the Git root and read shared-memory `context` and `status`, then read `docs/AI/AI-RULES.md`, `docs/README.md`, and relevant module docs. During work, verify factual claims against source and keep task/checkpoint evidence current. After work, apply `docs/AI/AI-REVIEW.md`, update affected documentation and regression records, and write the actual result and next action to shared memory/handover. Routine factual updates are authorized within the current task; do not wait for another request. Exclude private logs, credentials, student information, production exports, builds, and temporary artifacts from commits. Do not claim provider-native loading is verified unless directly tested.
