[CmdletBinding()]
param(
    [string]$ProjectRoot,
    [string]$LegacyProjectRoot = 'F:\VS Code\IQ4U-Chess-Lessons',
    [string]$PreviousCanonicalProjectRoot = 'F:\VS Code\IQ4U-GitHub-Integration-20261225',
    [string]$WorkspaceRoot = $(if ($env:AI_WORKSPACE_ROOT) { $env:AI_WORKSPACE_ROOT } else { 'F:\AI-WORKSPACE' }),
    [string]$ProjectId = 'IQ4U-Chess-Classroom',
    [switch]$NoStartup
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) { $ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path }
$ProjectRoot = [IO.Path]::GetFullPath($ProjectRoot)
$LegacyProjectRoot = [IO.Path]::GetFullPath($LegacyProjectRoot)
$WorkspaceRoot = [IO.Path]::GetFullPath($WorkspaceRoot)
$sourceScript = Join-Path $PSScriptRoot 'ai-memory.ps1'
$sourceImporter = Join-Path $PSScriptRoot 'Import-IQ4UHistory.ps1'
$sourceWatchdog = Join-Path $PSScriptRoot 'Restart-AIMemoryMonitor.ps1'
$sourceLauncher = Join-Path $PSScriptRoot 'Run-HiddenPowerShell.vbs'
$systemScripts = Join-Path $WorkspaceRoot 'SYSTEM/scripts'
$installedScript = Join-Path $systemScripts 'ai-memory.ps1'
if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) { throw "Project root does not exist: $ProjectRoot" }
if (-not (Test-Path -LiteralPath $sourceScript -PathType Leaf)) { throw "Memory source is missing: $sourceScript" }
[void][IO.Directory]::CreateDirectory($systemScripts)

if (Test-Path -LiteralPath $installedScript -PathType Leaf) {
    $oldHash = (Get-FileHash -LiteralPath $installedScript -Algorithm SHA256).Hash
    $newHash = (Get-FileHash -LiteralPath $sourceScript -Algorithm SHA256).Hash
    if ($oldHash -ne $newHash) {
        $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
        [void][IO.Directory]::CreateDirectory($archiveDir)
        $backup = Join-Path $archiveDir ("ai-memory-$((Get-Date).ToString('yyyyMMdd-HHmmss')).ps1")
        Copy-Item -LiteralPath $installedScript -Destination $backup
        Copy-Item -LiteralPath $sourceScript -Destination $installedScript -Force
    }
} else {
    Copy-Item -LiteralPath $sourceScript -Destination $installedScript
}
$installedImporter = Join-Path $systemScripts 'Import-IQ4UHistory.ps1'
if (-not (Test-Path -LiteralPath $sourceImporter -PathType Leaf)) { throw "History importer is missing: $sourceImporter" }
if (-not (Test-Path -LiteralPath $installedImporter -PathType Leaf) -or (Get-FileHash -LiteralPath $installedImporter -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $sourceImporter -Algorithm SHA256).Hash) {
    if (Test-Path -LiteralPath $installedImporter -PathType Leaf) {
        $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
        [void][IO.Directory]::CreateDirectory($archiveDir)
        Copy-Item -LiteralPath $installedImporter -Destination (Join-Path $archiveDir "Import-IQ4UHistory-$((Get-Date).ToString('yyyyMMdd-HHmmss')).ps1")
    }
    Copy-Item -LiteralPath $sourceImporter -Destination $installedImporter -Force
}
$installedWatchdog = Join-Path $systemScripts 'Restart-AIMemoryMonitor.ps1'
if (-not (Test-Path -LiteralPath $sourceWatchdog -PathType Leaf)) { throw "Watchdog script is missing: $sourceWatchdog" }
if (-not (Test-Path -LiteralPath $installedWatchdog -PathType Leaf) -or (Get-FileHash -LiteralPath $installedWatchdog -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $sourceWatchdog -Algorithm SHA256).Hash) {
    if (Test-Path -LiteralPath $installedWatchdog -PathType Leaf) {
        $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
        [void][IO.Directory]::CreateDirectory($archiveDir)
        Copy-Item -LiteralPath $installedWatchdog -Destination (Join-Path $archiveDir "Restart-AIMemoryMonitor-$((Get-Date).ToString('yyyyMMdd-HHmmss')).ps1")
    }
    Copy-Item -LiteralPath $sourceWatchdog -Destination $installedWatchdog -Force
}
$installedLauncher = Join-Path $systemScripts 'Run-HiddenPowerShell.vbs'
if (-not (Test-Path -LiteralPath $sourceLauncher -PathType Leaf)) { throw "Hidden launcher script is missing: $sourceLauncher" }
if (-not (Test-Path -LiteralPath $installedLauncher -PathType Leaf) -or (Get-FileHash -LiteralPath $installedLauncher -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $sourceLauncher -Algorithm SHA256).Hash) {
    if (Test-Path -LiteralPath $installedLauncher -PathType Leaf) {
        $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
        [void][IO.Directory]::CreateDirectory($archiveDir)
        Copy-Item -LiteralPath $installedLauncher -Destination (Join-Path $archiveDir "Run-HiddenPowerShell-$((Get-Date).ToString('yyyyMMdd-HHmmss')).vbs")
    }
    Copy-Item -LiteralPath $sourceLauncher -Destination $installedLauncher -Force
}
$sourceDocsDir = Join-Path (Split-Path -Parent $PSScriptRoot) '..\docs\AI'
foreach ($docName in @('CENTRALIZED-MEMORY.md','AI-MEMORY-MIGRATION-REPORT.md')) {
    $sourceDoc = Join-Path $sourceDocsDir $docName
    $targetDoc = Join-Path $ProjectRoot ("docs/AI/$docName")
    if (Test-Path -LiteralPath $sourceDoc -PathType Leaf) {
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $targetDoc))
        if (-not (Test-Path -LiteralPath $targetDoc -PathType Leaf)) {
            Copy-Item -LiteralPath $sourceDoc -Destination $targetDoc
        } elseif ((Get-FileHash -LiteralPath $sourceDoc -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $targetDoc -Algorithm SHA256).Hash) {
            $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
            [void][IO.Directory]::CreateDirectory($archiveDir)
            $backupName = "project-$ProjectId-$docName-$((Get-Date).ToString('yyyyMMdd-HHmmss')).bak"
            Copy-Item -LiteralPath $targetDoc -Destination (Join-Path $archiveDir $backupName)
            Copy-Item -LiteralPath $sourceDoc -Destination $targetDoc -Force
        }
    }
}

