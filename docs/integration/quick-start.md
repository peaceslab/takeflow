# 本地预览

Node 22.22+、pnpm 10.33.2、现代桌面浏览器。在 TakeFlow 根目录执行

```sh
pnpm install --frozen-lockfile
pnpm build:sdk
pnpm --filter @takeflow/react pack --pack-destination dist
pnpm --filter takeflow-example-react-basic dev
```

示例地址 http://127.0.0.1:3480 。把示例名换为 takeflow-example-custom-platform 或 takeflow-example-vanilla-embed，一次启动一个。Next 示例用 `pnpm --filter takeflow-example-nextjs-integration dev`。Studio 用 `pnpm dev`。

在已有 React 19 和 React DOM 19 的宿主中执行 `pnpm add /absolute/path/to/takeflow-react-0.1.0-alpha.1.tgz`，路径以 pack 输出为准。正式发布后才可用 `pnpm add @takeflow/react`。本地编辑无需服务或密钥。模型生成需显式连接服务。

[最小组件](react.md) · [宿主接入](AI-INTEGRATION.md)

