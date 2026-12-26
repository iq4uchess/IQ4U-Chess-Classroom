Module: AI
Document: Centralized Memory and Continuity
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus working-tree scripts/ai-memory and isolated fixtures
Lifecycle: Current
Priority: 1
Related Documents: AI-RULES.md, AI-WORKFLOW.md, AI-CHECKLIST.md, AI-MEMORY-MIGRATION-REPORT.md, ../README.md
Owner: Shared AI Workflow

# Centralized AI Memory and Continuity

The runtime store is `F:\AI-WORKSPACE`. It is local-only and outside the repository, so generated records are not committed or sent to Firebase Hosting. The permanent project root is `F:\VS Code\IQ4U-Chess-Classroom`. The former `F:\VS Code\IQ4U-GitHub-Integration-20261225` and `F:\VS Code\IQ4U-Chess-Lessons` roots are preserved recovery sources. Assistants may inspect them read-only but must not edit or claim work there. The CLI allows read-only context/status on a mismatched root and blocks edit-capable commands.

## Start a session

Project instruction files ask the assistant to run the central context and status commands. A universal fallback is:

```powershell
$m = 'F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1'
$cli = @('-NoProfile','-ExecutionPolicy','Bypass','-File',$m)
& powershell.exe @cli context -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location)
& powershell.exe @cli status -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location)
```

Before editing, create a task if needed, register the session, then claim each planned file. The assistant label should identify the product when known. A file claim blocks another session from claiming the same path, even when it belongs to a different task.

```powershell
$m = 'F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1'
$cli = @('-NoProfile','-ExecutionPolicy','Bypass','-File',$m)
$task = & powershell.exe @cli task-new -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location) `
  -Title 'Short task title' -Summary 'User requirement, summarized without private data'
$session = & powershell.exe @cli session-start -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location) `
  -TaskId $task -Assistant 'Codex' -Summary 'User requirement'
& powershell.exe @cli claim-file -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location) `
  -SessionId $session -RelativePath 'docs/AI/CENTRALIZED-MEMORY.md'
```

Record checkpoints at milestones and failures. Do not log command arguments, file contents, private reasoning, credentials or student information. `run` records a command label, elapsed time and exit status; it deliberately does not save the command line or output.

```powershell
& powershell.exe @cli checkpoint -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location) `
  -TaskId $task -SessionId $session -Completed 'Observed completed work' `
  -Remaining 'Work still pending' -TestEvidence 'Command and actual result' `
  -NextAction 'Next concrete action' -Prohibited 'Owner-prohibited actions'
& powershell.exe @cli session-end -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location) `
  -SessionId $session -State IMPLEMENTED -Summary 'Handover summary'
```

Use the real state. `VERIFIED` requires the relevant verification, `DEPLOYED` requires an authorized deployment, and `COMPLETED` means the task's full acceptance criteria are met. A build alone does not establish completion.

## CLI controls

| Action | Command |
|---|---|
| Start or resume monitor | `ai-memory.ps1 start` |
| Pause monitor | `ai-memory.ps1 pause` |
| Stop and disable monitor | `ai-memory.ps1 stop` |
| Check current state | `ai-memory.ps1 status` |
| Open current task / handover | `ai-memory.ps1 open-current` / `open-handover` |
| Search records | `ai-memory.ps1 search -Query '<text>'` |
| Report memory disk use | `ai-memory.ps1 disk` |
| Resume an interrupted task | `ai-memory.ps1 resume-task -TaskId <id> -Assistant '<name>'` |
| Claim a file before editing | `ai-memory.ps1 claim-file -SessionId <id> -RelativePath '<repo/path>'` |
| Release one file | `ai-memory.ps1 release-file -SessionId <id> -RelativePath '<repo/path>'` |
| Archive older daily logs | `ai-memory.ps1 archive` |

`archive` creates a ZIP and keeps the source JSONL files. The system never auto-deletes history. The configured disk threshold reports usage; it does not delete records.

## What the monitor observes

Two user-level Windows scheduled tasks manage the monitor: the primary hidden PowerShell monitor starts at sign-in, and a short-lived watchdog checks every two minutes and starts the primary only when it is not running. The primary also retries failed starts; `IgnoreNew` plus the monitor's exclusive mutex prevents duplicate monitor processes. Both tasks start when a scheduled time was missed and do not stop for idle or battery transitions. A `FileSystemWatcher` records file create/change/rename/delete metadata and skips common generated directories and sensitive-looking paths. Every 30 seconds it refreshes its heartbeat and atomically writes a small checkpoint when it has observed attributed file changes. It records only paths and event types; it never opens changed file contents. Git branch and HEAD are sampled cheaply for events. A full `git status` path inventory is captured only for explicit status/checkpoint commands, not on a timer.

Task ownership uses per-task records and an exclusive file guard, separate from Git's index lock. A fresh owner blocks a second claim. A heartbeat older than three minutes is marked interrupted and retained for review; a new assistant can then claim the task. The system never rolls back source changes.

## Windows install and removal

From the repository's `scripts/ai-memory` folder, install central files, project rules and a user-level startup task:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install-AIMemory.ps1 -ProjectRoot 'F:\VS Code\IQ4U-Chess-Classroom'
```

