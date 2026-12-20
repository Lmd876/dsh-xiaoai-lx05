$ErrorActionPreference = 'Stop'
# Start or verify the XiaoAi -> DSH stack. All paths come from config.local.ps1
# (copy config.example.ps1 and edit it) or environment variables.
$RepoRoot = Split-Path -Parent $PSScriptRoot
$configPath = if ($env:XIAOAI_LOCAL_CONFIG) { $env:XIAOAI_LOCAL_CONFIG } else { Join-Path $RepoRoot 'config.local.ps1' }
if (-not (Test-Path -LiteralPath $configPath)) { throw "Missing $configPath. Copy scripts\config.example.ps1 to config.local.ps1 and edit the paths." }
. $configPath

if (-not $NodeExe) { $NodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source }
if (-not $NodeExe) { throw 'Node.js >= 22 not found; set $NodeExe in config.local.ps1.' }
if (-not $Port) { $Port = 18765 }
if (-not $DshHome) { $DshHome = Join-Path $HOME '.dsh' }
$state = Join-Path $RepoRoot 'state'
$gatewayEntry = Join-Path $RepoRoot 'gateway.mjs'
$gatewayMem = Join-Path $RepoRoot 'memory_mcp.mjs'
$venvPy = Join-Path $XiaoGptDir '.venv\Scripts\python.exe'
$xiaoConfig = Join-Path $XiaoGptDir 'config.yaml'
$gwPidFile = Join-Path $state 'gateway.pid'
$xgPidFile = Join-Path $state 'xiaogpt.pid'

foreach ($required in @($NodeExe, $venvPy, $gatewayEntry, $gatewayMem, $DshExe, $DshBin, $xiaoConfig)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required file not found: $required" }
}
New-Item -ItemType Directory -Path $state -Force | Out-Null

function Get-OwnedProcess([string]$pidFile, [string]$pattern) {
    if (-not (Test-Path -LiteralPath $pidFile)) { return $null }
    $procId = 0
    [void][int]::TryParse((Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue).Trim(), [ref]$procId)
    if ($procId -le 0) { return $null }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if ($p -and $p.CommandLine -like $pattern) { return $p }
    return $null
}

# --- gateway ---
$gw = Get-OwnedProcess $gwPidFile "*$gatewayEntry*"
if (-not $gw) {
    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) { throw "Port $Port is already in use; stop the existing process or change `$Port in config.local.ps1." }
    $env:XIAOAI_VOICE_WORKSPACE = $Workspace
    $env:XIAOAI_DSH_EXE = $DshExe
    $env:XIAOAI_DSH_BIN = $DshBin
    $env:XIAOAI_VOICE_PORT = [string]$Port
    $env:XIAOAI_VOICE_REASONING = [string]$Reasoning
    $env:DSH_HOME = $DshHome
    $p = Start-Process -FilePath $NodeExe -ArgumentList @($gatewayEntry) -WorkingDirectory $RepoRoot `
        -RedirectStandardOutput (Join-Path $state 'gateway.out.log') -RedirectStandardError (Join-Path $state 'gateway.err.log') `
        -PassThru -WindowStyle Hidden
    Set-Content -LiteralPath $gwPidFile -Value $p.Id -Encoding ASCII
}

$healthy = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $h = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2
        if ($h.ok -and $h.service -eq 'dsh-xiaoai-voice-gateway') { $healthy = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 500
}
if (-not $healthy) { throw "DSH voice gateway did not become healthy on 127.0.0.1:$Port." }

# --- xiaogpt ---
$xg = Get-OwnedProcess $xgPidFile "*xiaogpt*$xiaoConfig*"
if (-not $xg) {
    $secretFile = Join-Path $state 'gateway-secret.json'
    if (-not (Test-Path -LiteralPath $secretFile)) { throw "Gateway secret not found: $secretFile" }
    $secret = Get-Content -Raw -Encoding UTF8 $secretFile | ConvertFrom-Json
    if (-not $secret.token) { throw 'Gateway secret is empty.' }
    $env:OPENAI_API_KEY = [string]$secret.token
    $env:PYTHONUTF8 = '1'
    $env:PYTHONIOENCODING = 'utf-8'
    $env:PYTHONUNBUFFERED = '1'
    $p = Start-Process -FilePath $venvPy -ArgumentList @('-m', 'xiaogpt', '--config', $xiaoConfig) `
        -WorkingDirectory $XiaoGptDir -RedirectStandardOutput (Join-Path $state 'xiaogpt.out.log') -RedirectStandardError (Join-Path $state 'xiaogpt.err.log') `
        -PassThru -WindowStyle Hidden
    Set-Content -LiteralPath $xgPidFile -Value $p.Id -Encoding ASCII
    Start-Sleep -Seconds 2
    $check = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.Id)" -ErrorAction SilentlyContinue
    if (-not $check) { throw 'xiaogpt exited during startup; inspect state\xiaogpt.err.log.' }
}

Write-Output "XiaoAi -> DSH stack is running. Gateway: http://127.0.0.1:$Port"
