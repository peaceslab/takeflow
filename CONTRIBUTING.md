# 参与贡献

感谢你考虑为 TakeFlow 做贡献。

## 开发

[架构与代码入口](docs/architecture.md) · [路线图](ROADMAP.md) · [发布核对单](docs/releasing.md)

需要 Node.js 22.22+ 和 pnpm 10。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

提交前请在 Git 工作区根目录运行（`pnpm check:release` 需要 Git 文件清单）：

```bash
pnpm check:release
pnpm typecheck
pnpm test
pnpm lint
pnpm build
pnpm build:examples
pnpm check:api
pnpm lint:sdk
pnpm test:sdk
pnpm exec playwright install chromium
pnpm test:pack
pnpm test:e2e
```

ESLint 检查要求零警告。更改直接依赖后运行 `pnpm notices`，核对许可证清单。浏览器测试会启动单独的服务，请预留 3479、3480 和 3482 端口。

## 品牌资源

更新 `apps/web/public/takeflow-logo.svg` 后运行 `pnpm brand` 生成黑色圆角底的 SVG 图标。Apple 触屏图标和模型参考图在构建时由 SVG 生成，无需提交 PNG 副本。

## 提交改动

1. 从最新的 `main` 开分支
2. 只改和这次问题相关的代码
3. 不要提交 `.env`、API Key、本机导出数据，或 `参考不要上传/` 里的对照项目
4. 用清楚的说明描述改了什么、为什么改
5. 开 Pull Request，等待维护者审核

界面或流程有改动时，请在本地把相关路径走一遍。

## 报告问题

提 Issue 时请写清：

- 你在做什么
- 实际发生了什么
- 期望发生什么
- 系统、浏览器、Node.js 版本
- 能否稳定复现

请不要把 API Key、渠道密钥或私人素材贴到公开 Issue。安全问题见 [SECURITY.md](SECURITY.md)。

## 接入渠道

新增生图或视频协议，请先读 [docs/adding-a-provider.md](docs/adding-a-provider.md)。
