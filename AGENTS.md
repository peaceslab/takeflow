# TakeFlow

接入宿主时从 docs/integration/AI-INTEGRATION.md 开始。只依赖 package.json exports。Studio 专属路由、数据库和密钥逻辑留在 apps/web。不要把外部宿主导入 packages/react。

运行 pnpm install --frozen-lockfile、pnpm build:sdk、pnpm check:api、pnpm test:sdk、pnpm typecheck、pnpm test、pnpm lint、pnpm lint:sdk、pnpm build、pnpm build:examples、pnpm test:e2e 和 pnpm test:pack。用独立上下文和模拟渠道。变更公共 API 前核对旧客户端并记录迁移说明。未经授权不发布、不访问付费模型、不改用户原库。
