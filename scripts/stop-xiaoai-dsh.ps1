$ErrorActionPreference = 'Stop'
# Stop xiaogpt first, then the gateway. PIDs are scoped to this repository's state/ directory.
$RepoRoot = Split-Path -Parent $PSScriptRoot
$state = Join-Path $RepoRoot 'state'
$gatewayEntry = Join-Path $RepoRoot 'gateway.mjs'
$entries = @(
    @{ File = (Join-Path $state 'xiaogpt.pid'); Label = 'xiaogpt'; Pattern = '*xiaogpt*config.yaml*' },
    @{ File = (Join-Path $state 'gateway.pid'); Label = 'DSH voice gateway'; Pattern = "*$gatewayEntry*" }
)
foreach ($entry in $entries) {
    if (-not (Test-Path -LiteralPath $entry.File)) { Write-Output "$($entry.Label) is not running (no PID file)."; continue }
    $procId = 0
    [void][int]::TryParse((Get-Content -LiteralPath $entry.File -Raw -ErrorAction SilentlyContinue).Trim(), [ref]$procId)
    if ($procId -gt 0) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
        if ($p -and $p.CommandLine -like $entry.Pattern) {
            & taskkill.exe /PID $procId /T /F | Out-Null
            Write-Output "Stopped $($entry.Label) process tree (PID $procId)."
        } else {
            Write-Output "$($entry.Label) PID file was stale; no matching process to stop."
        }
    }
    Remove-Item -LiteralPath $entry.File -Force -ErrorAction SilentlyContinue
}
