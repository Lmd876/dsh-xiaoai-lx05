# 完整部署流程

本文记录把 **小爱音箱 Play（LX05）** 作为 DeepSeek Harness 语音入口的实际部署过程，并把路径/账号替换为占位符。命令以 Windows 10/11 和 PowerShell 为准；其他系统可参考同样的组件划分，但本仓库自带的进程管理与自启动脚本仅面向 Windows。

> 运行环境参考：Windows、8GB RAM、Node.js 22、Python 3.12、DSH `0.3.0-rc.4`、`xiaogpt 3.24`。不同 DSH 版本的 ACP 细节可能变化；本项目不声称跨版本通用。

## 0. 先确认型号与路线

1. 把音箱翻过来，确认底部标签是 **LX05**（小爱音箱 Play）。`LX05A`、`L05B`、`L05C`、`LX06` 的硬件/固件并不相同，不要直接套用。
2. 保留原厂固件。LX05 的 rootfs 带签名校验；`duhow/xiaoai-patch` 对 LX05 明确提示“不建议刷写，可能变砖/锁机”。需要已刷 Open-XiaoAI 的 DSH 插件路线不适合这台设备。
3. 确认你能登录绑定该音箱的小米账号，并知道它的小米账号用户名（手机号/邮箱或小米 ID）和密码。**本仓库的文档和代码里不保存这些信息。**

## 1. 准备工作清单

| 项目 | 说明 |
|---|---|
| 小爱 LX05 | 在线、已绑定你的小米账号；建议在小米音箱 App 中开启蓝牙（xiaogpt README 的要求） |
| Python 3.12–3.14 | `xiaogpt 3.24` 要求 `>=3.12,<3.15`；本次使用 3.12.10 |
| Node.js ≥22 | 网关与 MCP 服务器，本次使用 22.24；npm 用于安装锁定依赖 |
| DeepSeek Harness 桌面端 | 已安装、已登录并可对话；其 ACP profile 和 MCP 支持可用。本项目在 DSH `0.3.0-rc.4` 上验证 |
| 一个共享 DSH 工作区 | 例如你自己的 DSH 工作目录；其中通常有 `AGENTS.md`、`memory/MEMORY.md`、`memory/YYYY-MM-DD.md` |
| 可保持开机的电脑 | 不需要 GPU；本次实测将 LLM 推理保留在 DSH 云端路由中，TTS 使用小爱原生云端音色 |
| 不需要 | 刷机、Root、Docker、Rust、本地 TTS 模型、独立模型 API Key |

### 找到 DSH 的路径

在已经运行的 DSH 桌面集成终端中可查看环境变量（未设置时请根据自己的安装位置查找）：

```powershell
$env:DSH_NODE_EXECUTABLE   # 通常是 DeepSeek Harness.exe 的绝对路径
$env:DSH_INSTALL_DIR       # 通常以 ...\node_modules\@deepseek-ai\dsh 结尾
```

网关需要设置：

- `XIAOAI_DSH_EXE`：DSH Electron 可执行文件；网关会用 `ELECTRON_RUN_AS_NODE=1` 启动它。
- `XIAOAI_DSH_BIN`：CLI 入口，通常是 `$env:DSH_INSTALL_DIR\lib\bin.js`。
- `XIAOAI_VOICE_WORKSPACE`：你的 DSH 共享工作区绝对路径。
- `DSH_HOME`：可选，默认 `%USERPROFILE%\.dsh`。
- 以上均由 `scripts/config.local.ps1` 传给 `scripts/run-xiaoai-dsh.ps1`。

## 2. 安装 xiaogpt 到独立虚拟环境

不要把包装进系统 Python，也不要提交虚拟环境。

```powershell
$XiaoGptDir = 'C:\path\to\xiaogpt-dsh'
py -3.12 -m venv "$XiaoGptDir\.venv"
& "$XiaoGptDir\.venv\Scripts\python.exe" -m pip install --upgrade "xiaogpt[locked]==3.24"
& "$XiaoGptDir\.venv\Scripts\python.exe" -m pip show xiaogpt miservice republic
```

预期：`xiaogpt 3.24`、`miservice 3.0.1`、`republic 0.6.1`（具体传递依赖以 lock 为准）。

## 3. 登录小米账号、确认 LX05、验证原生 TTS

### 3.1 登录

两种方式任选其一：

**A. 本仓库的本地窗口（推荐，避免命令行回显与误存密码）**

把仓库的 `scripts/login_ui.py` 复制到 `$XiaoGptDir\login_ui.py`，然后用该虚拟环境的 `pythonw.exe` 启动：

```powershell
Start-Process "$XiaoGptDir\.venv\Scripts\pythonw.exe" "$XiaoGptDir\login_ui.py"
```

