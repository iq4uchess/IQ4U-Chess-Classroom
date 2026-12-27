[CmdletBinding()]
param([switch]$KeepFixtures)

$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'ai-memory.ps1'
$installPath = Join-Path $PSScriptRoot 'Install-AIMemory.ps1'
$importPath = Join-Path $PSScriptRoot 'Import-IQ4UHistory.ps1'
$uninstallPath = Join-Path $PSScriptRoot 'Uninstall-AIMemory.ps1'
$powershell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$fixtureRoot = Join-Path $env:TEMP ('iq4u-ai-memory-fixture-' + [guid]::NewGuid().ToString('N'))
$memoryRoot = Join-Path $fixtureRoot 'central'
$projectRoot = Join-Path $fixtureRoot 'project'
$otherProjectRoot = Join-Path $fixtureRoot 'other-project'
$passed = 0
$failed = 0
$failures = New-Object System.Collections.Generic.List[string]

function Assert-True([bool]$Condition,[string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Invoke-Memory([string]$Verb,[string[]]$Arguments) {
    $savedPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $output = @(& $powershell -NoProfile -ExecutionPolicy Bypass -File $scriptPath $Verb @Arguments 2>&1) }
    finally { $ErrorActionPreference = $savedPreference }
    $code = $LASTEXITCODE
    return [pscustomobject]@{ ExitCode=$code; Output=($output -join [Environment]::NewLine) }
}

function Invoke-MemoryUsingRegisteredRoot([string]$Verb) {
    $savedRoot = $env:AI_WORKSPACE_ROOT
    $env:AI_WORKSPACE_ROOT = $memoryRoot
    try {
        $savedPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try { $output = @(& $powershell -NoProfile -ExecutionPolicy Bypass -File $scriptPath $Verb 2>&1) }
        finally { $ErrorActionPreference = $savedPreference }
        return [pscustomobject]@{ ExitCode=$LASTEXITCODE; Output=($output -join [Environment]::NewLine) }
    } finally {
        if ($null -eq $savedRoot) { Remove-Item Env:AI_WORKSPACE_ROOT -ErrorAction SilentlyContinue }
        else { $env:AI_WORKSPACE_ROOT = $savedRoot }
    }
}

function Assert-Scenario([string]$Name,[scriptblock]$Action) {
    try {
        & $Action
        $script:passed++
        Write-Output "PASS $Name"
    } catch {
        $script:failed++
        $script:failures.Add("$Name — $($_.Exception.Message)")
        Write-Output "FAIL $Name — $($_.Exception.Message)"
    }
}

function Get-DailyLog {
    $logs = @(Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/activity-logs') -Filter '*.jsonl' -File -ErrorAction SilentlyContinue)
    if ($logs.Count -eq 0) { return $null }
    return $logs[-1].FullName
}

[void][IO.Directory]::CreateDirectory($projectRoot)
[void][IO.Directory]::CreateDirectory((Join-Path $projectRoot 'docs/AI'))
[void][IO.Directory]::CreateDirectory($otherProjectRoot)
& git -C $projectRoot init | Out-Null
Set-Content -LiteralPath (Join-Path $projectRoot 'AGENTS.md') -Value "# Owner-authored instructions`nKeep this line."

try {
    Assert-Scenario 'PowerShell scripts parse under Windows PowerShell 5.1' {
        foreach ($path in @($scriptPath,$installPath,$importPath,$uninstallPath,(Join-Path $PSScriptRoot 'Restart-AIMemoryMonitor.ps1'))) {
            $tokens=$null; $errors=$null
            [System.Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$errors) | Out-Null
            Assert-True ($errors.Count -eq 0) "$path has $($errors.Count) parse errors."
        }
    }

    Assert-Scenario 'Monitor settings recover failure and avoid duplicate or idle stops' {
        $installer = Get-Content -LiteralPath $installPath -Raw
        $watchdog = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Restart-AIMemoryMonitor.ps1') -Raw
        $uninstall = Get-Content -LiteralPath $uninstallPath -Raw
        Assert-True ($installer.Contains('-MultipleInstances IgnoreNew') -and $installer.Contains('-RestartCount 5') -and $installer.Contains('-StartWhenAvailable') -and $installer.Contains('-DontStopOnIdleEnd') -and $installer.Contains('-DontStopIfGoingOnBatteries') -and $installer.Contains('IQ4U AI Memory Monitor Watchdog') -and $installer.Contains('-RepetitionInterval (New-TimeSpan -Minutes 2)') -and $installer.Contains('Copy-Item -LiteralPath $watchdogSource -Destination $watchdogInstalled -Force')) 'Scheduled monitor/watchdog do not declare expected safe restart and continuity settings.'
        Assert-True ($watchdog.Contains('$task.Settings.Enabled') -and $watchdog.Contains("if (`$task.State -eq 'Running') { exit 0 }") -and $watchdog.Contains('Start-ScheduledTask -TaskName $TaskName') -and $uninstall.Contains('IQ4U AI Memory Monitor Watchdog')) 'Watchdog does not safely recover the primary task or uninstall does not remove both tasks.'
    }

    Assert-Scenario 'Initialize isolated central storage and multiple project roots' {
        $r = Invoke-Memory 'init' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot)
        Assert-True ($r.ExitCode -eq 0) $r.Output
        $r = Invoke-Memory 'init' @('-WorkspaceRoot',$memoryRoot,'-ProjectId','FutureProject','-ProjectRoot',$otherProjectRoot)
        Assert-True ($r.ExitCode -eq 0) $r.Output
        Assert-True (Test-Path (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/project.json')) 'IQ4U project record missing.'
        Assert-True (Test-Path (Join-Path $memoryRoot 'PROJECTS/FutureProject/project.json')) 'Second project record missing.'
        Assert-True (-not (Test-Path (Join-Path $projectRoot 'activity-logs'))) 'Runtime records leaked into the repository.'
    }

    Assert-Scenario 'Omitted project root resolves from central canonical registration' {
        $r = Invoke-MemoryUsingRegisteredRoot 'status'
        Assert-True ($r.ExitCode -eq 0 -and $r.Output.Contains("Registered root: $projectRoot") -and $r.Output.Contains("Opened root: $projectRoot")) "Default root did not come from project.json: $($r.Output)"
        $r = Invoke-Memory 'status' @('-WorkspaceRoot',$memoryRoot,'-ProjectId','FutureProject','-ProjectRoot',$otherProjectRoot)
        Assert-True ($r.ExitCode -eq 0 -and $r.Output.Contains("Registered root: $otherProjectRoot")) 'Explicit alternate registered project was not resolved independently.'
    }

    Assert-Scenario 'Install local rules without overwriting owner instructions' {
        $r = & $powershell -NoProfile -ExecutionPolicy Bypass -File $installPath -ProjectRoot $projectRoot -LegacyProjectRoot $otherProjectRoot -WorkspaceRoot $memoryRoot -NoStartup 2>&1
        Assert-True ($LASTEXITCODE -eq 0) ($r -join [Environment]::NewLine)
        $agents = Get-Content -LiteralPath (Join-Path $projectRoot 'AGENTS.md') -Raw
        Assert-True ($agents.Contains('Owner-authored instructions') -and $agents.Contains('Keep this line.') -and $agents.Contains('IQ4U-AI-MEMORY:START')) 'AGENTS content was overwritten or memory block was not added.'
        foreach ($path in @('GEMINI.md','.github/copilot-instructions.md','.continue/rules/iq4u-memory.md','.agents/rules/iq4u-memory.md','.kilo/rules/iq4u-memory.md')) {
            Assert-True (Test-Path -LiteralPath (Join-Path $projectRoot $path)) "Missing provider rule $path."
        }
        $continueRule = Get-Content -LiteralPath (Join-Path $projectRoot '.continue/rules/iq4u-memory.md') -Raw
        $antigravityRule = Get-Content -LiteralPath (Join-Path $projectRoot '.agents/rules/iq4u-memory.md') -Raw
        Assert-True ($continueRule.StartsWith("---`r`nname: IQ4U shared memory startup") -and $continueRule.Contains('alwaysApply: true')) 'Continue activation frontmatter is missing or not at the file start.'
        Assert-True ($antigravityRule.StartsWith("---`r`ntrigger: always_on") -and $antigravityRule.Contains('IQ4U-AI-MEMORY:START')) 'Antigravity activation frontmatter is missing or not at the file start.'
        $kilo = Get-Content -LiteralPath (Join-Path $projectRoot '.kilo/kilo.jsonc') -Raw | ConvertFrom-Json
        Assert-True ($kilo.instructions -contains '.kilo/rules/iq4u-memory.md') 'Kilo project rule is not registered.'
        Assert-True (Test-Path (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/diagnostics/AI-MEMORY-MIGRATION-REPORT.md')) 'Reviewed history report was not copied.'
        $migrationReport = Get-Content -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/diagnostics/AI-MEMORY-MIGRATION-REPORT.md') -Raw
        Assert-True ($migrationReport.Contains('Runtime installation status') -and $migrationReport.Contains('Startup task was intentionally skipped')) 'Runtime installation outcome was not recorded in diagnostics.'
        $agents = Get-Content -LiteralPath (Join-Path $projectRoot 'AGENTS.md') -Raw
        Assert-True ($agents.Contains($projectRoot) -and $agents.Contains($otherProjectRoot) -and $agents.Contains('do not edit') -and $agents.Contains('Permanent workspace')) 'Assistant instructions omit permanent/recovery workspace protection.'
        Assert-True (Test-Path -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/HISTORY-STATUS.md')) 'Historical status index was not generated.'
        foreach ($path in @('docs/AI/AI-SEARCH.md','docs/INDEX.md')) {
            $text = Get-Content -LiteralPath (Join-Path $projectRoot $path) -Raw
            Assert-True ($text.Contains('IQ4U-AI-MEMORY:START') -and $text.Contains('CENTRALIZED-MEMORY.md')) "Navigation integration is missing from $path."
        }
        $utf8 = New-Object Text.UTF8Encoding($false)
        $trackerPath = Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/TASK-TRACKER.md'
        $trackerText = [IO.File]::ReadAllText($trackerPath,$utf8).Replace('tasks/*.json',([string][char]9 + 'asks/*.json'))
        [IO.File]::WriteAllText($trackerPath,$trackerText,$utf8)
        $dependencyPath = Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/DEPENDENCY-MAP.md'
        $dependencyText = [IO.File]::ReadAllText($dependencyPath,$utf8).Replace('firebase/SCHEMA.md',([string][char]12 + 'irebase/SCHEMA.md')).Replace('tests/REGRESSION-REGISTRY.md',([string][char]9 + 'ests/REGRESSION-REGISTRY.md'))
        [IO.File]::WriteAllText($dependencyPath,$dependencyText,$utf8)
        $r = & $powershell -NoProfile -ExecutionPolicy Bypass -File $installPath -ProjectRoot $projectRoot -LegacyProjectRoot $otherProjectRoot -WorkspaceRoot $memoryRoot -NoStartup 2>&1
        Assert-True ($LASTEXITCODE -eq 0) ($r -join [Environment]::NewLine)
        $agents = Get-Content -LiteralPath (Join-Path $projectRoot 'AGENTS.md') -Raw
        Assert-True ([regex]::Matches($agents,'IQ4U-AI-MEMORY:START').Count -eq 1) 'Repeated install duplicated the managed rule block.'
        foreach ($path in @($trackerPath,$dependencyPath)) {
            $text = [IO.File]::ReadAllText($path,$utf8)
            Assert-True ($text.IndexOf([char]9) -lt 0 -and $text.IndexOf([char]12) -lt 0) "Installer did not repair generated text in $path."
        }
    }

    Assert-Scenario 'Generated memory Markdown has no PowerShell escape control characters' {
        foreach ($name in @('CURRENT-TASK.md','TASK-TRACKER.md','DEPENDENCY-MAP.md')) {
            $text = [IO.File]::ReadAllText((Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/$name"),(New-Object Text.UTF8Encoding($false)))
            Assert-True ($text.IndexOf([char]9) -lt 0 -and $text.IndexOf([char]12) -lt 0) "Generated $name contains a tab or form-feed control character."
        }
    }

    $task = Invoke-Memory 'task-new' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-Title','Fixture continuity test café','-Summary','Temporary test requirement')
    Assert-True ($task.ExitCode -eq 0) $task.Output
    $taskId = $task.Output.Trim().Split([Environment]::NewLine)[-1]

    Assert-Scenario 'Wrong workspace is warned and mutation is blocked' {
        $status = Invoke-Memory 'status' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$otherProjectRoot)
        Assert-True ($status.ExitCode -eq 0 -and $status.Output.Contains('Registered root:') -and $status.Output.Contains($projectRoot)) 'Read-only status did not identify the canonical workspace.'
        $blocked = Invoke-Memory 'task-new' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$otherProjectRoot,'-Title','Must not be created')
        Assert-True ($blocked.ExitCode -ne 0 -and $blocked.Output.Contains('WORKSPACE GUARD')) "Mutation was not blocked: $($blocked.Output)"
        $allTasks = @(Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/tasks') -Filter '*.json' -File)
        Assert-True (-not (($allTasks | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json | Select-Object -ExpandProperty title }) -contains 'Must not be created')) 'Wrong-workspace task was created.'
    }

    Assert-Scenario 'Historical classifications are indexed outside the active queue' {
        $history = Get-Content -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/HISTORY-STATUS.md') -Raw
        foreach ($classification in @('Current','Completed','Pending','Deferred','Superseded','Unverified')) { Assert-True ($history.Contains("| $classification |")) "Missing $classification classification." }
        Assert-True ($history.Contains('not the current queue') -and $history.Contains('CURRENT-STATE.md')) 'Historical pending items are not clearly separated from actionable state.'
    }

    Assert-Scenario 'AI A registers ownership and captures a checkpoint' {
        $start = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-Assistant','Codex','-Summary','Temporary test requirement')
        Assert-True ($start.ExitCode -eq 0) $start.Output
        $script:sessionA = $start.Output.Trim().Split([Environment]::NewLine)[-1]
        $context = Invoke-Memory 'context' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot)
        Assert-True ($context.ExitCode -eq 0 -and $context.Output.Contains('café')) 'Context output did not preserve UTF-8 task text.'
        Set-Content -LiteralPath (Join-Path $projectRoot 'fixture-work.txt') -Value 'simulated assistant change'
        $cp = Invoke-Memory 'checkpoint' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-SessionId',$sessionA,'-Completed','Created isolated fixture file','-Remaining','Record test outcome','-TestEvidence','Fixture test started','-NextAction','Simulate a test failure and interruption')
        Assert-True ($cp.ExitCode -eq 0) $cp.Output
        $latest = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/checkpoints/$taskId/latest.json") -Raw | ConvertFrom-Json
        Assert-True ($latest.filesChanged -contains 'fixture-work.txt') 'Checkpoint omitted changed path.'
    }

    Assert-Scenario 'A second assistant receives a conflict warning for a fresh owner' {
        $conflict = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-Assistant','Kilo')
        Assert-True ($conflict.ExitCode -ne 0 -and $conflict.Output.Contains('owned by Codex')) "Fresh task owner did not block a second session. exit=$($conflict.ExitCode); $($conflict.Output)"
    }

    Assert-Scenario 'An active session cannot claim a file after losing task ownership' {
        $orphanTaskResult = Invoke-Memory 'task-new' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-Title','Orphaned session fixture task')
        Assert-True ($orphanTaskResult.ExitCode -eq 0) $orphanTaskResult.Output
        $orphanTask = $orphanTaskResult.Output.Trim().Split([Environment]::NewLine)[-1]
        $orphanStart = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$orphanTask,'-Assistant','Copilot')
        Assert-True ($orphanStart.ExitCode -eq 0) $orphanStart.Output
        $orphanSession = $orphanStart.Output.Trim().Split([Environment]::NewLine)[-1]
        $taskLockPath = Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/locks/$orphanTask.json"
        $originalLock = Get-Content -LiteralPath $taskLockPath -Raw
        try {
            $lockDoc = $originalLock | ConvertFrom-Json
            $lockDoc.sessionId = $sessionA
            Set-Content -LiteralPath $taskLockPath -Value ($lockDoc | ConvertTo-Json -Depth 6) -Encoding UTF8
            $claim = Invoke-Memory 'claim-file' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$orphanTask,'-SessionId',$orphanSession,'-RelativePath','orphaned-session.js')
            Assert-True ($claim.ExitCode -ne 0 -and $claim.Output.Contains('does not own task')) "A session without the current task lock claimed a file: $($claim.Output)"
        } finally {
            [IO.File]::WriteAllText($taskLockPath,$originalLock,(New-Object Text.UTF8Encoding($false)))
            $endOrphan = Invoke-Memory 'session-end' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$orphanSession,'-State','BLOCKED')
            Assert-True ($endOrphan.ExitCode -eq 0) $endOrphan.Output
        }
    }

    Assert-Scenario 'Independent tasks cannot claim the same file concurrently' {
        $claimA = Invoke-Memory 'claim-file' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-SessionId',$sessionA,'-RelativePath','shared-fixture.js')
        Assert-True ($claimA.ExitCode -eq 0) $claimA.Output
        $taskBResult = Invoke-Memory 'task-new' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-Title','Independent overlapping fixture task')
        Assert-True ($taskBResult.ExitCode -eq 0) $taskBResult.Output
        $taskB = $taskBResult.Output.Trim().Split([Environment]::NewLine)[-1]
        $startB = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskB,'-Assistant','Kilo')
        Assert-True ($startB.ExitCode -eq 0) $startB.Output
        $script:sessionFileB = $startB.Output.Trim().Split([Environment]::NewLine)[-1]
        $conflict = Invoke-Memory 'claim-file' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskB,'-SessionId',$sessionFileB,'-RelativePath','shared-fixture.js')
        Assert-True ($conflict.ExitCode -ne 0 -and $conflict.Output.Contains('owned by Codex')) "File conflict was not detected. exit=$($conflict.ExitCode); $($conflict.Output)"
        $release = Invoke-Memory 'release-file' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-SessionId',$sessionA,'-RelativePath','shared-fixture.js')
        Assert-True ($release.ExitCode -eq 0) $release.Output
        $endB = Invoke-Memory 'session-end' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$sessionFileB,'-State','BLOCKED')
        Assert-True ($endB.ExitCode -eq 0) $endB.Output
    }

    Assert-Scenario 'Observed test failure logs label and exit status without arguments' {
        $failCommand = Join-Path $fixtureRoot 'fail.cmd'
        [IO.File]::WriteAllText($failCommand,"@exit /b 7`r`n",[Text.Encoding]::ASCII)
        $r = Invoke-Memory 'run' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-SessionId',$sessionA,'-Label','fixture-failure','-Executable',$failCommand)
        Assert-True ($r.ExitCode -eq 7) "Expected fixture command exit 7, got $($r.ExitCode): $($r.Output)"
        $log = Get-Content -LiteralPath (Get-DailyLog) -Raw
        Assert-True ($log.Contains('fixture-failure') -and $log.Contains('"exitCode":7')) 'Test result was not logged.'
        Assert-True (-not $log.Contains('exit 7')) 'Command arguments were stored.'
        $taskState = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/tasks/$taskId.json") -Raw | ConvertFrom-Json
        Assert-True ($taskState.latestFailure -match 'fixture-failure.*exit code 7') 'Latest failure was not carried into active handover state.'
    }

    Assert-Scenario 'Stale ownership becomes interrupted and AI B can claim safely' {
        $sessionPath = Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/sessions/$sessionA.json"
        $sessionDoc = Get-Content -LiteralPath $sessionPath -Raw | ConvertFrom-Json
        $stale = [DateTimeOffset]::Now.AddMinutes(-4).ToString('yyyy-MM-ddTHH:mm:ss.fffzzz')
        $sessionDoc.lastHeartbeatAtIST = $stale
        Set-Content -LiteralPath $sessionPath -Value ($sessionDoc | ConvertTo-Json -Depth 8)
        $lockPath = Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/locks/$taskId.json"
        $lockDoc = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
        $lockDoc.heartbeatAtIST = $stale
        Set-Content -LiteralPath $lockPath -Value ($lockDoc | ConvertTo-Json -Depth 6)
        $start = Invoke-Memory 'resume-task' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-Assistant','Kilo')
        Assert-True ($start.ExitCode -eq 0) $start.Output
        $script:sessionB = $start.Output.Trim().Split([Environment]::NewLine)[-1]
        $old = Get-Content -LiteralPath $sessionPath -Raw | ConvertFrom-Json
        Assert-True ($old.status -eq 'INTERRUPTED') 'Previous session was not marked interrupted.'
        $taskDoc = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/tasks/$taskId.json") -Raw | ConvertFrom-Json
        Assert-True ($taskDoc.ownerSessionId -eq $sessionB -and $taskDoc.state -eq 'IN_PROGRESS') 'New assistant did not take task ownership.'
    }

    Assert-Scenario 'AI B reads shared context and AI C can verify without repeating work' {
        $ctx = Invoke-Memory 'context' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot)
        Assert-True ($ctx.ExitCode -eq 0 -and $ctx.Output.Contains('Temporary test requirement') -and $ctx.Output.Contains('Fixture test started')) 'AI B did not receive the active task and its task-specific checkpoint.'
        $state = Invoke-Memory 'task-state' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-State','VERIFIED','-Completed','Fixture milestones passed','-Remaining','None','-TestEvidence','Simulated A/B ownership and recovery')
        Assert-True ($state.ExitCode -eq 0) $state.Output
        $end = Invoke-Memory 'session-end' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$sessionB,'-State','VERIFIED','-Summary','Fixture handover')
        Assert-True ($end.ExitCode -eq 0) $end.Output
        $c = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$taskId,'-Assistant','Copilot')
        Assert-True ($c.ExitCode -eq 0) $c.Output
        $script:sessionC = $c.Output.Trim().Split([Environment]::NewLine)[-1]
        $latest = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/checkpoints/$taskId/latest.json") -Raw | ConvertFrom-Json
        Assert-True ($latest.testEvidence -match 'Simulated|Fixture') 'Verification evidence is missing.'
        $done = Invoke-Memory 'session-end' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$sessionC,'-State','COMPLETED','-Summary','AI C verified the existing result')
        Assert-True ($done.ExitCode -eq 0) $done.Output
    }

    Assert-Scenario 'Sensitive path content is excluded from automatic activity records' {
        $attributionTask = Invoke-Memory 'task-new' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-Title','Automatic attribution fixture')
        Assert-True ($attributionTask.ExitCode -eq 0) $attributionTask.Output
        $script:attributionTaskId = $attributionTask.Output.Trim().Split([Environment]::NewLine)[-1]
        $attributionStart = Invoke-Memory 'session-start' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$attributionTaskId,'-Assistant','Continue')
        Assert-True ($attributionStart.ExitCode -eq 0) $attributionStart.Output
        $script:attributionSessionId = $attributionStart.Output.Trim().Split([Environment]::NewLine)[-1]
        $claim = Invoke-Memory 'claim-file' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$attributionSessionId,'-RelativePath','attributed-file.txt')
        Assert-True ($claim.ExitCode -eq 0) $claim.Output
        $manual = Invoke-Memory 'checkpoint' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-TaskId',$attributionTaskId,'-SessionId',$attributionSessionId,'-Completed','Manual checkpoint before monitor','-Remaining','Observe metadata','-NextAction','Inspect monitor attribution')
        Assert-True ($manual.ExitCode -eq 0) $manual.Output
        $manualCheckpointId = (Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/checkpoints/$attributionTaskId/latest.json") -Raw | ConvertFrom-Json).checkpointId
        $monitorFixtureId = 'MON-F17E4C1050'
        $monitorFixture = [ordered]@{sessionId=$monitorFixtureId;projectId='IQ4U-Chess-Classroom';taskId=$null;assistant='System Monitor';processId=$PID;status='ACTIVE';startedAtIST=(Get-Date).ToString('o');lastHeartbeatAtIST=(Get-Date).ToString('o')}
        $monitorSessionPath = Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/sessions/$monitorFixtureId.json"
        [IO.File]::WriteAllText($monitorSessionPath,($monitorFixture | ConvertTo-Json -Depth 5),(New-Object Text.UTF8Encoding($false)))
        $monitorEnd = Invoke-Memory 'session-end' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot,'-SessionId',$monitorFixtureId,'-State','INTERRUPTED','-Summary','Fixture taskless monitor shutdown')
        Assert-True ($monitorEnd.ExitCode -eq 0) $monitorEnd.Output
        $projectCheckpointAfterMonitorEnd = Get-Content -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/checkpoints/latest.json') -Raw | ConvertFrom-Json
        Assert-True ($projectCheckpointAfterMonitorEnd.checkpointId -eq $manualCheckpointId) 'Taskless monitor shutdown replaced the latest meaningful project checkpoint.'
        $monitorArgs = '-NoProfile -ExecutionPolicy Bypass -File "{0}" monitor -WorkspaceRoot "{1}" -ProjectRoot "{2}"' -f $scriptPath,$memoryRoot,$projectRoot
        $stdout = Join-Path $fixtureRoot 'monitor-out.txt'; $stderr = Join-Path $fixtureRoot 'monitor-err.txt'
        $proc = Start-Process -FilePath $powershell -ArgumentList $monitorArgs -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        try {
            Start-Sleep -Seconds 2
            Set-Content -LiteralPath (Join-Path $projectRoot 'observed-file.txt') -Value 'ordinary fixture content'
            Set-Content -LiteralPath (Join-Path $projectRoot 'attributed-file.txt') -Value 'claimed fixture content'
            Set-Content -LiteralPath (Join-Path $projectRoot '.env') -Value 'canary-secret-value'
            $deadline = (Get-Date).AddSeconds(38)
            do {
                Start-Sleep -Seconds 1
                $logPath = Get-DailyLog
                $raw = if ($logPath) { Get-Content -LiteralPath $logPath -Raw } else { '' }
            } while ((-not $raw.Contains('observed-file.txt') -or -not $raw.Contains('attributed-file.txt') -or -not $raw.Contains('monitor-started')) -and (Get-Date) -lt $deadline)
            Assert-True ($raw.Contains('observed-file.txt')) "FileSystemWatcher did not record a file event. Monitor error: $(Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue)"
            Assert-True (-not $raw.Contains('.env') -and -not $raw.Contains('canary-secret-value')) 'Sensitive fixture path or contents leaked.'
            $attributedEvent = @($raw -split "`r?`n" | Where-Object { $_.Contains('attributed-file.txt') } | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.kind -eq 'file-observed' })[-1]
            Assert-True ($attributedEvent.assistant -eq 'Continue' -and $attributedEvent.sessionId -eq $attributionSessionId -and $attributedEvent.taskId -eq $attributionTaskId -and $attributedEvent.attributionMethod -eq 'active-task-and-file-claim') 'Registered file claim was not attributed accurately.'
            $unknownEvent = @($raw -split "`r?`n" | Where-Object { $_.Contains('observed-file.txt') } | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.kind -eq 'file-observed' })[-1]
            Assert-True ($unknownEvent.assistant -eq 'Unknown' -and -not $unknownEvent.sessionId -and $unknownEvent.attributionMethod -eq 'unknown-unclaimed-path') 'Unclaimed event identity was guessed.'
            $automaticTaskLatest = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/checkpoints/$attributionTaskId/automatic-latest.json") -Raw | ConvertFrom-Json
            Assert-True ($automaticTaskLatest.automatic -eq $true -and $automaticTaskLatest.sessionId -eq $attributionSessionId) 'Attributed automatic checkpoint was not saved separately.'
            $latest = Get-Content -LiteralPath (Join-Path $memoryRoot "PROJECTS/IQ4U-Chess-Classroom/checkpoints/$attributionTaskId/latest.json") -Raw | ConvertFrom-Json
            Assert-True ($latest.checkpointId -eq $manualCheckpointId) 'Automatic monitor checkpoint obscured the latest meaningful manual checkpoint.'
            Assert-True ($automaticTaskLatest.automatic -eq $true) '30-second attributed automatic checkpoint did not run.'
        } finally {
            if (-not $proc.HasExited) { $proc.Kill(); [void]$proc.WaitForExit(5000) }
        }
        $before = @(Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/sessions') -Filter 'MON-*.json' -File).Count
        $proc2 = Start-Process -FilePath $powershell -ArgumentList $monitorArgs -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        try { Start-Sleep -Seconds 2 } finally { if (-not $proc2.HasExited) { $proc2.Kill(); [void]$proc2.WaitForExit(5000) } }
        $after = @(Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/sessions') -Filter 'MON-*.json' -File).Count
        Assert-True ($after -gt $before) 'Monitor restart did not preserve prior history and create a new session.'
        Assert-True (Test-Path -LiteralPath $logPath) 'Daily history disappeared after restart.'
    }

    Assert-Scenario 'Installer exposes a reversible user-level startup registration path' {
        $text = Get-Content -LiteralPath $installPath -Raw
        Assert-True ($text.Contains('New-ScheduledTaskTrigger -AtLogOn') -and $text.Contains('-RunLevel Limited')) 'User-level logon startup task is not configured.'
        $uninstall = Get-Content -LiteralPath $uninstallPath -Raw
        Assert-True ($uninstall.Contains('Unregister-ScheduledTask') -and $uninstall.Contains('Central memory records')) 'Uninstall does not preserve memory records.'
        $config = Get-Content -LiteralPath (Join-Path $memoryRoot 'SYSTEM/configuration/config.json') -Raw | ConvertFrom-Json
        Assert-True ($config.autoDeleteHistory -eq $false -and $config.heartbeatSeconds -eq 30) 'Storage policy or heartbeat config is incorrect.'
    }

    Assert-Scenario 'Project histories remain isolated and application tree is unchanged by memory output' {
        $a = Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/IQ4U-Chess-Classroom/tasks') -Filter '*.json' -File
        $b = Get-ChildItem -LiteralPath (Join-Path $memoryRoot 'PROJECTS/FutureProject/tasks') -Filter '*.json' -File
        Assert-True ($a.Count -gt 0 -and $b.Count -eq 0) 'Project task histories were mixed.'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'activity-logs'))) 'Activity logs were written into the project tree.'
    }

    Assert-Scenario 'Explicit status reports the current dirty working tree' {
        $status = Invoke-Memory 'status' @('-WorkspaceRoot',$memoryRoot,'-ProjectRoot',$projectRoot)
        Assert-True ($status.ExitCode -eq 0 -and $status.Output -match 'dirty-paths=[1-9][0-9]*') "Explicit status did not capture dirty paths: $($status.Output)"
    }
} finally {
    Write-Output "RESULT: $passed passed; $failed failed."
    foreach ($failure in $failures) { Write-Output "FAILURE: $failure" }
    if (-not $KeepFixtures -and $failed -eq 0 -and (Test-Path -LiteralPath $fixtureRoot)) {
        $resolved = [IO.Path]::GetFullPath($fixtureRoot)
        $tempPrefix = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
        if ($resolved.StartsWith($tempPrefix,[StringComparison]::OrdinalIgnoreCase)) { Remove-Item -LiteralPath $resolved -Recurse -Force }
    } else {
        Write-Output "Fixture retained for inspection: $fixtureRoot"
    }
}
if ($failed -gt 0) { exit 1 }
