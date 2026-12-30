# 升级与回滚

先在 Studio 设置导出 .takeflow，保留原始媒体。在新浏览器配置预检恢复，原地址及旧库保持不变。SDK 另用 takeflow-sdk 前缀。fromStudioSnapshot 接受已解析的 project、nodes、edges 和可选 assets、workflowSnippets，返回新文档，不解析二进制备份。保留节点行与未知字段，资产文件和本地 URL 需宿主迁移。迁移失败停止写入，回原版本、原站点恢复。

宿主固定精确版本和锁文件，用 pnpm outdated 检测更新，开启 Dependabot 的 npm 每周 PR。审阅包 CHANGELOG，先用副本和模拟渠道跑回归，再升级生产。失败时恢复旧锁文件、旧包及匹配的数据副本。不要在运行时拉取 main。

仓库验证用 pnpm build:sdk、pnpm check:api、pnpm test:sdk、pnpm build:examples、pnpm build、pnpm test:e2e 和 pnpm test:pack。声明变化经人工核对后运行 node scripts/sdk-api.mjs --update 并审阅差异。版本准备使用 pnpm version:sdk 0.1.0-beta.1 "变更说明"。正式分发前配置 npm-production 必审环境和 NPM_TOKEN，核对 scope 所有权。手动工作流仅在 main 接受指定版本，alpha、beta 与稳定版分别对应 alpha、beta 和 latest。

