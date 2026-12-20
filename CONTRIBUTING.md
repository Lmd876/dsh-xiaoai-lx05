# Contributing

欢迎提交问题时带上**脱敏后**的版本与现象；欢迎对其他 DSH 版本、其他型号或流式播报的适配经验，但请先读 [docs/SECURITY.md](docs/SECURITY.md) 和 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

## 报告问题前

1. 确认问题复现；说明 Windows 版本、Node.js、Python、xiaogpt、DSH 版本、音箱**硬件型号**（LX05 或其他）和模型路由（不要写账号或密钥）。
2. 运行 `npm test` 看离线测试是否通过。
3. 看 `state/gateway.log`、`state/xiaogpt.err.log`，只截取排障所需的**脱敏**片段。

## 绝不要提交或粘贴

- 小米用户名/手机号/邮箱/密码/验证码、`.mi.token`、Cookie；
- 真实 `mi_did`/`deviceID`/序列号/MAC/IP/主机名或带个人用户名的本地路径；
- `state/` 下的任何内容、`gateway-secret.json`、DSH token；
- `memory/` 中的个人记忆或 `xiaogpt.out.log` 的语音文字；
- 其他能识别你或他人的截图/配置。

提交前请用 `git status` 与 `git diff` 自查。若发现自身秘密曾进入提交历史，请把它视为已泄露：撤销秘密并向仓库维护者请求清理历史；不要只做一次删除提交。

## 代码改动

- Node 代码：保持仅回环网关、Bearer 鉴权、只向 DSH 传最新用户消息；不把完整对话写入默认日志；不扩大 `memory_mcp.mjs` 的访问路径。
- 安全门禁：**不得**为方便给语音会话恢复 shell/通用文件/网络/子代理工具；若你测试的是另一款有屏幕/确认能力的设备，请明确区分并默认关闭。
- 改 `xiaoai.patch.yml` 时请附上 DSH 版本和 `--dump-config` 的工具清单核对；工具 entry id 可能随 DSH 版本变化。
- 运行 `npm ci --omit=dev && npm test`，并说明你是否在真实设备做过验证。
- 不要提交 `node_modules/`、`state/`、`config.local.ps1`、`config.yaml`、`.venv/` 或日志。

## 许可

提交即表示你同意以仓库根目录的 MIT License 授权你的原创贡献；第三方代码/文档保持各自许可并在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 注明。
