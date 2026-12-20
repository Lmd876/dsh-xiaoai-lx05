# Changelog

## [0.1.0] - 2026-12-20

首个公开版本，来自小爱音箱 Play **LX05** 的一次真机部署。

### Added

- `gateway.mjs`：仅回环监听的 OpenAI 兼容网关，连接 `xiaogpt` 与持久 DSH ACP 语音会话；自动生成/校验本地 Bearer 令牌；重启 `resume` 同一会话；设置低延迟 `reasoning_effort`。
- `memory_mcp.mjs`：只读/写共享 `memory/` 的 MCP 服务器（`memory_read`、`memory_write`），限制固定文件和长度。
- `xiaoai.patch.yml`：LX05 语音会话的 DSH 覆盖配置；口语化 persona；禁用 shell、通用文件、网络、子代理等全部内置模型工具。
- Windows 辅助脚本：`config.example.ps1`、`run/stop/status-xiaoai-dsh.ps1`、VBS 隐藏启动、登录自启动安装/卸载、xiaogpt 示例配置、本机小米登录窗口与诊断脚本。
- 文档：部署流程、架构与参考项目、安全模型、真机验收记录、故障排查、贡献指南。
- 离线测试：MCP 工具集合/记忆写入边界 + 网关回环鉴权与模型列表。

### Verified

- LX05 原厂固件；小米原生 TTS；语音链路与播报；原生报时/天气不被拦截。
- 工具列表只有两项记忆工具；语音写入长期记忆并在网关重启后读取；Windows Startup→VBS 冷启动。

### Known limitations

- 只测试 Windows、DSH `0.3.0-rc.4`、xiaogpt `3.24`、LX05。
- 非流式；持续对话模式未做长时验收；小米 ASR 对长句可能截断。详见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。