- 在窗口中输入你自己的小米账号和密码；如小米要求手机/邮箱验证码，在弹出的窗口输入。**不要把密码/验证码发到聊天或 Issue。**
- 窗口只在内存使用密码；成功后 `miservice` 将登录令牌保存为 `%USERPROFILE%\.mi.token`（敏感文件，权限仅当前用户），并把设备摘要写入同目录 `device-list.json`。
- 脚本使用 `truststore` 调 Windows 证书库，以规避某些 Windows 环境下 `aiohttp` 默认 CA 校验连接小米失败的问题。若仍登录失败，可先在 Edge 验证账号密码和风控状态，再重试。

**B. 标准 xiaogpt/MiService 交互登录**

按 xiaogpt README/MiService 文档在终端登录并获取 DID。首次登录或缓存失效时可能要求输入验证码；不要把凭据写进公开文件或提交到仓库。

### 3.2 核对设备与 DID

```powershell
& "$XiaoGptDir\.venv\Scripts\miservice.exe" mina
```

应看到一行小爱设备，最后一列为 `LX05`。也可查看登录窗口写下的 `device-list.json`：

```json
[
  {
    "name": "小爱音箱Play",
    "hardware": "LX05",
    "deviceID": "YOUR_DEVICE_ID",
    "miotDID": "YOUR_NUMERIC_DID",
    "alias": "小爱音箱Play"
  }
]
```

将 `miotDID` 填入你的 `config.yaml` 的 `mi_did`；`deviceID` 由 xiaogpt/MiService 自己使用。两者都属于你的设备信息，不要提交或公开。

### 3.3 最小原生 TTS 测试

先确认 xiaogpt 的默认 `tts: mi` 对你这个 LX05 可用，排除后面网关的问题：

```powershell
& "$XiaoGptDir\.venv\Scripts\python.exe" scripts\test_xiaoai_tts.py "小爱音箱接入测试"
```

- 脚本读取 `scripts\device-list.json` 与 `%USERPROFILE%\.mi.token`，发送一条短的原生 TTS，并打印 `tts_success` 和播放状态（不含令牌）。
- 如果返回 `tts_success=true` 且你听到播报，说明 LX05 的原生播报通道正常。
- 如果 `text_to_speech` 路径不可用，再参考 xiaogpt README 的 `use_command` / `tts_command` 选项；本仓库的实测路径是 `use_command: false`。

## 4. 创建 xiaogpt 配置

复制 [`scripts/xiaogpt.config.example.yaml`](../scripts/xiaogpt.config.example.yaml) 为 `$XiaoGptDir\config.yaml`，至少改 `mi_did`。示例核心值：

```yaml
hardware: LX05
tts: mi
stream: false
mute_xiaoai: true
use_command: false
keyword: ["问问我的助手"]
start_conversation: "开始持续对话"
end_conversation: "结束持续对话"
model: "openai:dsh-xiaoai"
api_format: chat
api_base: "http://127.0.0.1:18765/v1"
api_key: ""
prompt: "请用简短的口语回答。"
```

说明：

- **不要**把 `keyword` 保留为 xiaogpt 默认的“请/帮我”。否则“请问今天天气怎么样”“帮我定个闹钟”会被 xiaogpt 转给 DSH 而不是原生小爱。这里改成独有的“问问我的助手”。
- `api_key` 留空；`run-xiaoai-dsh.ps1` 会读取 `state\gateway-secret.json` 里的随机网关令牌并作为 `OPENAI_API_KEY` 注入 xiaogpt 进程。不要把网关令牌写进公开配置或提交。
- `stream: false` 是 v0.1 验证的路径；网关也实现了单块 SSE 响应，但 DSH→小爱逐句流式未作为已完成特性验收。
- 不要把“小米账号/密码”写进此文件；`xiaogpt` 会用 `%USERPROFILE%\.mi.token` 的登录态。账号凭据只应通过交互登录输入。

## 5. 安装并配置 DSH 语音网关

```powershell
Set-Location C:\path\to\dsh-xiaoai-lx05
npm ci --omit=dev
Copy-Item scripts\config.example.ps1 config.local.ps1
notepad config.local.ps1
```

在 `config.local.ps1` 中填你自己的路径：Node、xiaogpt 项目目录、共享工作区、DSH 可执行文件、DSH CLI `bin.js`、可选 `DSH_HOME`、端口（默认 18765）、reasoning effort。此文件已在 `.gitignore`，只在本机使用。

### 5.1 模型路由与配置：`xiaoai.patch.yml`

这个覆盖文件应用于独立启动的 `acp` profile，不影响桌面主 UI 或微信桥。