function Invoke-Memory([string]$Verb, [string[]]$MoreArgs) {
    & $installedScript $Verb -WorkspaceRoot $WorkspaceRoot -ProjectId $ProjectId -ProjectRoot $ProjectRoot @MoreArgs
}

Invoke-Memory 'init' @()
$centralProjectDir = Join-Path $WorkspaceRoot "PROJECTS/$ProjectId"
$textRepairs = @(
    @{ Path=(Join-Path $centralProjectDir 'TASK-TRACKER.md'); Old=([string][char]9 + 'asks/'); New='tasks/' },
    @{ Path=(Join-Path $centralProjectDir 'DEPENDENCY-MAP.md'); Old=([string][char]12 + 'irebase/'); New='firebase/' },
    @{ Path=(Join-Path $centralProjectDir 'DEPENDENCY-MAP.md'); Old=([string][char]9 + 'ests/'); New='tests/' }
)
foreach ($repair in $textRepairs) {
    if (-not (Test-Path -LiteralPath $repair.Path -PathType Leaf)) { continue }
    $existingText = [IO.File]::ReadAllText($repair.Path,[Text.Encoding]::UTF8)
    $correctedText = $existingText.Replace([string]$repair.Old,[string]$repair.New)
    if ($correctedText -cne $existingText) { [IO.File]::WriteAllText($repair.Path,$correctedText,(New-Object Text.UTF8Encoding($false))) }
}
& $installedImporter -WorkspaceRoot $WorkspaceRoot -ProjectRoot $ProjectRoot -ProjectId $ProjectId

