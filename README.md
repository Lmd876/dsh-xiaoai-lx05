# dsh-xiaoai-lx05

**不刷机，把小爱音箱 Play（LX05）变成 DeepSeek Harness 的语音入口，并共享 DSH 的长期记忆。**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D4)
![Speaker: XiaoAi Play LX05](https://img.shields.io/badge/speaker-XiaoAi%20Play%20LX05-ff6900)
![Status: tested on one real device](https://img.shields.io/badge/status-LX05%20hardware--verified-2ea44f)

这是一个非官方、单机、可复现的实验项目。它解决的核心问题是：**让老款 LX05 负责听和说，让 DSH 负责理解、对话与长期记忆，而不是给小爱再塞一个只有几轮上下文的独立机器人。**

> [!WARNING]
> 这是社区实验，不是小米、DeepSeek 或任何硬件厂商的官方产品。`xiaogpt` 使用非官方小米云接口，存在登录态失效、风控或接口变化的风险；请只在归你所有或获授权使用的账号与设备上测试。本仓库不提供也不包含任何固件刷写工具。

## 特性

- **保留原厂固件和家控**：不 Root、不刷机、不改音箱系统；报时、闹钟、天气、电视/空调控制仍由原生小爱处理。
- **只在小爱听不懂时接入大模型**：用独有的触发词 **“问问我的助手”**，不抢占“请问今天天气”“帮我定个闹钟”等日常说法。
- **小爱成为 DSH 的第三个入口**：和电脑桌面端、微信端使用同一个 DSH 工作区和 `memory/`。
- **持久会话**：网关重启后自动 `resume` 同一条 DSH ACP 会话；长期记忆保存在工作区文件里，不依赖进程存活。
- **继续用小米原生 TTS**：不部署本地语音模型，也不需要独立的大模型 API Key（复用 DSH 中已登录的模型路由；所有 LLM 调用仍遵循 DSH 自身计费/额度规则）。
- **权限最小化**：语音专用 DSH 会话只挂载自建的 `memory_read` / `memory_write` MCP 工具；shell、通用文件、联网、子代理等所有内置工具都在该 ACP 进程中关闭。
- **本机回环通信**：网关只监听 `127.0.0.1`，`/v1/*` 要 Bearer 令牌，令牌随机生成在私有 `state/`。
- **Windows 自启动**：附带隐藏启动 VBS、PID 管理、状态检查、启动项安装/卸载脚本。

## 架构

```text
  你：“小爱同学，问问我的助手，……”
                    │
                    ▼
┌─────────────────────────────────────────────┐
│ 小爱音箱 Play LX05（原厂固件）                │
│ 原生唤醒 → 小米云端 ASR → 原生家控            │
│ 原生 TTS ← 小米云                            │
└───────────────┬─────────────────────────────┘
                │ 云端对话记录（只读轮询）
                ▼
┌─────────────────────────────────────────────┐
│ xiaogpt 3.24（独立 Python venv）              │
│ “问问我的助手”开头 → 去掉前缀、交给本地网关    │
│ 其他语句 → 不处理，原生小爱照常回答            │
└───────────────┬─────────────────────────────┘
                │ http://127.0.0.1:18765/v1
                │ OpenAI-compatible + Bearer
                ▼
┌─────────────────────────────────────────────┐
│ gateway.mjs（本仓库）                         │
│ 本地回环 API；串行化一轮请求；清洗为最新一句    │
└───────────────┬─────────────────────────────┘
                │ ACP（stdio，Electron-as-Node 子进程）
                ▼
┌─────────────────────────────────────────────┐
│ 持久 DSH 语音会话（独立 ACP 进程）              │
│ 工作区 = 你的 DSH 工作区                      │
│ 同一 DSH 模型路由（示例：deepseek-account /    │
│ deepseek-flash，reasoning low）               │
│                                              │
│ 唯一可用的工具：memory_read / memory_write     │
│        └── memory_mcp.mjs 只访问 memory/      │
└───────────────┬─────────────────────────────┘
                │ 纯文本回复（无工具调用时）
                ▼
xiaogpt → 小爱原生 TTS → 你听到 DSH 的回答
```

更完整的设计边界见 [docs/SECURITY.md](docs/SECURITY.md)。

## 这个仓库完成了什么

这是从一次真实部署整理出来的可复现版本。**实测设备：小爱音箱 Play，硬件型号 LX05**。没有使用 LX05A、L05B、L05C 等其他型号的硬件。

| 部分 | 状态 |
|---|---|
| 小爱原厂固件、原生唤醒/ASR/家控/TTS | 保留；刷机路线经调研后**放弃** |
| xiaogpt 3.24 | 成功登录、发现 LX05、原生 TTS 播报正常 |
| 语音专用 DSH ACP 持久会话 | 已实现；新建、退出重启、`resume` 正常 |
| 共享长期记忆 | 已实现；真机语音触发 `memory_write`，重启后 `memory_read` 仍能读到 |
| 语音入口权限收口 | 已实现；真实工具列表只有 `memory_read`、`memory_write` |
| 原生功能回归 | 报时正常；“请问今天天气怎么样”没有被网关截走 |
| Windows 后台运行和自启动 | 已实现；停止后经 Startup → VBS 冷启动验证 |
| 逐句流式播放 | **未实现（v0.1）**：DSH 做完一轮再交给小爱播报 |
| 长句语音识别的稳定性 | **有限制**：小米识别可能截断长句或把一段话分成多段；建议短句 |

完整验收记录与实测耗时/内存见 [docs/VERIFICATION.md](docs/VERIFICATION.md)，版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## 整个部署流程

> 以下为概览。逐条命令、预期输出、配置项和回退方法见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。以下步骤以 Windows 为例，路径均使用占位符。

### 0. 准备条件

- 小爱音箱 **Play LX05**（翻到底部标签核对 `LX05`），已绑定到你能操作的小米账号；按 `xiaogpt` 的说明在小米音箱 App 里开启蓝牙。
- Windows 10/11 x64；Node.js ≥ 22；Python 3.12–3.14（本项目在 3.12.10 验证）；PowerShell 5.1。
- 已安装并登录的 DeepSeek Harness 桌面端，知道其命令行入口并能在 DSH 中正常对话。
- 电脑可保持开机用于语音入口。8GB 内存够用，不需要 GPU，不需要 Docker，不需要本地 TTS，不需要刷机工具。
- **不需要**把任何密码、令牌、验证码或 API Key 提交到 GitHub。

### 1. 从源码安装 xiaogpt（独立环境）

```powershell
py -3.12 -m venv C:\path\to\xiaogpt-dsh\.venv
C:\path\to\xiaogpt-dsh\.venv\Scripts\python.exe -m pip install "xiaogpt[locked]==3.24"
```

### 2. 登录小米账号并确认 LX05 与 DID

- 可以在本机终端按 xiaogpt/MiService 的交互流程登录；也可以使用本仓库的 [scripts/login_ui.py](scripts/login_ui.py) 小窗口。密码只在内存里用于登录；如需二次验证，验证码由你本机输入。
- 登录成功后会生成 `~/.mi.token`；`miservice mina`（或登录窗口生成的 `device-list.json`）应显示一台 `LX05`。记下它的数字 `mi_did`，不要公开。
- 先用原生 TTS 做最小测试，确认你的 LX05 确实能播报。可直接参考 [scripts/test_xiaoai_tts.py](scripts/test_xiaoai_tts.py) 的做法（它从自己项目目录的 `device-list.json` 读设备、从 `~/.mi.token` 读登录态）。

### 3. 配置 xiaogpt → 本地 DSH 网关

复制 [scripts/xiaogpt.config.example.yaml](scripts/xiaogpt.config.example.yaml) 为你的 `xiaogpt-dsh\config.yaml`，改 `mi_did`，其余按文件内注释。关键点：

```yaml
hardware: LX05
tts: mi
stream: false
mute_xiaoai: true
keyword: ["问问我的助手"]       # 不用“请/帮我”，避免截走原生指令
model: "openai:dsh-xiaoai"
api_format: chat
api_base: "http://127.0.0.1:18765/v1"
api_key: ""                     # 由启动器从网关私有 state 注入
```

### 4. 配置并启动 DSH 语音网关

```powershell
cd C:\path\to\dsh-xiaoai-lx05
npm ci --omit=dev
Copy-Item scripts\config.example.ps1 config.local.ps1
notepad config.local.ps1        # 填你的 Node/xiaogpt/工作区/DSH 路径；文件已 .gitignore
```

按 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 核对 `xiaoai.patch.yml` 中的 DSH 模型路由（示例为 `deepseek-account` / `deepseek-flash`）与 `reasoningEffort`，不同 DSH 安装或路由需要相应修改。首次启动网关会在 `state/gateway-secret.json` 生成随机本地令牌。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\run-xiaoai-dsh.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\status-xiaoai-dsh.ps1
```

### 5. 分阶段验收

1. **纯文字网关**：`node scripts/smoke_gateway.mjs "请只回复：连接正常"`；随后可问“读取共享记忆，确认你是否能读到 `memory/MEMORY.md`”。
2. **原生 TTS**：确认 LX05 听到测试播报。
3. **真机一问一答**：说“小爱同学，**问问我的助手**，用一句话告诉我你接入了什么系统？”等播报结束。
4. **长期记忆**：说“小爱同学，问问我的助手，请记住……”→ 检查 `memory/MEMORY.md` 或当天 `memory/YYYY-MM-DD.md` 是否真的新增了条目 → 停止并重启网关 → 再问它是否记得，或到 DSH 桌面/微信端问同一个问题。
5. **原生保留**：说“小爱同学，现在几点了？”和“小爱同学，请问今天天气怎么样？”确认没有经过网关；`state/gateway.log` 里没有这两次 `turn_start`。
6. **自启动**：安装启动项 → 停止栈 → 用启动快捷方式对应的 VBS 冷启动 → 再测一次。

### 6. 安装登录自启动（可选）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```

这会在当前用户的 Startup 文件夹创建 `DSH-XiaoAi-LX05.lnk`，不卸载时登录后隐藏启动两个进程。停止/卸载/恢复原状见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#停止卸载与回退)。

## 日常用法

| 说法 | 处理者 | 结果 |
|---|---|---|
| “小爱同学，现在几点了？” | 原生小爱 | 报时 |
| “小爱同学，请问今天天气怎么样？” | 原生小爱 | 天气（不会送到 DSH） |
| “小爱同学，帮我定个明天七点的闹钟。” | 原生小爱 | 原生闹钟 |
| “小爱同学，**问问我的助手**，用一句话解释量子纠缠。” | DSH | 小爱原生音色播报回答 |
| “小爱同学，**问问我的助手**，请记住……。” | DSH + 记忆 MCP | 写入共享记忆并口头确认 |
| “小爱同学，开始持续对话” → 后续话语 → “结束持续对话” | xiaogpt 上游持续对话 | 配置保留；v0.1 未做长时间稳定性验收 |

**提示**

- 触发词是“问问我的助手”，不是“请”或“帮我”。说“请问……”仍然是原生小爱。
- 尽量一次说一句短句。小米的云端识别可能截断长句；内容重要时在电脑或微信端核对共享记忆。
- DSH 的回答应以简短口语为主。`xiaoai.patch.yml` 里已有语音专用 persona 与 `reasoning_effort=low`；实测额外延迟主要是首轮冷启动，热态一般很快。

## 参考了哪些 GitHub 项目

### 直接使用或作为主要实现依据

| 项目 / 组件 | 在本次部署中的角色 | 许可 |
|---|---|---|
| [yihong0618/xiaogpt](https://github.com/yihong0618/xiaogpt) | 最核心的上游。负责小米账号登录态、轮询小爱对话记录、触发词前缀、原生 TTS 播报、“持续对话”和流式/非流式骨架。本仓库没有重写这部分。 | MIT |
| [Yonsm/MiService](https://github.com/Yonsm/MiService) | xiaogpt 依赖的 `miservice` 库；用于 MiNA HTTP API、设备发现、登录令牌、原生 TTS（`miservice 3.0.1`）。 | MIT |
| [agentclientprotocol/typescript-sdk](https://github.com/agentclientprotocol/typescript-sdk) | `@agentclientprotocol/sdk`。网关作为 ACP Client 启动/恢复 DSH 会话、接收回复和工具事件；同时参考了 ACP 客户端生命周期与持久会话的写法。 | Apache-2.0 |
| [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk) | 实现只读/写记忆的 MCP stdio 服务器 `memory_mcp.mjs`。 | MIT（npm 包元数据） |
| DeepSeek Harness 桌面运行时及其内置 `dsh-acp` / MCP 支持 | 本项目的宿主与大脑，提供可持久化 ACP 会话、模型路由、记忆文件约定。它是本机安装的软件，本仓库只通过公开的 ACP/MCP 接口与它交互，不包含其源码。 | 适用其自身许可 |

### 调研、对比过但没有采用的路线

| 项目 | 为什么没有成为本 LX05 方案 |
|---|---|
| [duhow/xiaoai-patch](https://github.com/duhow/xiaoai-patch) | 用在其他可刷机型号上；其 README 把 LX05 标为带加密/签名根文件系统且明确建议不要刷写，可能导致无法启动或锁机。仅作风险核对。 |
| [idootop/open-xiaoai](https://github.com/idootop/open-xiaoai)（原仓已归档） | 需要刷机接管硬件音频，官方支持机型不含 LX05。 |
| [OMSociety/dsh-xiaoai-bridge](https://github.com/OMSociety/dsh-xiaoai-bridge) | 能把已刷 Open-XiaoAI 的音箱直接接入 DSH，但与本项目“不刷 LX05”的目标冲突；其当前源码对新版 DSH 的兼容也未验证。 |
| [open-speaker-llm/xiaomi_ai_llm](https://github.com/open-speaker-llm/xiaomi_ai_llm) | 原生优先、直连 DeepSeek 的思路很有参考价值，但实测支持 S12A、LX06，不含 LX05；也需要 SSH/系统修改。 |
| [idootop/mi-gpt](https://github.com/idootop/mi-gpt) | 早期知名的“小爱接入大模型”项目，启发了很多后继项目；现已归档停止维护，因此不用于新的部署。 |

依赖的完整 npm 版本、各自的许可和第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。**本仓库不包含、也不再分发上述项目的源代码或固件镜像**；它们保留各自版权与许可。`xiaogpt` 通过 PyPI 安装时还有自己的传递依赖，其许可随包分发。

## 目录结构

```text
.
├─ gateway.mjs                  # 核心：回环 OpenAI 兼容 HTTP → DSH ACP
├─ memory_mcp.mjs               # 语音会话唯一的 memory-only MCP 工具
├─ xiaoai.patch.yml             # 语音专用 ACP 覆盖：模型/风格/禁用内置工具
├─ package.json / package-lock.json
├─ scripts/
│  ├─ config.example.ps1        # 复制成 config.local.ps1（已忽略）
│  ├─ run-xiaoai-dsh.ps1        # 启动：网关 → 健康检查 → xiaogpt
│  ├─ stop-xiaoai-dsh.ps1       # 按本仓库 PID 停止
│  ├─ status-xiaoai-dsh.ps1     # 状态（不打印令牌或会话内容）
│  ├─ start-xiaoai-dsh.vbs      # Startup 使用的隐藏入口
│  ├─ install-autostart.ps1 / uninstall-autostart.ps1
│  ├─ xiaogpt.config.example.yaml
│  ├─ login_ui.py               # 可选的小米本机登录窗口
│  ├─ smoke_gateway.mjs         # 文字健康测试（不经过小米）
│  └─ test_xiaoai_tts.py        # 原生 TTS 测试（需要你自己的 device-list.json）
├─ docs/
│  ├─ DEPLOYMENT.md             # 完整流程、配置项、启停、排障、回退
│  ├─ SECURITY.md               # 威胁模型、权限、凭据与隐私边界
│  ├─ VERIFICATION.md           # 本次实测证据、限制、未验证项
│  └─ TROUBLESHOOTING.md        # 常见问题
├─ test/smoke.test.mjs          # 无网络的 MCP + 网关本地测试
├─ CONTRIBUTING.md
├─ CHANGELOG.md
└─ LICENSE
```

## 隐私与安全

- 这个仓库**不含**真实令牌、手机号、邮箱、账号、密码、验证码、音箱 DID、设备 ID、局域网 IP、个人目录名、记忆文件或聊天日志。若你 Fork/提交 Issue，请继续遵守这一点。
- `state/`、`config.local.ps1`、`config.yaml`、`device-list.json`、`.mi.token`、日志、`.env` 全部在 `.gitignore` 中。不要用 `git add -f` 强行提交它们；不要把 `.env` 或截图贴进 Issue。
- 语音会话**只有** `memory_read` / `memory_write` 两个工具；它的工具无法访问网络、终端或任意路径。网关仅监听本机回环，非本机来源需自行加一层鉴权，默认不支持 LAN。
- 即便权限受限，语音仍可能被电视或访客误触发；不要把密码等秘密说给音箱，重要记忆请在电脑/微信端核对。详见 [docs/SECURITY.md](docs/SECURITY.md)。

## 许可

本仓库原创代码与文档采用 [MIT License](LICENSE)。第三方项目、依赖及其商标归各自作者所有；见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本项目与小米、DeepSeek 均无隶属、合作或背书关系。
