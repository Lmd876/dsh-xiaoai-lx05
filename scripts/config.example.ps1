# Copy this file to config.local.ps1 (git-ignored) and fill in your own paths.
# Do not put account passwords, verification codes, or API keys in this file.
$NodeExe   = 'C:\path\to\node.exe'                         # Node.js >= 22
$XiaoGptDir = 'C:\path\to\xiaogpt-dsh'                       # contains .venv and config.yaml
$Workspace = 'C:\path\to\your\DSH\workspace'                 # shared DSH working directory (contains memory/)
$DshExe    = 'C:\path\to\DeepSeek Harness.exe'               # DeepSeek Harness desktop executable
$DshBin    = 'C:\path\to\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'
$DshHome   = ''                                               # optional; empty = $HOME\.dsh
$Port      = 18765
$Reasoning = 'low'                                           # off / low / high / max
$AutostartName = 'DSH-XiaoAi-LX05'
