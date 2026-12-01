$ErrorActionPreference = "Stop"

# Windows mirror of verify.sh. Replace or extend with project-specific checks.

if (-not (Get-Command rg -ErrorAction SilentlyContinue)) {
    Write-Output "verify failed: ripgrep (rg) not installed; gate cannot run its checks"
    exit 4
}

$markerHits = @(rg -n "TODO_VERIFY_FAIL" . -g '!loop/guardrails/verify.*' 2>$null)
$markerStatus = $LASTEXITCODE
if ($markerStatus -gt 1) {
    Write-Output "verify failed: ripgrep could not scan for failure markers (exit $markerStatus)"
    exit 4
}
if ($markerHits.Count -gt 0) {
    Write-Output "verify failed: TODO_VERIFY_FAIL marker present"
    exit 4
}

foreach ($skillName in @("i-have-adhd", "dialectic", "hegelian-dialectic", "multi-angle-swarm-analysis")) {
    $skillFile = "loop/skills/$skillName/SKILL.md"
    if (-not (Test-Path -LiteralPath $skillFile -PathType Leaf)) {
        Write-Output "verify failed: missing bundled skill $skillFile"
        exit 4
    }
    rg -q "^name: $skillName`$" $skillFile
    if ($LASTEXITCODE -ne 0) {
        Write-Output "verify failed: $skillFile does not declare its directory name"
        exit 4
    }
}
foreach ($licensePath in @("loop/skills/i-have-adhd/LICENSE", "loop/skills/multi-angle-swarm-analysis/LICENSE")) {
    if (-not (Test-Path -LiteralPath $licensePath -PathType Leaf)) {
        Write-Output "verify failed: bundled skill is missing third-party notice $licensePath"
        exit 4
    }
}

Write-Output "verify passed: bundled runtime integrity present; no project-specific checks configured"
exit 0
