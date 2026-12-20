$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$state = Join-Path $RepoRoot 'state'
$gatewayEntry = Join-Path $RepoRoot 'gateway.mjs'
$configPath = if ($env:XIAOAI_LOCAL_CONFIG) { $env:XIAOAI_LOCAL_CONFIG } else { Join-Path $RepoRoot 'config.local.ps1' }
$Port = 18765
if (Test-Path -LiteralPath $configPath) { . $configPath; if ($script:Port) { $Port = $script:Port } }

function Get-OwnedPid([string]$pidFile, [string]$pattern) {
    if (-not (Test-Path -LiteralPath $pidFile)) { return $null }
    $procId = 0
    [void][int]::TryParse((Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue).Trim(), [ref]$procId)
    if ($procId -le 0) { return $null }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if ($p -and $p.CommandLine -like $pattern) { return [pscustomobject]@{ pid = $procId; workingSetMB = [math]::Round($p.WorkingSetSize / 1MB, 1) } }
    return $null
}
$gateway = Get-OwnedPid (Join-Path $state 'gateway.pid') "*$gatewayEntry*"
$xiaogpt = Get-OwnedPid (Join-Path $state 'xiaogpt.pid') '*xiaogpt*config.yaml*'
$health = $null
try { $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 } catch { }
$delivery = $null
if ($health) { $delivery = $health | Select-Object ok, connected, sessionConfigured, busy }
[pscustomobject]@{ gatewayProcess = $gateway; xiaogptProcess = $xiaogpt; gatewayHttp = $delivery } | ConvertTo-Json -Depth 5
