# SDK 架构升级跟踪

- [x] 基线审计。572 个画布文件，Next 路由、全局 fetch 拦截、单例状态及本地数据库耦合。10 个测试通过，AssetLibraryPicker 原有 TS2304。
- [x] 共享命令、文档与迁移
- [x] 共享画布交互层和列表网格，Studio 保留专业工具和文件夹 UI
- [x] 本地与 HTTP 适配器、任务恢复
- [x] 主题、品牌、插槽和扩展
- [x] Web Component 和 iframe
- [x] 构建与分发
- [x] 示例及文档
- [x] 回归与限制复查（见下方未验收范围）

Studio 延续原库和 .takeflow 恢复路径。SDK 使用独立命名空间。禁止就地覆盖旧库。


## 本次交付边界

当前为 0.1.0-alpha.1 本地预览。目标是保留工作站的专业工作流，并让外部团队用一个包完成集成。包内采用多入口，避免预览期协调五个独立的 npm 版本。

| 关注点 | 改造前 | 当前 |
| --- | --- | --- |
| 依赖 | 画布代码集中在 apps/web，直接引用 Next、宿主别名和本地 API | Studio 和外部示例都依赖 @takeflow/react。SDK 不引用 Studio |
| 编辑 | 命令、队列、逆操作、节点快照与交互舞台在应用内部 | 公共 commands、stage。Studio 继续使用原有批处理与工具面板，SDK 编辑器采用文档保存和快照历史 |
| 列表 | Next 查询参数、文件夹、无限查询和卡片耦合 | 两端共用 ProjectGrid。SDK 自有搜索、创建、导入、复制、删除与打开回调，Studio 保留分页和文件夹 |
| 渠道 | 画布直接调用本地生成函数 | Studio 通过 ModelAdapter 和 GenerationAdapter 转接原模型目录与本地执行器。SDK 由宿主提供渠道，默认无生成请求 |
| 存储 | 工作站 IndexedDB、全局 fetch、Service Worker | Studio 保留兼容路径，SDK 使用独立数据库或注入接口，严格模式关闭默认回退 |
| 分发 | 运行整个 Next 应用 | ESM、类型声明、独立 Web Component、iframe 控制协议、可复制示例、受控发布工作流 |

```text
apps/web/src/app/embed/           Studio 嵌入页
apps/web/src/canvas/              工作站专有界面、默认本地服务与兼容导出
packages/react/src/
  commands.ts, batch.ts, flow*.ts 命令、状态变更、批处理和历史
  contracts.ts, document.ts       宿主契约、校验与迁移
  core.ts, adapters.ts            实例、事件、任务、本地和 HTTP
  stage.tsx, runtime.tsx          共享画布、列表网格、Provider 和插槽
  library.tsx, editor.tsx         嵌入式列表与详情
  toolbar.tsx, card.tsx           工具、模型参数、媒体与可信扩展
  elements.tsx, embed.ts          Web Component、消息协议
examples/                         react-basic、nextjs-integration、vanilla-embed、custom-platform
docs/integration/                 人与 AI 的接入指南
docs/openapi/                     可选服务契约
tests/, e2e/                      单元、API 声明、浏览器验收
```

## 本地验收

Windows、Node 24.24.0、pnpm 10.33.2、Chrome。全程模拟生成，没有对外发布。工作区原有的 AssetLibraryPicker 引用已修复。旧测试改为查找当前 tab、富文本输入框和明确的重复导入状态。

| 命令 | 结果 |
| --- | --- |
| pnpm install --frozen-lockfile、pnpm build:sdk | 通过，7 个工作区项目 |
| pnpm check:release、pnpm check:api | 版本、文件、文档、依赖许可清单、SDK 声明快照、依赖方向、OpenAPI 路径通过 |
| pnpm typecheck、pnpm lint、pnpm lint:sdk | 通过 |
| pnpm test、pnpm test:sdk | 工作站 10/10，SDK 13/13。覆盖模拟回执中断、幂等、取消、流式任务、并发、失败前置保存、只读和千节点 JSON 往返 |
| pnpm build、pnpm build:examples | Studio 和四个示例生产构建通过，最小 React 示例特意使用开发版 React 验证 StrictMode |
| pnpm test:e2e | Chrome 21/21，包括 Studio 多标签、示例、备份、渠道、Agent、模拟 Ollama，同一任务号只产生一次调用。覆盖 Prism、React、Web Component、Next.js 前进后退、iframe 握手和实际控制、用户隔离、保存冲突及快捷键 |
| pnpm test:pack | npm pack 后在系统临时目录安装，验证 TSX 编译、esbuild 打包和 Chrome 创建节点，退出时清理 |
| node scripts/test-pack.mjs dist/takeflow-react-0.1.0-alpha.1.tgz | 对 pnpm 生成的实际交付件复验通过 |

包体积为本机构建结果。独立 elements.js 438034 字节，含 React 的最小消费端压缩 JS 437037 字节，pnpm tarball 192795 字节。第三方代码的许可随 dist/THIRD-PARTY.txt 分发。独立脚本与 React 宿主组件请选择其一。

## 尚未验收或未完成

- [ ] Studio 与嵌入端还没有完全统一到同一组高层组件和数据适配器。Studio 仍有全局 fetch、单例状态、独立路由和本地素材实现。嵌入端只有通用创作节点、上传和可信扩展，尚未迁入全部专业节点、分组工具、工作流片段 UI、全景、裁剪、时间线、完整 Agent 和文件夹。保留数据字段不等于提供相应编辑能力。
- [ ] SDK 没有内置生产模型。宿主需提供模型和任务服务。模型能力尚未全部自动转换为控件。部分导航、鉴权及国际化钩子需要宿主组合。主体列表及提示词库仅有基础选择。素材库尚无分片续传和完整的宿主资产写回 UI。
- [ ] 旧版二进制 .takeflow 继续由 Studio 导入。SDK 只接受 JSON 和已解析快照。没有跨域搬运原始 Blob、项目完整历史及活动任务的迁移器。升级测试基于版本 0 的模拟文档和现有工作站备份，尚无已发布旧 SDK 可进行真实双版本安装升级。
- [ ] iframe 默认只接本地工作区。允许列表内站点可请求所有内置能力。未提供多租户服务端授权代理。请勿向不受信任站点开放。HTTP 协议未对真实多语言后端联调。
- [ ] 仅完成 Chrome 功能回归和千节点文档测试。尚未做跨浏览器、长时内存、千节点帧率、大文件压力、全部插件生命周期、全量 Studio 工作流及真实付费渠道测试。未在远端运行 CI、发布 npm、创建 Release、推送或修改其他产品。

[快速开始](integration/quick-start.md) · [AI 接入](integration/AI-INTEGRATION.md) · [发布、升级和回滚](integration/migration.md) · [HTTP 规范](openapi/takeflow-host.yaml)