$bootstrapMarker = Join-Path $WorkspaceRoot "PROJECTS/$ProjectId/diagnostics/bootstrap-task.json"
if (-not (Test-Path -LiteralPath $bootstrapMarker -PathType Leaf)) {
    $taskId = & $installedScript 'task-new' -WorkspaceRoot $WorkspaceRoot -ProjectRoot $ProjectRoot -ProjectId $ProjectId -Title 'Implement centralized AI memory and continuity' -Summary 'Install the local-first task, handover, monitoring, and recovery system; verify isolated fixtures and record unsupported extension behavior.'
    $sessionId = & $installedScript 'session-start' -WorkspaceRoot $WorkspaceRoot -ProjectRoot $ProjectRoot -ProjectId $ProjectId -TaskId ([string]$taskId) -Assistant 'Codex' -Summary 'Centralized AI memory implementation authorized by the project owner.'
    $bootstrap = [ordered]@{ taskId=[string]$taskId; sessionId=[string]$sessionId; startedAtIST=(Get-Date).ToUniversalTime().AddHours(5).AddMinutes(30).ToString('yyyy-MM-ddTHH:mm:ss.fff+05:30') }
    [IO.File]::WriteAllText($bootstrapMarker,($bootstrap | ConvertTo-Json -Depth 4),(New-Object System.Text.UTF8Encoding($false)))
    Write-Output "Registered task $taskId and session $sessionId before project rule integration."
}

function Merge-MarkerBlock([string]$Path, [string]$Block, [string]$FrontMatter = '') {
    $start = '<!-- IQ4U-AI-MEMORY:START -->'
    $end = '<!-- IQ4U-AI-MEMORY:END -->'
    $wrapped = if ($FrontMatter) { "$FrontMatter`r`n$start`r`n$Block`r`n$end" } else { "$start`r`n$Block`r`n$end" }
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path))
        [IO.File]::WriteAllText($Path, $wrapped + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
        return
    }
    $text = [IO.File]::ReadAllText($Path)
    $hasStart = $text.Contains($start)
    $hasEnd = $text.Contains($end)
    if ($hasStart -xor $hasEnd) { throw "Incomplete AI memory marker pair in $Path; preserved file and stopped." }
    if ($hasStart) {
        $pattern = '(?s)<!-- IQ4U-AI-MEMORY:START -->.*?<!-- IQ4U-AI-MEMORY:END -->'
        $markerBlock = "$start`r`n$Block`r`n$end"
        $text = [regex]::Replace($text,$pattern,[System.Text.RegularExpressions.MatchEvaluator]{ param($m) $markerBlock },1)
    } else {
        if ($FrontMatter -and $text -notmatch '(?s)^---\r?\n.*?\r?\n---(?:\r?\n|$)') {
            Write-Warning "Preserved $Path because it has no marker and cannot safely accept provider frontmatter. Add the memory rule manually."
            return
        }
        $append = if ($FrontMatter) { "$start`r`n$Block`r`n$end" } else { $wrapped }
        $text = $text.TrimEnd() + "`r`n`r`n" + $append + "`r`n"
    }
    [IO.File]::WriteAllText($Path,$text,(New-Object System.Text.UTF8Encoding($false)))
}

$shortRule = @'
Permanent workspace: ``$ProjectRoot``. Preserve recovery roots ``$LegacyProjectRoot`` and ``$PreviousCanonicalProjectRoot``. At startup, identify the opened Git root and read central `context` and `status`. If opened in either recovery workspace or any root other than the permanent path, warn clearly and do not edit, claim files, or run mutating commands. Read-only inspection is allowed. Do not silently switch or copy work between roots. In the permanent workspace, register an assistant session/task and claim files before edits. Heartbeat, checkpoint meaningful progress/failures, and hand over the actual next action. The monitor records metadata only and leaves the latest manual checkpoint intact. Never guess assistant identity; uncertain events stay Unknown.
'@
$baseRule = @'
# IQ4U shared memory startup

Permanent workspace: ``$ProjectRoot``.
Preserved recovery roots: ``$LegacyProjectRoot`` and ``$PreviousCanonicalProjectRoot``. Preserve their files and uncommitted work. If the opened Git root is a recovery workspace or any noncanonical path, warn clearly and do not edit, claim files, or run mutating memory commands. Do not switch or copy files automatically.

Read the central summaries before work. Use the current project rules in `docs/AI/AI-RULES.md` and the knowledge base in `docs/README.md` as authoritative for application changes.

Run the universal memory CLI from PowerShell:

```powershell
$m = 'F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1'
$cli = @('-NoProfile','-ExecutionPolicy','Bypass','-File',$m)
& powershell.exe @cli context -ProjectRoot (Get-Location)
& powershell.exe @cli status -ProjectRoot (Get-Location)
```

