$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$configPath = if ($env:XIAOAI_LOCAL_CONFIG) { $env:XIAOAI_LOCAL_CONFIG } else { Join-Path $RepoRoot 'config.local.ps1' }
$name = 'DSH-XiaoAi-LX05'
if (Test-Path -LiteralPath $configPath) { . $configPath; if ($script:AutostartName) { $name = $script:AutostartName } }
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) ($name + '.lnk')
if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force; Write-Output "Removed startup shortcut: $lnk" } else { Write-Output "No startup shortcut found: $lnk" }
