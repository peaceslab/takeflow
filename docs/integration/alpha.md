# TakeFlow SDK 0.1.0-alpha.1

本地候选包。未上传 npm。支持 React 19、Next.js 客户端组件、独立 Web Component 和托管 iframe。Studio 数据和 SDK 本地项目分别保存。默认可编辑、本地保存、重新打开，生成需要宿主渠道。

## 五分钟验收

1. 核对 SHA256SUMS.txt。解压离线包，将 llms-full.txt 和 manifest.json 交给助手，从 docs/integration/AI-INTEGRATION.md 开始。
2. React 项目在解压目录安装 pnpm add ./takeflow-react.tgz，复制 examples/react-basic/app.jsx。若只下载带版本号的独立包，请按实际文件名安装。保持锁文件。
3. 非 React 项目将 elements.js、demo.html、THIRD-PARTY.txt 同放在静态目录，通过 localhost 或 HTTPS 打开 demo.html。iframe 依赖运行中的 Studio。
4. 创建、编辑并刷新画布，切换项目检查隔离。真实接入前用模拟渠道验证任务恢复与资产权限。私有桶需配置跨域，签名和凭据留在宿主服务端。
5. 升级前备份数据。遇到回归恢复旧依赖与匹配的项目副本。Alpha 阶段请锁定精确版本。

## 维护者

在仓库执行 pnpm prepare:alpha，输出位于 dist/版本号。公开发布前核对 npm scope、审核环境与已验证的提交，使用现有受审工作流和 alpha 标签。该命令只构建和验证本地文件。
