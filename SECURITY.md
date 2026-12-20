# Security Policy

本项目把住在生活空间里的语音入口接到带记忆的 AI 助手，默认按**最小权限**设计：语音专用 DSH 会话不应拥有 shell、联网、通用文件或子代理工具，只应有 `memory_read` / `memory_write` 两种受限记忆工具。

- 完整威胁模型、数据流、凭据边界与已知限制：[docs/SECURITY.md](docs/SECURITY.md)。
- 如发现本仓库代码/默认配置的安全问题，请使用 GitHub 仓库 **Security → Report a vulnerability** 私密报告，不要在公开 Issue 中贴令牌、账号、设备标识、完整日志或个人记忆。
- 若怀疑某个 token/密码曾泄露：立即在对应服务端撤销/更换它；仅从 Git 最新提交删除并不等于撤销。小米登录态还应在手机/官网退出后删除本机 `.mi.token`；本地网关令牌删除 `state/gateway-secret.json` 并重启即可重新生成。
- 这是社区实验项目，没有漏洞响应 SLA，也不对小米/DSH/上游依赖的安全问题作出保证。