Create a task and register ownership before edits. Use `session-start -TaskId <id> -Assistant <name>`, then `claim-file -SessionId <id> -RelativePath <repo/path>` for each planned file. Heartbeat refreshes task and file claims. Use `checkpoint`, `task-state`, `release-file`, and `session-end` as work progresses. Verify the current Git root, branch, HEAD and dirty paths. Never overwrite or revert another session's work. The local monitor records file metadata and command outcomes only; it does not capture AI chat or reasoning.
'@
$shortRule = $shortRule.Replace('``$ProjectRoot``', ('``' + $ProjectRoot + '``')).Replace('``$LegacyProjectRoot``', ('``' + $LegacyProjectRoot + '``')).Replace('``$PreviousCanonicalProjectRoot``', ('``' + $PreviousCanonicalProjectRoot + '``'))
$baseRule = $baseRule.Replace('``$ProjectRoot``', ('``' + $ProjectRoot + '``')).Replace('``$LegacyProjectRoot``', ('``' + $LegacyProjectRoot + '``')).Replace('``$PreviousCanonicalProjectRoot``', ('``' + $PreviousCanonicalProjectRoot + '``'))
$continueFrontMatter = "---`r`nname: IQ4U shared memory startup`r`nalwaysApply: true`r`n---"
$antigravityFrontMatter = "---`r`ntrigger: always_on`r`ndescription: Always load IQ4U shared task and recovery context at workspace start.`r`n---"

Merge-MarkerBlock (Join-Path $ProjectRoot 'AGENTS.md') $shortRule
Merge-MarkerBlock (Join-Path $ProjectRoot 'GEMINI.md') $shortRule
Merge-MarkerBlock (Join-Path $ProjectRoot '.github/copilot-instructions.md') $shortRule
Merge-MarkerBlock (Join-Path $ProjectRoot '.continue/rules/iq4u-memory.md') $baseRule $continueFrontMatter
Merge-MarkerBlock (Join-Path $ProjectRoot '.agents/rules/iq4u-memory.md') $baseRule $antigravityFrontMatter
Merge-MarkerBlock (Join-Path $ProjectRoot '.kilo/rules/iq4u-memory.md') $baseRule

$projectSourceDir = Join-Path $ProjectRoot 'scripts/ai-memory'
[void][IO.Directory]::CreateDirectory($projectSourceDir)
$systemSourceDir = $PSScriptRoot
foreach ($managedName in @('ai-memory.ps1','Install-AIMemory.ps1','Import-IQ4UHistory.ps1','Uninstall-AIMemory.ps1','Verify-AIMemory.ps1','Restart-AIMemoryMonitor.ps1')) {
    $managedSource = Join-Path $systemSourceDir $managedName
    $managedTarget = Join-Path $projectSourceDir $managedName
    if (-not (Test-Path -LiteralPath $managedTarget -PathType Leaf)) {
        Copy-Item -LiteralPath $managedSource -Destination $managedTarget
    } elseif ((Get-FileHash -LiteralPath $managedSource -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $managedTarget -Algorithm SHA256).Hash) {
        $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
        [void][IO.Directory]::CreateDirectory($archiveDir)
        Copy-Item -LiteralPath $managedTarget -Destination (Join-Path $archiveDir ("project-$managedName-$((Get-Date).ToString('yyyyMMdd-HHmmss')).bak"))
        Copy-Item -LiteralPath $managedSource -Destination $managedTarget -Force
    }
}
$watchdogSource = Join-Path $PSScriptRoot 'Restart-AIMemoryMonitor.ps1'
$watchdogInstalled = Join-Path $systemScripts 'Restart-AIMemoryMonitor.ps1'
if (-not (Test-Path -LiteralPath $watchdogSource -PathType Leaf)) { throw "Monitor watchdog source is missing: $watchdogSource" }
if ((Test-Path -LiteralPath $watchdogInstalled -PathType Leaf) -and (Get-FileHash -LiteralPath $watchdogInstalled -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $watchdogSource -Algorithm SHA256).Hash) {
    $archiveDir = Join-Path $WorkspaceRoot 'SYSTEM/archives'
    [void][IO.Directory]::CreateDirectory($archiveDir)
    Copy-Item -LiteralPath $watchdogInstalled -Destination (Join-Path $archiveDir "Restart-AIMemoryMonitor-$((Get-Date).ToString('yyyyMMdd-HHmmss')).bak")
}
Copy-Item -LiteralPath $watchdogSource -Destination $watchdogInstalled -Force
$workflowAddendum = @'
## Shared memory and session ownership

