[CmdletBinding()]
param(
    [string]$WorkspaceRoot = 'F:\AI-WORKSPACE',
    [string]$ProjectRoot,
    [string]$ProjectId = 'IQ4U-Chess-Classroom'
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) { throw 'ProjectRoot is required.' }
$ProjectRoot = [IO.Path]::GetFullPath($ProjectRoot)
$projectDir = Join-Path (Join-Path $WorkspaceRoot 'PROJECTS') $ProjectId
$marker = Join-Path $projectDir 'diagnostics/history-import-v1.json'
$alreadyImported = Test-Path -LiteralPath $marker -PathType Leaf
$report = Join-Path $ProjectRoot 'docs/AI/AI-MEMORY-MIGRATION-REPORT.md'
if (-not (Test-Path -LiteralPath $report -PathType Leaf)) { throw "Migration report is missing: $report" }

$utf8 = New-Object System.Text.UTF8Encoding($false)
function Write-ImportFile([string]$Path,[string]$Text) {
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path))
    $temp = "$Path.$PID.$([guid]::NewGuid().ToString('N')).tmp"
    [IO.File]::WriteAllText($temp,$Text,$utf8)
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        $backup = "$temp.bak"
        [IO.File]::Replace($temp,$Path,$backup,$true)
        if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force }
    } else { [IO.File]::Move($temp,$Path) }
}

$reportCopy = Join-Path $projectDir 'diagnostics/AI-MEMORY-MIGRATION-REPORT.md'
if (-not (Test-Path -LiteralPath $reportCopy -PathType Leaf)) { Copy-Item -LiteralPath $report -Destination $reportCopy }

$projectMemory = Join-Path $projectDir 'PROJECT-MEMORY.md'
$existingMemory = if (Test-Path -LiteralPath $projectMemory) { [IO.File]::ReadAllText($projectMemory) } else { '' }
if ($existingMemory -notmatch '## Imported status snapshot') {
    $addition = @'

## Imported status snapshot

- Stockfish 19 Lite: phases 0–5 are recorded COMPLETE in `docs/engine/STOCKFISH-LITE-MIGRATION-PLAN.md`; revalidate only if source changes invalidate evidence.
- Maia Rapid INT8-FP16: last recorded at Phase 1 IN PROGRESS in `docs/modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md` (2026-11-29); source artifact and exporter availability must be rechecked.
- AI Match Lab: implementation phases recorded complete; live bot-account check and physical-device layout QA remain pending in `docs/engine/AI-MATCH-LAB-PLAN.md`.
- Admin Reset BUG-06 remains OPEN / DEFERRED.
- The latest 2026-12-25 handover records Phase 6 15/15 pillars passing for a dirty, unpinned source tree; it is historical until reconciled to the registered main checkout.

See `diagnostics/AI-MEMORY-MIGRATION-REPORT.md` for source inventory, workspace reconciliation and contradictions.
'@
    Write-ImportFile $projectMemory ($existingMemory.TrimEnd() + $addition + "`n")
}
$projectMemoryText = [IO.File]::ReadAllText($projectMemory)
if ($projectMemoryText -notmatch 'not an active task queue') {
    $projectMemoryText = $projectMemoryText.Replace('## Imported status snapshot','## Imported status snapshot — historical only; not an active task queue' + "`n`nHistorical statuses are classified in `diagnostics/HISTORY-STATUS.md`. Only `CURRENT-STATE.md` identifies active work.")
    Write-ImportFile $projectMemory $projectMemoryText
}

$handover = Join-Path $projectDir 'HANDOVER.md'
$handoverText = @'
# Imported Handover — 2026-12-25

## Workspace reconciliation

- Verified GitHub `main`: `e67697205e0b14f23a0258ec781750fc6085d980`.
- Permanent workspace: `F:\VS Code\IQ4U-Chess-Classroom`, independently cloned at verified `e67697205e0b14f23a0258ec781750fc6085d980`.
- Preserved recovery sources: `F:\VS Code\IQ4U-GitHub-Integration-20261225` and `F:\VS Code\IQ4U-Chess-Lessons`. Do not edit, reset, rebase, merge, move or clean them automatically.
- Other clean consolidated candidates at `960abafb` were not selected. Recheck every path before editing.

## Project state imported from dated ledgers

- Stockfish Lite migration: phase ledger says COMPLETE, 0–5.
- Maia INT8-FP16 migration: last ledger says Phase 1 IN PROGRESS; recheck source/artifact blocker.
- AI Match Lab: implementation recorded complete; live bot and physical-device checks remain pending.
- BUG-06: OPEN / DEFERRED.
- Historical Phase 6 test and deployment statements are dated and scoped. Do not treat them as approval or current runtime verification.