- `acp` 行把语音会话的 provider/model 设为 DSH 里可用的路由（开源默认写的是 `deepseek-account` / `deepseek-flash`）。如果你的 DSH 使用别的 provider 或模型名，请改成你的环境中能工作的路由。
- `agent-default-model` 行给出相同路由；运行时网关还会通过 ACP `session/set_config_option` 把 `reasoning_effort` 设为 `low`（可用 `XIAOAI_VOICE_REASONING`/`$Reasoning` 调整）。推理越低通常口语延迟越低，但以你的模型可用档位为准。
- `system-prompt.personaPrefix` 指示模型：口语化短答，不输出 Markdown/链接/代码；需要记忆时只用 `memory_read`/`memory_write`；没有 shell、浏览器或账号操作工具。
- 下半部分把所有内置模型工具行 `disabled: true`：`tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-fs`、`tool-fs-search`、`tool-skill`、`tool-agent-team`、`tool-subagent-control`、`tool-subagent`、`tool-subagent-fork`、`tool-workflow`、`tool-todo`、`tool-goal`、`tool-web`、`plan-mode`、`skill-filesystem`、`upstream-skills`。**这些是 DSH 内部 entry id，可能随版本改名。** 若 DSH 升级后门禁变化，请对照 `dsh --profile acp --dump-config` 的输出增加对应 `disabled: true` 行，并重新做“可用工具只有两个”的检查。

### 5.2 启动网关与 xiaogpt

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\run-xiaoai-dsh.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\status-xiaoai-dsh.ps1
```

`run-xiaoai-dsh.ps1` 会：

1. 创建 `state\`；启动 `node gateway.mjs`（隐藏窗口、重定向日志），写 `state\gateway.pid`；
2. 轮询 `http://127.0.0.1:18765/health`，确认服务名正确；
3. 从 `state\gateway-secret.json` 读令牌到 `OPENAI_API_KEY`，启动 `$XiaoGptDir\.venv\Scripts\python.exe -m xiaogpt --config $XiaoGptDir\config.yaml`，写 `state\xiaogpt.pid`。

**首次启动的角色：**

- 网关启动时监听回环，不立即拉起 DSH 子进程；第一个请求到来时用 `ELECTRON_RUN_AS_NODE=1` 启动 `XIAOAI_DSH_EXE ... --profile acp --patch xiaoai.patch.yml`，并创建 `state\dsh-session.json`。
- 之后每次网关冷启动都用 `resumeSession` 恢复该会话；协议明确报告的配置选项会被读取，reasoning 会被重新设为低档。
- 网关不信任 xiaogpt 带的自带历史，只提取 `messages` 中最后一条 `user` 文本发给 DSH；真正的上下文由持久 DSH 会话管理。
- `memory_mcp.mjs` 由 DSH 启动为 stdio MCP 子进程，读取环境里的工作区/状态目录。它只提供两个工具：`memory_read`（读 `MEMORY.md`、今天与昨天日志）和 `memory_write`（追加当天日志 / 追加或替换 `MEMORY.md` 条目）。只允许写 `memory/` 下固定文件名，限制单条长度；不接收任意路径。
- 网关的 `/health` 不返回回复或令牌；`/v1/*` 需要 `Authorization: Bearer <state/gateway-secret.json 里的随机令牌>`，只绑定 `127.0.0.1`。

## 6. 分阶段验收（必须做）

### 6.1 文字网关（完全不经过小米）

```powershell
node scripts\smoke_gateway.mjs "请只回复：文字网关正常。"
```

预期得到 DSH 的自然语言回答和耗时。网关日志位于 `state\gateway.log`，只包含字符数、耗时、工具标题等运行元数据，不记录完整对话。第一次请求冷启动 ACP 子进程可能 10 秒左右；会话存活时后续很快。

### 6.2 检查记忆工具确实是唯一的工具

在普通文字请求中问：“你现在可以使用哪些工具？请只列出工具名称，不要调用它们。”

全新语音会话应只列出 `memory_read`、`memory_write`。若要更硬的证据，看 `state\gateway.log` 的 `tool_update` 条目：出现的是 `mcp__xiaoai-shared-memory__memory_read` / `memory_write`，不应有 `pwsh`、`bash`、`web_fetch` 等。

### 6.3 原生 TTS 与真机一问一答

先运行 `scripts\test_xiaoai_tts.py` 确认响。然后对着 LX05 说：

> 小爱同学，问问我的助手，用一句简短的话告诉我你现在接入了什么系统？

- 预期：`xiaogpt` 在终端/日志打印问题，网关出现 `turn_start` → `http_turn_ok`，LX05 先用提示语再播报 DSH 的回答。
- 若 xiaogpt 使用 `mute_xiaoai: true`，它会先暂停原生回答，再说“正在问 dsh-xiaoai 请耐心等待”。这是预期行为。

