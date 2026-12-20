# Third-party notices / 第三方声明

本仓库的原创代码与文档以根目录 [LICENSE](LICENSE) 的 MIT 许可发布。下列第三方项目由各自作者发布并保留全部权利；本仓库**不内嵌**它们的源代码或二进制，运行时通过 npm / pip 安装它们，或与已安装的宿主程序交互。各项目的许可证以其仓库/发行包为准。

## 运行时直接依赖（Node）

| 包 / 项目 | 版本（验证时） | 许可 | 上游 |
|---|---|---|---|
| `@agentclientprotocol/sdk` | 0.21.x（npm 0.21.0 约束） | Apache-2.0 | <https://github.com/agentclientprotocol/typescript-sdk> |
| `@modelcontextprotocol/sdk` | 1.32.3 | MIT（以包内 LICENSE 为准） | <https://github.com/modelcontextprotocol/typescript-sdk> |
| `zod` | 4.6.x | MIT | <https://github.com/colinhacks/zod> |

运行 `npm ci` 还会安装上表包的传递依赖；完整列表、版本和 integrity 见 [package-lock.json](package-lock.json)。`npm` 不会把依赖复制进本仓库；`node_modules/` 已忽略。若再分发安装产物/发布包，请保留依赖各自的 LICENSE。

## 运行时外部程序与 Python 包

| 组件 | 用途 | 许可 / 说明 |
|---|---|---|
| [yihong0618/xiaogpt](https://github.com/yihong0618/xiaogpt) 3.24 | 通过 pip 安装在独立 venv：小米云对话轮询、触发词、原生 TTS 播放 | MIT；见其仓库 LICENSE。本仓库不修改/分发 xiaogpt 源码，仅提供配置与本地网关。 |
| [Yonsm/MiService](https://github.com/Yonsm/MiService)（PyPI `miservice` 3.0.1） | xiaogpt 的小米登录与 MiNA/MIoT 访问 | MIT |
| `republic` 0.6.1、`aiohttp`、`rich`、`tetos`、`truststore` 等 | xiaogpt/登录测试的传递依赖 | 各自许可；随 pip 安装包分发，详见 venv 中各 `.dist-info` |
| DeepSeek Harness Desktop 及内置 `dsh-acp` / `dsh`、`@deepseek-ai/*` 包 | 提供 ACP 会话、模型路由、MCP 挂载与记忆宿主；不是本仓库分发物 | 以你合法安装的 DSH 的许可/条款为准；本仓库只调用其公开的进程/协议接口 |
| 小爱音箱 Play（LX05）原厂固件、小米云 API、小爱原生 TTS | 语音识别、家控、语音合成 | 小米的相关服务条款与隐私政策适用；本项目不提供官方授权或 SLA |

## 调研与设计灵感（未复制代码）

- [duhow/xiaoai-patch](https://github.com/duhow/xiaoai-patch)（GPL-3.0）——用于确认 LX05 的加密/签名校验与刷机风险；未采用/未拷贝其补丁或镜像。
- [idootop/open-xiaoai](https://github.com/idootop/open-xiaoai)（MIT，已归档）与 [OMSociety/dsh-xiaoai-bridge](https://github.com/OMSociety/dsh-xiaoai-bridge)（MIT）——评估了“刷机接管音频后直连 DSH”的路线；本仓库未采用其代码，也没有包含固件补丁。
- [open-speaker-llm/xiaomi_ai_llm](https://github.com/open-speaker-llm/xiaomi_ai_llm)（MIT）——借鉴“原生优先、只把开放问题交给 LLM”的架构思路；其支持机型不含 LX05，本仓库未拷贝其代码。
- [idootop/mi-gpt](https://github.com/idootop/mi-gpt)（MIT，已归档）——早期小爱接入大模型的代表性项目；仅作为背景参考。

## 商标

Xiaomi、小爱同学、XiaoAi、DeepSeek、DeepSeek Harness 等名称/标志属于各自权利人。本项目为非官方社区实验，不使用其标志暗示官方背书或合作。若你是权利人并认为某个引用不妥，请通过仓库 Issue 联系维护者调整。
