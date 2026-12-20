$ErrorActionPreference = 'Stop'
# Create a Startup-folder shortcut for the current user. No administrator rights needed.
$RepoRoot = Split-Path -Parent $PSScriptRoot
$configPath = if ($env:XIAOAI_LOCAL_CONFIG) { $env:XIAOAI_LOCAL_CONFIG } else { Join-Path $RepoRoot 'config.local.ps1' }
$name = 'DSH-XiaoAi-LX05'
if (Test-Path -LiteralPath $configPath) { . $configPath; if ($script:AutostartName) { $name = $script:AutostartName } }
$vbs = Join-Path $PSScriptRoot 'start-xiaoai-dsh.vbs'
$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup ($name + '.lnk')
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnk)
$shortcut.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$shortcut.Arguments = '"' + $vbs + '"'
$shortcut.WorkingDirectory = $RepoRoot
$shortcut.Description = 'XiaoAi LX05 -> DSH local voice bridge'
$shortcut.Save()
Write-Output "Created startup shortcut: $lnk"