### 6.4 长期记忆验证

1. 对着 LX05 说：“小爱同学，问问我的助手，请记住：通过小爱音箱和我说话时尽量用简短口语。” 尽量一句说完。
2. 看 `state\memory-mcp.log` 是否新增 `memory_read` / `memory_write_*`；打开 `memory\MEMORY.md` 与当天 `memory\YYYY-MM-DD.md`，确认内容真的写入。
3. 停止并重启栈（见下），确认 `state\gateway.log` 出现 `session resumed`；再问 LX05 或直接在 DSH 桌面/微信端问“根据我们的共享记忆，通过小爱说话时该用什么风格？”
4. 若语音识别截断了句子，不要直接相信口头“记住了”：以实际记忆文件为准，再从桌面/微信端纠正或删除。

### 6.5 原生功能不能被截走

说：“小爱同学，现在几点了？”和“小爱同学，请问今天天气怎么样？” 应仍由原生小爱即时回答。`state\gateway.log` 不应多出这两次的 `turn_start`。

### 6.6 自启动冷启动验证

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stop-xiaoai-dsh.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# 实际用“开始菜单启动项”或直接运行下面的等价命令；或注销再登录
wscript.exe "C:\path\to\dsh-xiaoai-lx05\scripts\start-xiaoai-dsh.vbs"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\status-xiaoai-dsh.ps1
```

等网关健康后再对 LX05 说一次带“问问我的助手”的句子，确认能回答。脚本是幂等的：已有本仓库 PID 存活或端口已是本网关时不会重复启动。

## 常用操作与日志

```powershell
# 查看状态（进程 PID/工作集 + /health；绝不打印令牌）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\status-xiaoai-dsh.ps1

# 手动启动（或直接用 Startup 的 VBS）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\run-xiaoai-dsh.ps1

# 停止（先 xiaogpt，后网关；按 PID 验证命令行后结束整个进程树）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stop-xiaoai-dsh.ps1
```

| 文件 | 内容 |
|---|---|
| `state\gateway.log` | 网关/DSH ACP 生命周期、耗时、字符数、工具调用标题（无完整对话） |
| `state\gateway.pid` / `state\xiaogpt.pid` | 当前后台进程 PID |
| `state\dsh-session.json` | DSH 会话指针，用于重启后 `resume`；不提交 |
| `state\gateway-secret.json` | 网关随机本地令牌；不提交、不截图 |
| `state\memory-mcp.log` | 记忆工具调用类型/长度（不含原文） |
| `state\xiaogpt.out.log` / `.err.log` | xiaogpt 的输出和 stderr；out 日志可能含你的语音文字，注意保护 |
| `%USERPROFILE%\.mi.token` | 小米登录令牌；绝不提交 |
| `scripts\device-list.json` | 小米设备摘要/DID；绝不提交 |
| `config.local.ps1`, `config.yaml` | 本机路径与 xiaogpt 配置；已忽略，不要公开 |

## 停止、卸载与回退

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stop-xiaoai-dsh.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\uninstall-autostart.ps1
```

- 仅停止服务后，LX05 立即回到纯原生小爱，固件和账号绑定关系未变。
- 要彻底清理：删除本仓库的运行态 `state\`、`node_modules\`、`config.local.ps1`、你的 `xiaogpt-dsh` 虚拟环境与配置，以及不再需要的 `%USERPROFILE%\.mi.token`。如果不需要共享记忆，可按自己的意愿删除语音写入的记忆条目。
- `xiaogpt` 的登录态过期或小米风控导致 xiaogpt 退出时，原生小爱仍正常；查看 `state\xiaogpt.err.log`，必要时重新运行登录窗口。如果网关失效，先停栈后重新启动。

## 已知边界

- 只实测 **小爱音箱 Play LX05**；其他型号需自行核对 xiaogpt/TTS 兼容性。
- 只验证了 Windows + DSH `0.3.0-rc.4` + xiaogpt `3.24`。DSH 的小版本/大版本升级可能改变 ACP 方法名、entry id 或工具权限实现；升级后请重新检查当前工具列表。
- `xiaogpt` 是非官方小米云客户端，若小米侧接口调整或风控，语音入口可能失效；没有固件损坏风险，但账号安全性/稳定性由你自行评估。
- 尚未验证：逐句流式播报、持续对话的长时间稳定性、并发多次语音请求、其他小米账号/固化的长期稳定性。网关注释明确仅序贯处理，不承诺高并发。
- 时间边界默认 `Asia/Shanghai`，可用 `XIAOAI_MEMORY_TIME_ZONE` 调整（影响日志文件日期）。