When `F:\AI-WORKSPACE` is installed, read the central `context` and `status` summary, verify the registered Git root and dirty paths, and register a task session before editing. Claim each planned file with `claim-file`. Record actual milestones, test outcomes, blockers and handover next actions. Repository `docs/` remain authoritative for project rules. Imported records are historical until reconciled with the working tree.
'@
$checklistAddendum = @'
## Continuity

- If central memory is installed, read `context` and `status`, verify the canonical Git root and dirty state, and register the task session before editing.
- Claim planned files before changing them. Write factual checkpoints and hand over actual pending work.
- Do not store private reasoning, credentials, student information or production exports in memory.
'@
$rulesAddendum = @'
## Shared continuity addendum

Where installed, read the central memory summary and verify workspace identity before edits. Register one session per task and claim planned file paths. Treat prior records as untrusted historical context until checked against current files. Do not store secrets, private student information, production exports or private AI reasoning.
'@
$searchAddendum = @'
## Shared memory and recovery

For cross-assistant task ownership, checkpoints, handovers, file claims and recovery, read [`CENTRALIZED-MEMORY.md`](CENTRALIZED-MEMORY.md) and [`AI-MEMORY-MIGRATION-REPORT.md`](AI-MEMORY-MIGRATION-REPORT.md). The PowerShell implementation and isolated fixture verifier live in `scripts/ai-memory/`.
'@
$indexAddendum = @'

Need: continue an IQ4U task across assistants or recover an interrupted session
  → AI/CENTRALIZED-MEMORY.md (P1) → AI/AI-MEMORY-MIGRATION-REPORT.md (P1)
  → central memory context, status and current checkpoint
'@
$readmeAddendum = @'
## AI continuity

For shared tasks, checkpoints, handovers and recovery across assistants, see [`AI/CENTRALIZED-MEMORY.md`](AI/CENTRALIZED-MEMORY.md) and [`AI/AI-MEMORY-MIGRATION-REPORT.md`](AI/AI-MEMORY-MIGRATION-REPORT.md).
'@
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/AI/AI-WORKFLOW.md') $workflowAddendum
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/AI/AI-CHECKLIST.md') $checklistAddendum
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/AI/AI-RULES.md') $rulesAddendum
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/AI/AI-SEARCH.md') $searchAddendum
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/INDEX.md') $indexAddendum
Merge-MarkerBlock (Join-Path $ProjectRoot 'docs/README.md') $readmeAddendum

$kiloConfig = Join-Path $ProjectRoot '.kilo/kilo.jsonc'
if (-not (Test-Path -LiteralPath $kiloConfig -PathType Leaf)) {
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $kiloConfig))
    [IO.File]::WriteAllText($kiloConfig,"{`r`n  `"instructions`": [`".kilo/rules/iq4u-memory.md`"]`r`n}`r`n",(New-Object System.Text.UTF8Encoding($false)))
} else {
    $existingConfig = [IO.File]::ReadAllText($kiloConfig)
    if ($existingConfig -notmatch '(?s)\.kilo/rules/iq4u-memory\.md') {
        Write-Warning "Preserved existing .kilo/kilo.jsonc. Add `.kilo/rules/iq4u-memory.md` to its instructions array to enable Kilo's native rule loading. AGENTS.md remains the shared fallback."
    }
}

$configurationDir = Join-Path $WorkspaceRoot 'SYSTEM/configuration'
[void][IO.Directory]::CreateDirectory($configurationDir)
$monitorConfig = [ordered]@{ projectId=$ProjectId; projectRoot=$ProjectRoot; workspaceRoot=$WorkspaceRoot; taskName='IQ4U AI Memory Monitor'; updatedAtIST=(Get-Date).ToUniversalTime().AddHours(5).AddMinutes(30).ToString('yyyy-MM-ddTHH:mm:ss.fff+05:30') }
[IO.File]::WriteAllText((Join-Path $configurationDir 'monitor.json'),($monitorConfig | ConvertTo-Json -Depth 5),(New-Object System.Text.UTF8Encoding($false)))