## Next action

Read the migration report, check the permanent Git tree and reconcile any existing active work before claiming or creating a task. The migration report and original plans remain the evidence sources; this handover is a concise index.

No native assistant chat database was copied. No source file was reverted or overwritten during history import.
'@
if (-not (Test-Path -LiteralPath $handover -PathType Leaf) -or [IO.File]::ReadAllText($handover) -match '^# Latest Handover\s+No handover has been recorded yet') {
    Write-ImportFile $handover ($handoverText + "`n")
}

$known = Join-Path $projectDir 'KNOWN-ISSUES.md'
$knownText = @'
# Known Issues

- BUG-06 — Admin Reset; OPEN / DEFERRED. Do not implement under this memory task.
- Maia Rapid INT8-FP16 — artifact/source availability is a historical blocker from 2026-11-29; recheck before resuming.
- AI Match Lab — live bot-account verification and physical narrow-screen device QA were pending in the latest plan ledger.
- Both pre-migration workspaces remain preserved recovery sources. Reconcile any later recovery material explicitly; never auto-merge.

Source task plans and the migration report are authoritative for details.
'@
if (-not (Test-Path -LiteralPath $known -PathType Leaf) -or [IO.File]::ReadAllText($known) -match '^# Known Issues\s+Reconcile open items') {
    Write-ImportFile $known ($knownText + "`n")
}

$historyStatus = @'
# Historical Status Index

Reconciled: 2026-12-26
Verified GitHub main: e67697205e0b14f23a0258ec781750fc6085d980 (`git ls-remote`, read-only)
Permanent workspace: `F:\VS Code\IQ4U-Chess-Classroom`

This file preserves ledger status without creating an actionable task queue. The active task, responsible AI, completion, failure, remaining work and next authorized action live only in `CURRENT-STATE.md`.

| Classification | Record | Evidence and handling |
|---|---|---|
| Current | Canonical source baseline | Remote `main` still resolves to the registered `e6769720` commit. Local memory integration may make the checkout dirty; do not treat that as an application release. |
| Completed | Stockfish 19 Lite migration, phases 0–5 | `docs/engine/STOCKFISH-LITE-MIGRATION-PLAN.md` records all phases complete. It records no publish/deploy for that migration. |
| Completed | AI Match Lab implementation and recorded release | `docs/engine/AI-MATCH-LAB-PLAN.md` records implementation and a 2026-11-29 Firebase release. Current production runtime was not independently rechecked during this reconciliation. |
| Pending | Maia Rapid INT8-FP16 source/target verification | Last plan entry says Phase 1 is blocked on pinned source/exporter/target availability. This is historical pending work, not the current queue. |
| Pending | AI Match Lab live bot-account and physical-device checks | The plan lists these as post-implementation checks. Resume only if a user task explicitly selects them. |
| Deferred | Admin Reset BUG-06 | `docs/AI/PHASE6-REGRESSION-GUARDRAILS.md` records OPEN / DEFERRED. Do not surface as current work. |
| Superseded | Old Copilot architecture and Stockfish 17.1/security notes | Later project ledgers and current docs supersede those claims. Preserve the original note as history; never use it as current guidance. |
| Unverified | Historical Phase 6 15/15 report from a dirty, unpinned tree | Handover evidence is dated and not tied to the registered canonical commit. Do not promote it to a current verification. |
| Unverified | Native AI extension loading or chat capture | Project prompts are advisory. No provider UI activation test or native conversation export is represented here. |

Older handovers and plan files remain preserved at their original paths. Consult them only for a task that explicitly resumes the relevant workstream.
'@
$historyPath = Join-Path $projectDir 'HISTORY-STATUS.md'
Write-ImportFile $historyPath $historyStatus

$stamp = (Get-Date).ToUniversalTime().AddHours(5).AddMinutes(30).ToString('yyyy-MM-ddTHH:mm:ss.fff+05:30')
$record = [ordered]@{ importedAtIST=$stamp; lastReconciledAtIST=$stamp; projectId=$ProjectId; reportPath=$report; sources=@('docs/AI/AI-RULES.md','docs/AI/AI-WORKFLOW.md','docs/AI/HANDOVER-CODEX-TO-KILO.md','docs/engine/STOCKFISH-LITE-MIGRATION-PLAN.md','docs/modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md','docs/engine/AI-MATCH-LAB-PLAN.md','VS Code Copilot IQ4U project memory summary','GitHub main read-only ref'); treatment='Historical summaries preserved and classified; no native assistant databases copied.' }
if (-not $alreadyImported) { Write-ImportFile $marker ($record | ConvertTo-Json -Depth 8) }
Write-Output "Reconciled IQ4U historical status in $historyPath; original records remain in place."
