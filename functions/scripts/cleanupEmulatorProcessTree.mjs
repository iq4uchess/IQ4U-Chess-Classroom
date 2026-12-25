import { spawnSync } from "node:child_process";

// Windows can leave Firebase's Java/Functions children behind after an
// emulators:exec call exits. Only clean a matching Firebase CLI process whose
// direct parent is the wrapper that just launched it.
export function cleanupEmulatorProcessTree(wrapperPid, projectId) {
  if (process.platform !== "win32") return;
  const script = String.raw`
$all = @(Get-CimInstance Win32_Process)
$root = $all | Where-Object {
  $_.ParentProcessId -eq ${Number(wrapperPid)} -and
  $_.Name -eq 'node.exe' -and
  $_.CommandLine -like '*firebase.js emulators:exec*' -and
  $_.CommandLine -like '*--project ${projectId}*'
} | Select-Object -First 1
if ($root) {
  $ids = [System.Collections.Generic.List[int]]::new()
  [void]$ids.Add([int]$root.ProcessId)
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
`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    encoding: "utf8", windowsHide: true, timeout: 15_000
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Firebase emulator process cleanup failed (exit ${result.status}).`);
}