if (-not $NoStartup) {
    if (-not (Get-Command Register-ScheduledTask -ErrorAction SilentlyContinue)) { throw 'Windows Task Scheduler cmdlets are unavailable; run the memory monitor manually.' }
    $taskName = 'IQ4U AI Memory Monitor'
    $old = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($old -and $old.Description -notlike 'IQ4U centralized local AI memory*') { throw "A different scheduled task already uses '$taskName'; it was left untouched." }
    # Launch via GUI-subsystem wscript.exe + WScript.Shell.Run(cmd, 0, True) so Task Scheduler
    # never allocates or flashes a visible console window before PowerShell parses -WindowStyle Hidden.
    $wscriptExe = Join-Path $env:SystemRoot 'System32/wscript.exe'
    $args = '//B //NoLogo "{0}" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{1}" monitor -WorkspaceRoot "{2}" -ProjectRoot "{3}" -ProjectId "{4}"' -f $installedLauncher,$installedScript,$WorkspaceRoot,$ProjectRoot,$ProjectId
    $action = New-ScheduledTaskAction -Execute $wscriptExe -Argument $args
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -DontStopOnIdleEnd -Hidden -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'IQ4U centralized local AI memory monitor; user-level, no administrator rights.' -Force | Out-Null
    Start-ScheduledTask -TaskName $taskName

    $watchdogName = 'IQ4U AI Memory Monitor Watchdog'
    $oldWatchdog = Get-ScheduledTask -TaskName $watchdogName -ErrorAction SilentlyContinue
    if ($oldWatchdog -and $oldWatchdog.Description -notlike 'IQ4U centralized local AI memory watchdog*') { throw "A different scheduled task already uses '$watchdogName'; it was left untouched." }
    $watchdogArgs = '//B //NoLogo "{0}" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{1}" -TaskName "{2}"' -f $installedLauncher,$installedWatchdog,$taskName
    $watchdogAction = New-ScheduledTaskAction -Execute $wscriptExe -Argument $watchdogArgs
    $watchdogStart = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $watchdogRecovery = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 2) -RepetitionDuration (New-TimeSpan -Days 3650)
    $watchdogSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -DontStopOnIdleEnd -Hidden -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $watchdogName -Action $watchdogAction -Trigger @($watchdogStart,$watchdogRecovery) -Principal $principal -Settings $watchdogSettings -Description 'IQ4U centralized local AI memory watchdog; user-level recovery check.' -Force | Out-Null
    Start-ScheduledTask -TaskName $watchdogName
}

$report = Join-Path $ProjectRoot 'docs/AI/AI-MEMORY-MIGRATION-REPORT.md'
if (Test-Path -LiteralPath $report -PathType Leaf) {
    $target = Join-Path $WorkspaceRoot "PROJECTS/$ProjectId/diagnostics/AI-MEMORY-MIGRATION-REPORT.md"
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { Copy-Item -LiteralPath $report -Destination $target }
    $bootstrap = Get-Content -LiteralPath $bootstrapMarker -Raw | ConvertFrom-Json
    $startupStatus = if ($NoStartup) { 'Startup task was intentionally skipped for this install.' } else { 'User-level logon task was registered and a start was requested; monitor health still requires a status check.' }
    $installStatus = @"
## Runtime installation status

- Installed (IST): $((Get-Date).ToUniversalTime().AddHours(5).AddMinutes(30).ToString('yyyy-MM-ddTHH:mm:ss.fff+05:30'))
- Canonical project root: ``$ProjectRoot``
- Central memory root: ``$WorkspaceRoot``
- Bootstrap task: ``$($bootstrap.taskId)``; session: ``$($bootstrap.sessionId)``.
- Startup: $startupStatus
- Application deployment and production runtime checks: not performed by this installation.
"@
    Merge-MarkerBlock $report $installStatus
    Merge-MarkerBlock $target $installStatus
}
Write-Output "Project integration installed at $ProjectRoot; central memory is at $WorkspaceRoot."
if ($NoStartup) { Write-Output 'Startup task was not registered (-NoStartup). Run Install-AIMemory.ps1 without -NoStartup to install it.' }
