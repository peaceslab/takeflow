# 让 AI 帮你接入 TakeFlow

可交给 Codex、Claude Code 或 Cursor 的任务

> 请阅读 TakeFlow 官方 AI 集成文档，将 TakeFlow 无限画布接入我的项目，复用我现有的渠道、模型、资产库和品牌设计，保持后续可独立升级。

先查看接入页提供的 manifest.json，核对安装包版本与 SHA-256。按[存储接入示例](storage.md)选择本地、宿主文件服务或私有桶。

独立集成视频模型能力时使用 [@takeflow/models](video-specs.md)。宿主在服务端加载可信配置并复核输入，用户端仅负责展示可选项。

## 实施顺序

1. 先读宿主路由、登录态、租户、权限、渠道选择、任务查询和资产上传实现。检查 React 版本、锁文件和样式隔离要求。React 19 直接用组件。其他框架选 [Web Component](web-component.md) 或 [iframe](iframe.md)。
2. 当前包尚未公开发布。在仓库按[快速开始](quick-start.md)生成 tarball，再到宿主安装。确认 `pnpm why react` 只解析宿主 React。无需复制源码或改 tsconfig paths。Next App Router 的回调、路由 hooks 和适配器放在客户端边界内。
3. 本地体验只需 TakeFlow。宿主导航建议分别挂载 CanvasLibrary 和 CanvasEditor，用 onOpenProject、onBack 接管路由。进入详情前确保项目存在，切换身份前等保存完成，按用户与工作区重建 Provider。不要把全局账号写到模块单例。
4. 宿主严格模式必须提供 projects。需要 AI 时提供 models 和 generation。已有任务服务可单独提供 tasks。需要文件时提供 assets，主体与提示词分别用 subjects 和 prompts。其余接口均可选。只想替换部分能力时可显式选用 createLocalAdapters(userId, workspaceId) 返回的具体字段。宿主多用户项目优先使用已鉴权的服务。
5. 下面是可复制的 HTTP 方案。先按 [OpenAPI](../openapi/takeflow-host.yaml) 实现同源服务，沿用宿主会话，由服务端检查权限。若宿主已有不同协议，按[参考实现](../../examples/custom-platform/host.js)直接实现接口，不必新建服务。

```tsx
"use client";
import {TakeFlow, createHttpAdapter, type TakeFlowConfig} from "@takeflow/react";
const config: TakeFlowConfig = {
  strictHost: true,
  brand: {name:"Prism",logo:"/logo.svg",logoDark:"/logo-dark.svg"},
  theme: {library:"light",editor:"dark",tokens:{accent:"#6454ed",radius:"12px"}},
  features: {settings:false,assetLibrary:true,subjectLibrary:true},
  adapters: createHttpAdapter({baseUrl:"/api/takeflow"})
};
export default function Boards(){
  return <main style={{height:720}}><TakeFlow config={config}/></main>;
}
```

6. SDK 默认没有 Studio 首页、侧栏和渠道设置。不要引入 apps/web、@canvas、内部 dist 路径、服务工作线程或 Studio 数据库。不要导入 main 分支的运行时代码。只用 exports。遵守 [安全边界](security.md)。
7. 在宿主运行类型检查、生产构建和浏览器测试。创建、改名、连线、保存、刷新、回退。检查两个实例、两种主题和用户切换。用模拟服务提交一次，刷新后只允许查询原渠道，检查同一幂等键只有一次上游提交。确认结果能在宿主资产库中再次插入。仓库命令及版本回退见[迁移](migration.md)。

## 验收前阅读

[已实现范围与差距](../architecture-upgrade.md) · [模型](models.md) · [资产](assets.md) · [项目](projects.md) · [事件](events.md) · [扩展](plugins.md) · [排障](troubleshooting.md)

