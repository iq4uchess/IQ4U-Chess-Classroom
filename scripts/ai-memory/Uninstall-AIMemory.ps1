[CmdletBinding()]
param([string]$TaskName = 'IQ4U AI Memory Monitor')

$ErrorActionPreference = 'Stop'
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $task) {
    Write-Output 'No installed IQ4U memory startup task was found. Stored records were not changed.'
    exit 0
}
if ($task.Description -notlike 'IQ4U centralized local AI memory*') {
    throw "Task '$TaskName' is not identified as the IQ4U memory service; it was left untouched."
}
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
if ($TaskName -eq 'IQ4U AI Memory Monitor') {
    $watchdog = Get-ScheduledTask -TaskName 'IQ4U AI Memory Monitor Watchdog' -ErrorAction SilentlyContinue
    if ($watchdog -and $watchdog.Description -like 'IQ4U centralized local AI memory watchdog*') {
        Stop-ScheduledTask -TaskName 'IQ4U AI Memory Monitor Watchdog' -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName 'IQ4U AI Memory Monitor Watchdog' -Confirm:$false
    }
}
Write-Output 'The user-level startup task was removed. Central memory records and installed scripts were preserved.'
