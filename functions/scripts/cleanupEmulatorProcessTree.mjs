import { spawnSync } from "node:child_process";

// Windows can leave Firebase's Java/Functions/Vite children behind after an
// emulators:exec or emulators:start call exits. Only clean matching child
// process trees whose direct parent is the wrapper that just launched them.
export function cleanupEmulatorProcessTree(wrapperPid, projectId) {
  if (process.platform !== "win32") return;
  const script = String.raw`
$all = @(Get-CimInstance Win32_Process)
$roots = @($all | Where-Object {
  $_.ParentProcessId -eq ${Number(wrapperPid)} -and
  $_.Name -eq 'node.exe' -and (
    ($_.CommandLine -like '*firebase.js*emulators:exec*' -and $_.CommandLine -like '*--project*${projectId}*') -or
    ($_.CommandLine -like '*firebase.js*emulators:start*' -and $_.CommandLine -like '*--project*${projectId}*') -or
    ($_.CommandLine -like '*run-playwright-emulator-runner.mjs*') -or
    ($_.CommandLine -like '*@playwright*test*cli.js*')
  )
})
if ($roots.Count -gt 0) {
  $ids = [System.Collections.Generic.List[int]]::new()
  foreach ($r in $roots) {
    if (-not $ids.Contains([int]$r.ProcessId)) { [void]$ids.Add([int]$r.ProcessId) }
  }
  do {
    $added = $false
    foreach ($proc in $all) {
      if ($ids.Contains([int]$proc.ParentProcessId) -and -not $ids.Contains([int]$proc.ProcessId)) {
        [void]$ids.Add([int]$proc.ProcessId)
        $added = $true
      }
    }
  } while ($added)
  for ($i = $ids.Count - 1; $i -ge 0; $i--) {
    Stop-Process -Id $ids[$i] -Force -ErrorAction SilentlyContinue
  }
}
$orphanVite = @($all | Where-Object {
  $_.Name -eq 'node.exe' -and
  $_.CommandLine -like '*vite.js --host 127.0.0.1 --port 5174 --strictPort*'
})
foreach ($v in $orphanVite) {
  Stop-Process -Id $v.ProcessId -Force -ErrorAction SilentlyContinue
}
`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    encoding: "utf8", windowsHide: true, timeout: 15_000
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Firebase emulator process cleanup failed (exit ${result.status}).`);
}
