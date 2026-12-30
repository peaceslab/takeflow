# 架构与贡献入口

[Studio 与 SDK 的共享边界及验收记录](architecture-upgrade.md) · [宿主集成指南](integration/AI-INTEGRATION.md)

以下为 Studio 数据路径。嵌入 SDK 有独立的项目和文件适配器，不注册 Studio 的全局 fetch 或 Service Worker。

```mermaid
flowchart LR
  A[首页与画布] --> B[浏览器 IndexedDB]
  B --> C[画布备份文件]
  A --> D[本地 Next.js 服务]
  D --> E[对话与智能体]
  D --> F[媒体协议适配器]
  E --> G[用户配置的服务]
  F --> G
  D --> H[临时任务记录]
```

## 从一次操作读代码

| 希望修改 | 入口 | 需要核对 |
| --- | --- | --- |
| 节点与连线 | [画布组件](../apps/web/src/canvas/components/flow) · [画布逻辑](../apps/web/src/canvas/hooks/flow) | 撤销、重做、刷新后恢复 |
| 选中节点发给 AI | [读取选区](../apps/web/src/canvas/hooks/agent/useCanvasAgent.ts) · [结果格式](../apps/web/src/canvas/lib/result-parser.ts) | 图片、视频首帧、历史附件、失效地址 |
| 流式对话 | [浏览器请求](../apps/web/src/lib/agent-chat.ts) · [服务端](../apps/web/src/app/api/agent/route.ts) | 中断、错误、工具确认 |
| 媒体生成 | [生成接口](../apps/web/src/app/api/generate) · [协议注册表](../apps/web/src/providers/registry.ts) | 任务去重、轮询、超时、费用 |
| 本地数据 | [工作站数据库](../apps/web/src/lib/db.ts) · [画布存储](../apps/web/src/canvas/lib/idb) | 空库、旧库、空间不足和备份恢复 |

## 数据边界

浏览器保存渠道配置、素材及项目数据。画布内本地文件地址依赖当前浏览器，向模型提交媒体时需转换成渠道能读取的内容。用户发起请求后，输入和所选附件可能经本机服务送往配置的外部渠道。服务端临时任务记录无法替代工作区备份。

修改协议见[接入说明](adding-a-provider.md)。浏览器回归见[测试用例](../e2e/workstation.spec.ts)，使用独立的浏览器上下文和测试端口。
