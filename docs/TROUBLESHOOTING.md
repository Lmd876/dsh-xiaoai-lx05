# 故障排查

排查前先运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\status-xiaoai-dsh.ps1
Get-Content state\gateway.log -Tail 30
Get-Content state\xiaogpt.err.log -Tail 30
```

不要在公开 Issue 里粘贴 token、Cookie、完整日志、设备 ID、手机号、邮箱、路径用户名或 `memory/` 内容。

## 装包或启动失败

| 现象 | 排查 |
|---|---|
| `node` 不可用 / `npm ci` 失败 | Node 必须 ≥22 且在 PATH；或在 `config.local.ps1` 填 Node 绝对路径。先 `npm ci --omit=dev --no-audit --no-fund`。 |
| `Missing config.local.ps1` | `Copy-Item scripts\config.example.ps1 config.local.ps1` 并填自己的路径；该文件已忽略。 |
| `Port 18765 is already in use` | 可能上一实例还没停或别的程序占用。先 `scripts\stop-xiaoai-dsh.ps1`；仍有占用则 `Get-NetTCPConnection -LocalPort 18765`，确认后改 `config.local.ps1` 的 `$Port`，同时改 `xiaogpt config.yaml` 的 `api_base`。 |
| 网关健康检查不通过 | 看 `state\gateway.err.log`、`state\gateway.out.log`。首次启动必须已 `npm ci`；Node 版本太旧会语法/模块失败。 |
| xiaogpt 立即退出 | 看 `state\xiaogpt.err.log`；核对 `$XiaoGptDir`、`.venv\Scripts\python.exe`、`config.yaml`、`mi_did` 是否存在/正确。 |
| 缺少 DSH 环境变量错误 | 网关提示 `Set XIAOAI_DSH_EXE and XIAOAI_DSH_BIN`：在 `config.local.ps1` 填对安装路径；本仓库不捆绑 DSH。 |

## 小米登录和 TTS

| 现象 | 排查 |
|---|---|
| 登录窗口报证书 `CERTIFICATE_VERIFY_FAILED` | 本仓库的登录窗口用 `truststore` 读取 Windows 证书库；确认 `truststore` 已随 xiaogpt 环境安装，系统时间正确，并且网络能访问 `account.xiaomi.com`。必要时先在 Edge 手动登录、过风控或确认账号密码。 |
| `code 70016` / 登录验证失败 | 多为账号/密码不符或小米风控。确认账号格式、先在浏览器验证能否登录、隔一段时间重试；脚本不会绕过验证码或风控。不要把密码发到任何 Issue。 |
| 登录成功但 `miservice mina` 没有 LX05 | 确认登录的是绑定该音箱的小米账号；设备在线、地区/账号正确；看 `device-list.json` 是否只有其他设备。 |
| TTS 返回 false/没有声音 | 看 `device-list.json` 的 `hardware` 是否 `LX05`，播放状态 `status` 是否从 0 变 1；设备音量/静音。也可试 `use_command: true`（部分型号需要，但 LX05 的实测 `false` 即可）。 |
| 小米接口报 `code -127`、`client withdraw` | 该设备/账号可能不接受这条 TTS 调用；先确认原生播报可用，再试 xiaogpt 的 command 路径或换其他 TTS；没有通用保证。 |
| xiaogpt stderr 出现 `ConnectionResetError ...` 回调日志 | 本次测试中偶发过小米长连接断开，但 xiaogpt 进程仍继续服务；若没停止可观察；若退出看后面错误与账号状态。 |
| 登录态过期 | 语音服务失效但原生小爱正常；用同一小米账号重新运行 `login_ui.py` 更新 `.mi.token`，然后重启栈。 |

## DSH / 会话

| 现象 | 排查 |
|---|---|
| `turn_failed ... timeout` / 502 / 504 | 看 `gateway.err.log` 与 `gateway.log`；可能 DSH 未登录、模型路由不对、网络慢。确认在桌面 DSH 同一个账号/模型可以回复。网关默认单轮 180 秒。 |
| 子进程退出 | 检查 `xiaoai.patch.yml` 是否匹配你的 DSH 版本；看日志 `dsh_child_stderr`；运行 DSH 的原 CLI `--profile acp --patch <path>` 可能输出更直接的错误。 |
| 回答不对/不知道刚说的话 | 确认你确实带了“问问我的助手”；看 `gateway.log` 是否 `turn_start`、`session resumed`；xiaogpt 只把最新一句给 DSH，旧会话历史由 DSH 管理，若丢失可先停网关删除 `state\dsh-session.json` 重新开一条（长期记忆文件不受影响；确认这是你要的）。 |
| 想重置语音会话但保留长期记忆 | 先停栈，仅移除 `state\dsh-session.json`（不要删 `memory/`），再启动。 |
| DSH 更新后挂了 | 核对 ACP SDK/SDK API、`--profile acp --patch` 用法、`session/set_config_option` 的 configId、DSH entry id 是否变化；必要时按 DSH 文档更新并在本地测试后再更新仓库。 |

## 安全门禁：工具不止两个

模型应该只能列出 `memory_read`、`memory_write`。如果出现 `pwsh`、`bash`、`fs`、`web_fetch`、子代理或其他工具：

1. **暂时停止使用语音入口**（`stop-xiaoai-dsh.ps1`）。
2. 对照你的 DSH 安装执行 `dsh --profile acp --dump-config`（路径按你的安装调整），找实际工具 entry id；更新 `xiaoai.patch.yml` 禁用所有内置工具。
3. 先删除 `state\dsh-session.json` 后重新建立受限会话（旧会话可能带旧工具配置）；确认网关日志里只出现 `mcp__xiaoai-shared-memory__memory_read` / `memory_write`，再恢复使用。
4. 不要以“模型自己说它不会用”代替结构上禁用工具。

## 记忆写入

| 现象 | 排查 |
|---|---|
| 说“记住”但文件没变 | `memory_write` 是否真的被调用（`state\memory-mcp.log`、`gateway.log` 的 `tool_update`）；以文件为准，模型口头说“记住了”不算成功。检查工作区 `memory/` 路径与权限，MCP 是否启动（`state\gateway.log` 中 DSH 初始化是否正常）。 |
| 语音被截断/识别成两半 | 小米云端 ASR 行为，不是 DSH 编造。用短句、一次说完；在桌面/微信端把错误条目删掉或改成正确内容。 |
| 记错了/要删除 | 直接编辑工作区 `memory\MEMORY.md` 和当天日志；可在桌面 DSH 或微信端要求修正。 |
| 日期差一天 | 默认按 `Asia/Shanghai` 决定当天/昨天；设置 `XIAOAI_MEMORY_TIME_ZONE` 并重启网关/MCP；日志在每次请求内按各自时区日期生成。 |
| 写入返回错误“未找到要替换的原文字” | `replace_text` 必须与 `MEMORY.md` 唯一精确匹配；先 `memory_read`，或改用追加 scope。 |

## 原生功能被接管或没有响应

- 检查 xiaogpt 启动输出是否还写着老触发词。本仓库模板是“**问问我的助手**”；若自己把 `keyword` 改回“请/帮我”，就会截走“请问今天天气”“帮我定闹钟”等原生请求。
- 用“开始持续对话”后，除“小爱同学”开头的语句外后续都归 DSH；说“结束持续对话”退出。若持续模式表现异常，先不用它。
- 如果既没有原生回答也没有 DSH 回答：看 `state\xiaogpt.out.log`、`state\xiaogpt.err.log` 与进程是否存活；`stop-xiaoai-dsh.ps1` 后原生功能应恢复。
- 旧进程或旧日志干扰：确认 PID 文件、端口属于当前仓库；按状态脚本确认。

## 自启动

- Startup 快捷方式由 `scripts/install-autostart.ps1` 创建；`uninstall-autostart.ps1` 删除。它调用 `wscript.exe` 运行 `scripts\start-xiaoai-dsh.vbs`，VBS 根据自身所在位置找到 `run-xiaoai-dsh.ps1`，不依赖当前工作目录。
- 若登录后没启动：手动运行 VBS 或直接运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\run-xiaoai-dsh.ps1` 看错误；确认 `config.local.ps1` 存在且路径正确。启动脚本从当前用户的 Startup 目录运行，不使用管理员权限。
