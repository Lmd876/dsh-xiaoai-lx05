# 安全与隐私设计

## 威胁模型

这个项目要把一只放在生活空间里的麦克风接到有工具能力的 AI 助手。主要风险不是“模型胡说”，而是：

1. **误触发 / 越权**：电视、访客或一句普通礼貌用语被当成给高权限 Agent 的指令。
2. **凭据泄露**：小米账号密码、短信/邮箱验证码、`.mi.token`、本地网关令牌、DSH 账号令牌、设备 DID/ID 被写进日志、截图或提交到 Git。
3. **记忆污染**：把长句中的误识别或敏感秘密写进长期记忆，之后在其他入口变成上下文。
4. **网络暴露**：本机桥被局域网或网页跨站请求调用。
5. **数据外发**：本地网关把不该发的东西发到模型、语音服务或第三方。

## 本仓库采取的控制

### 1. 触发词隔离

- 默认不使用 xiaogpt 的“请/帮我”，因为“请问今天天气”“帮我定闹钟”等常规原生说法会被截走。
- 用更独特的“**问问我的助手**”作为唯一 one-shot 触发前缀。未匹配的语音请求 `xiaogpt` 不处理；原生小爱直接回答。
- 仍存在的限制：任何能对着音箱说话的人/电视广告都能说出触发词。因此不能把语音入口当成身份认证，更不能通过它执行高权限操作。

### 2. 最小工具权限（最重要）

在 `xiaoai.patch.yml` 里对**专用 ACP 子进程**关闭所有内置模型工具，只让该会话通过 `mcpServers` 挂载 `memory_mcp.mjs`。实际可用的工具只有：

| 工具 | 能力 | 不能做什么 |
|---|---|---|
| `memory_read` | 读取 `memory/MEMORY.md`、当天和昨天日志（有长度上限） | 不能传任意路径；不能读工作区别的文件、环境变量、其他目录 |
| `memory_write` | `scope=daily` 追加当天日志；`scope=long_term` 追加或唯一替换 `MEMORY.md` 条目 | 不能删除文件；不能写 `memory/` 以外；不接受任意目标路径；单条最多 1500 字符，长期文件有总大小上限 |

- 被禁用的内置行包括：`tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-fs`、`tool-fs-search`、`tool-skill`、`tool-agent-team`、`tool-subagent-control`、`tool-subagent`、`tool-subagent-fork`、`tool-workflow`、`tool-todo`、`tool-goal`、`tool-web`、`plan-mode`、`skill-filesystem`、`upstream-skills`。
- 同一份 `xiaoai.patch.yml` 只用于网关启动的 `acp` 子进程，不覆盖桌面 DSH/微信桥的配置。
- **版本敏感**：这些是 DSH `0.3.0-rc.4` 的 entry id。升级 DSH 后必须重新从模型可见工具/网关工具事件确认仍只有记忆工具。不要假设配置一次永久生效。
- `memory_mcp.mjs` 不接收模型提供的路径，只拼固定文件名；这比对模型说“请不要读其他文件”强，但仍然只是应用层边界，例如模型可通过 `memory_write` 写入任何用户口述的内容（包括误说的秘密）。重要操作仍需在桌面核对。

### 3. 网关只有一个很窄的入口

- `gateway.mjs` 只监听 `127.0.0.1:18765`（可改端口），没有 LAN/WAN 绑定选项。
- `GET /health` 只返回 `ok/service/connected/sessionConfigured/busy`；其他 `GET /v1/models`、`POST /v1/chat/completions` 必须带 `Authorization: Bearer <随机令牌>`。
- 首次运行以 `crypto.randomBytes(32)` 生成 64 hex 字符令牌，写到 `state/gateway-secret.json`（本机私有目录，已 `.gitignore`）。不要把令牌写进 `config.yaml`、Issue、README 或截图；启动脚本只在内存环境变量传给 xiaogpt。
- 接收的 OpenAI 请求体大小上限 256KiB；忽略请求里的 system/历史/工具字段，仅取最后一条 `user` 文本进入持久 DSH 会话。请求是串行的。
- 只允许本机回环请求是网络安全边界；**不要**通过隧道/反代把 18765 暴露到公网。如果自行改写为 LAN 服务，需要自己加 TLS 与强鉴权，本项目不提供该保证。
- 完整对话不会写进 `gateway.log`；只记元数据、长度、耗时、工具标题。`state\xiaogpt.out.log` 会打印问题、回答和模型回复；`memory/` 是共享记忆文件；请像保护个人笔记一样保护它们。

### 4. 凭据与秘密处理

- **不要提交**：小米账号/密码/二次验证码、`.mi.token`、`device-list.json`、`mi_did`/`deviceID`、DSH/本地网关令牌、`gateway-secret.json`、会话 ID、`state/`、个人路径、日志、`memory/`、`config.local.ps1`、你的 `config.yaml`。
- `scripts/login_ui.py` 只将小米账号密码用于本次登录调用，不在 UI/状态文件/项目文件中保存；输入框默认掩码，仅由用户在本机操作。登录令牌由 MiService 写到用户目录 `.mi.token`。验证码只进入登录流程。
- 如果曾把令牌/密码粘贴到 Issue、日志、聊天或仓库，视为已泄露并立即撤销/更换：小米改密码/退出登录并删除 `.mi.token`；本地网关可删除 `state/gateway-secret.json` 后重启网关重新生成；DSH 登录在 DSH 中退出重登。
- 项目不收集遥测，不自动上传任何数据到本仓库作者；运行时只连接你自己选择的 DSH 模型路由、小米云语音服务（由原生小爱/xiaogpt 调用）和本地回环。

### 5. 记忆的边界

- 只有用户说了触发词且要求 DSH 记住，才会调用 `memory_write`。长期记忆是工作区里的纯文本，不做加密，依赖你的 Windows 账号/磁盘权限；同一电脑上能读该工作区的人/AI 入口都能读。
- 不要把密码、API Key、验证码、银行卡号等写进记忆。工具 description 与语音 persona 已明确禁止，但模型可能失误；请定期查看 `memory/MEMORY.md` 与当天日志，发现敏感内容及时删除，并在微信/桌面端纠正。
- 语音识别会截断长句。项目不自动“猜测补全”记忆，也不把 `xiaogpt` 的 5 轮临时历史发给 DSH。语音保存的内容以文件中实际条目为准。

## 报告安全问题

优先使用 GitHub 仓库的 **Security → Report a vulnerability**（私密报告），不要公开贴出可利用细节、令牌或个人信息。若仓库尚未启用私密报告，请只提交不含敏感数据的脱敏说明，请维护者建立私密通道。没有安全响应 SLA；这是社区实验项目，按现状提供。

## 已知不可完全防御的情况

- 拥有你 Windows 登录会话或管理员权限的本地进程可以读取令牌/记忆文件；这不是本项目能防御的边界。
- DSH 或上游 ACP/MCP SDK 的漏洞不由本项目控制；升级依赖后应复核 `npm audit` 与供应商公告。
- 小米云端、模型服务商会按其规则处理语音/文本；需要自行阅读它们的隐私条款，敏感内容不要用云端 ASR/TTS 或大模型。
- 如果有人能物理接触音箱并说触发词，它可以把任意话写入共享记忆或得到 DSH 的普通回答；由于工具已收口，不能直接借此执行本机命令、发消息或读别的文件。
