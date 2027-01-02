<p align="center">
  <img src="apps/web/public/takeflow-icon.svg" alt="TakeFlow" width="88" height="88" />
</p>

<h1 align="center">TakeFlow</h1>

<p align="center">
  开源 AI 无限画布。在同一张画布上写脚本、排分镜，用自己的模型生成图片和视频。
</p>

<p align="center">
  <a href="https://www.takeflow.ai">官网</a>
  ·
  <a href="README.en.md">English</a>
  ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg" />
  <img alt="Node.js 22.22+" src="https://img.shields.io/badge/node-%3E%3D22.22-brightgreen.svg" />
  <img alt="pnpm 10" src="https://img.shields.io/badge/pnpm-10-orange.svg" />
</p>

TakeFlow 在本机运行。对话、画布、资产和渠道设置存在浏览器 IndexedDB，不需要数据库，也不内置大模型。生成请求由本地服务转发到你配置的渠道。

**v0.1.0-alpha.1 · 桌面预览版**。无需密钥即可打开示例，改写脚本、调整节点、上传素材。运行生成时需配置相应模型，渠道可能收费。

**[让 AI 帮你接入 TakeFlow](https://www.takeflow.ai/developers)** · [离线集成指南](docs/integration/AI-INTEGRATION.md) · [私有素材接入](docs/integration/storage.md) · [独立视频规格引擎](docs/integration/video-specs.md) · [快速启动](docs/start.md) · [配置模型](docs/providers.md) · [常见问题](docs/faq.md) · [路线图](ROADMAP.md)

![TakeFlow 从示例到画布操作演示](docs/screenshots/tour.gif)

[查看静态首页](docs/screenshots/home.png) · [查看分镜画布](docs/screenshots/canvas.png)

在首页选择 **咖啡广告**，即可得到一份独立的三镜分镜画布。双击左侧文本改写场景，选择中间的图片节点生成关键帧，再从右侧视频节点设置运镜。示例不会自动提交生成请求。

![三镜分镜画布](docs/screenshots/canvas.png)

[画布入门及快捷键](docs/canvas.md) · [版本记录](CHANGELOG.md) · [许可说明](NOTICE.md)

## [让 AI 帮你接入 TakeFlow](docs/integration/AI-INTEGRATION.md)

> 请阅读 TakeFlow 官方 AI 集成文档，将 TakeFlow 无限画布接入我的项目，复用我现有的渠道、模型、资产库和品牌设计，保持后续可独立升级。

运行 Studio 后，在左侧选择 **开发者接入**，可切换框架、复制 AI 指令、下载离线资料和本地安装包。

**Studio** 是本地工作站。**SDK** 是嵌入式画布。**Extensions** 供宿主注册可信节点。SDK 当前为未发布的本地预览，支持 React 19、Web Component 和 iframe。

[React](docs/integration/react.md) · [Next.js](docs/integration/nextjs.md) · [Web Component](docs/integration/web-component.md) · [iframe](docs/integration/iframe.md) · [Prism](examples/custom-platform)

## 能做什么

- **智能体对话**：按需调用生图、生视频，支持技能和远程 MCP
- **图片 / 视频生成**：文生、参考图；视频节点可接参考图
- **文字转语音**：按渠道协议生成音频
- **节点画布**：文本、图片、视频、音频、全景、提示词反推、工作流片段
- **本机资产**：生成结果、上传文件、主体库和提示词库
- **自备渠道**：自定义 OpenAI 兼容接口，以及 Token75、漫剧猫、火山方舟、阿里云百炼、可灵、Google Gemini、Ollama

支持本机 ComfyUI 图片和视频工作流。视频节点能否使用参考视频和音频取决于渠道、模型和模式，请在设置中核对视频规格。当前版本不包含音频克隆、数字人、账号体系和云同步。

## 运行

需要 [Node.js](https://nodejs.org/) 22.22+ 和 [pnpm](https://pnpm.io/) 10。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

也可以在 Windows 双击 `Start-TakeFlow.bat`，macOS 运行 `sh Start-TakeFlow.command`。启动器会检查环境、安装依赖并尝试打开浏览器。[容器启动说明](docs/start.md)

打开 [http://127.0.0.1:8300](http://127.0.0.1:8300)。

1. 进入 **设置 → 渠道**
2. 填写服务地址和 API Key，打开渠道开关
3. 拉取或手动添加模型，确认用途和协议，再启用需要的模型

新安装的模型列表为空。Ollama 和 ComfyUI 无需 Key，先测试连接，再分别启用渠道和所需的模型或工作流。

本机对话可接 [Ollama](https://ollama.com/)，默认地址是 `http://127.0.0.1:11434`。

生产环境：

```bash
pnpm build
pnpm --filter web start
```

这套程序需要常驻的 Node 进程。生成任务在请求返回后继续查询，不适合只提供短生命周期函数的托管方式。

## 数据与密钥

升级前请在 **设置 → 画布备份** 导出 .takeflow 文件。备份含全部项目、文件夹、媒体、主体和工作流片段，不含聊天、渠道配置或运行中的任务。建议在空白浏览器配置中导入。重复数据会取消整次导入。请保管好备份，远程链接可能过期。

默认只监听本机 127.0.0.1。浏览器配置、主机名和端口决定数据所在位置。如果以前使用 localhost，请继续使用原地址或先从原地址导出。请勿直接对公网开放服务。

- 对话、画布、任务记录和渠道设置存在当前浏览器
- API Key 由你填写，请求时经本地 Route Handler 转发，不会写进仓库
- 服务端将任务回执和结果保存在 `~/.takeflow/jobs`，可用 `TAKEFLOW_JOB_DIR` 指定目录。Docker Compose 使用命名卷。记录超过 24 小时后失效，后续新任务会触发定期清理。重启后重新打开原画布，有上游任务号时可用原渠道续查。没有回执时请核对渠道记录，工作站不会自动重新提交。
- 清浏览器数据会丢掉本机记录

不要把 `.env`、密钥或本机导出的数据提交到 Git。

## 常用命令

```bash
pnpm typecheck
pnpm test
pnpm lint
pnpm build
```

## 目录

```text
apps/web                 Next.js 应用
docs/adding-a-provider.md  接入新的生图 / 视频协议
TECH_STACK.md            技术栈说明
```

画布请求在浏览器里处理。生成请求经 Route Handler 转发到你配置的渠道。

## 文档

- [架构与代码入口](docs/architecture.md)
- [第三方依赖](docs/third-party.md)
- [发布核对单](docs/releasing.md)
- [技术栈](TECH_STACK.md)
- [接入新协议](docs/adding-a-provider.md)
- [参与贡献](CONTRIBUTING.md)
- [安全说明](SECURITY.md)

## 参与贡献

欢迎提 Issue 和 Pull Request。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE)
