# TakeFlow 技术栈

本地 AI 工作站，以网页应用形式运行：`pnpm dev` 启动后在浏览器里使用。官网：[https://www.takeflow.ai](https://www.takeflow.ai)。

## 当前能力

- 智能体对话、生图、生视频、文字转语音
- 节点画布：文本、图片、视频、音频、全景、提示词反推、工作流片段
- 用户自配 API：OpenAI 兼容渠道、火山方舟、阿里云百炼、可灵、Gemini、Ollama

当前不做：音频克隆、ComfyUI、数字人、参考视频生视频、多轨道剪辑、账号和云同步、桌面安装包。

## 总栈

| 层 | 选择 | 说明 |
| --- | --- | --- |
| 网页框架 | Next.js App Router + TypeScript | 页面和 Route Handler |
| UI | Tailwind CSS | 深色工作台 |
| 状态 | Zustand + TanStack Query | 本地状态和任务轮询 |
| 包管理 | pnpm workspace | 目前应用在 `apps/web` |
| 本机数据 | 浏览器 IndexedDB | 对话、画布、任务、渠道设置 |
| 密钥 | 用户自填 | 存在本机，请求时经 Route Handler 转发 |
| 任务 | 服务端任务文件 + 浏览器任务记录 | 媒体任务刷新后继续查询，文本任务中断后需手动重试 |
| 画布 | `@xyflow/react` | 节点编辑器 |
| 模型接入 | Provider Adapter | 按协议转发，不在页面里直连厂商 |

## 数据

对话、画布和设置存在浏览器 IndexedDB。生成中的服务端任务会写到系统临时目录，进程还在时可以按任务号取回结果。清浏览器数据会丢掉本机记录。

## 本地运行时

项目不打包模型。本机对话走用户自己安装的 Ollama。
