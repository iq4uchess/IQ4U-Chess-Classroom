$pass = 0
$fail = 0
for ($i = 1; $i -le 99; $i++) {
    Write-Host "=== Run $i of 99 ==="
    $output = npx playwright test tests/bugs/undo-next-move-sync.spec.js --config=playwright.bugs.config.js --timeout=180000 2>&1 | Out-String
    if ($LASTEXITCODE -eq 0) {
        $pass++
        Write-Host "PASS"
    } else {
        $fail++
        Write-Host "FAIL"
        $resultDir = Get-ChildItem "test-results" -Directory | Where-Object { $_.Name -like "*undo-next-move-sync*" } | Select-Object -First 1
        if ($resultDir) {
            $destDir = "test-results-preserved\failure-run-$i"
            if (Test-Path $destDir) { Remove-Item $destDir -Recurse -Force }
            Copy-Item $resultDir.FullName $destDir -Recurse -Force
        }
    }
    Write-Host "Tally: Pass=$pass Fail=$fail"
}
Write-Host "=== FINAL ==="
Write-Host "Pass: $pass"
Write-Host "Fail: $fail"
