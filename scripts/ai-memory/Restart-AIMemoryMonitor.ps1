[CmdletBinding()]
param([string]$TaskName = 'IQ4U AI Memory Monitor')

$ErrorActionPreference = 'Stop'
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $task -or -not $task.Settings.Enabled) { exit 0 }
if ($task.State -eq 'Running') { exit 0 }

try {
    Start-ScheduledTask -TaskName $TaskName
} catch {
    $latest = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($latest -and $latest.State -eq 'Running') { exit 0 }
    throw
}