The installer preserves existing records and old script versions. It only adds or updates its own marked instruction block. If a provider file already has content, the installer preserves the unmarked portion. If Kilo already has a `kilo.jsonc`, the installer does not rewrite it; add `.kilo/rules/iq4u-memory.md` to its `instructions` array to enable native Kilo rule loading.

To remove startup while preserving memory records and installed scripts:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Uninstall-AIMemory.ps1
```

This removes only the identified IQ4U scheduled task. The CLI `stop` command disables it without removing it; `start` re-enables it.

## Recovery and limitations

On restart, compare the registered working root with the open Git root, branch, HEAD and dirty paths. `F:\VS Code\IQ4U-Chess-Classroom` is the permanent workspace; the two prior workspaces remain preserved recovery sources. Reconcile checkpoints against the actual tree before resuming.

Native chat capture is not implemented. Copilot, Codex, Kilo, Continue, Gemini Code Assist and Antigravity instructions identify the canonical root and request startup commands, but prompts do not guarantee compliance. Monitor events are attributed only when a fresh file claim, active session and matching task lock agree; otherwise assistant and task remain Unknown. Automatic monitor checkpoints are written separately from the latest meaningful manual checkpoint, and taskless monitor shutdown does not create a competing project checkpoint. The monitor cannot capture private assistant reasoning, infer task summaries, or observe test/build commands not run through `ai-memory.ps1 run`.

The generated `CURRENT-STATE.md` is the concise startup handover. `HISTORY-STATUS.md` classifies imported evidence as Current, Completed, Pending, Deferred, Superseded or Unverified. Historical pending records are not the active task queue; consult `CURRENT-STATE.md` for the one live actionable state and follow its references for deeper history.

The supported integration is a shared local filesystem on one Windows user account. It is not a cross-device sync system. A future assistant must verify its currently documented rule-file mechanism before adding a provider-specific integration.

## Provider format references

- OpenAI Codex project guidance: [`AGENTS.md`](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex).
- GitHub Copilot and VS Code agent instructions: [`AGENTS.md` or `.github/copilot-instructions.md`](https://code.visualstudio.com/docs/agent-customization/custom-instructions).
- Kilo Code: `.kilo/rules/*.md` files referenced in `kilo.jsonc` [`instructions`](https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-docs/pages/customize/custom-rules.md).
- Continue: `.continue/rules/*.md` with YAML rule metadata [`rules`](https://docs.continue.dev/customize/deep-dives/rules).
- Gemini Code Assist for VS Code: project `GEMINI.md` context [`agent mode context`](https://developers.google.com/gemini-code-assist/docs/use-agentic-chat-pair-programmer).
- Google Antigravity: `AGENTS.md`, `GEMINI.md`, or `.agents/rules/*.md`; modular rule files require activation frontmatter [`rules`](https://antigravity.google/docs/rules/).

These files guide assistants. They do not prove that an extension loaded or followed a rule. The report distinguishes fixture checks from actual extension integration checks.

## Universal resume prompt

> Resume the active IQ4U task using the local shared memory. First run powershell.exe -NoProfile -ExecutionPolicy Bypass -File F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1 context -ProjectId IQ4U-Chess-Classroom -ProjectRoot (Get-Location), then repeat the command with status. Verify the registered canonical Git root, branch, commit and dirty paths against the open workspace. Read the current project AI rules and the relevant docs/ entry point. Reconcile the latest task record, handover and checkpoint with the actual files, then register this assistant session, claim the task and claim each planned file before editing. Preserve all uncommitted work. Continue from the first unverified next action, record actual test outcomes and blockers, and end with an evidence-based handover. Do not deploy, push, or perform destructive production operations without fresh explicit authorization.

## Related Documents

- AI-RULES.md
- AI-WORKFLOW.md
- AI-CHECKLIST.md
- AI-MEMORY-MIGRATION-REPORT.md
- ../README.md
