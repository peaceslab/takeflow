# 本地发布核对单

## 交付前

- [ ] 在空白目录核对最终文件列表。排除本机导出、密钥、私人媒体和运行日志。手工查看截图、动图和视频。
- [ ] 核对根目录、Web 包、README 和发布说明中的版本。检查 MIT、NOTICE 和第三方声明。
- [ ] 在包含 Git 元数据的干净工作区逐项执行下方命令。Chrome 已安装的 Windows 环境可在 PowerShell 中为浏览器测试设置 `$env:PW_CHANNEL="chrome"`。
- [ ] 用独立的测试目录运行 `e2e/release-recovery.spec.ts`，核对并发去重、地址变更拦截、协议锁定和模拟重启恢复。CI 的启动环境检查只核对运行时与包管理器，仍需手动验证双击启动。

- [ ] Windows 和 macOS 启动器、Linux 与 Docker 分别试跑。确认只在宿主机本地访问，停止后端口可释放。
- [ ] 实测至少一个真实渠道。依次验证对话、看图、单张生图、视频任务和语音，记录日期、模型、协议、耗时与异常。先确认费用预算。
- [ ] 备份旧版本数据，在空白浏览器配置导入，核对图片、项目和连线。验证导入重复文件时不覆盖原内容。
- [ ] 记录未验证平台、已知限制和升级注意事项，避免把模拟接口测试计作真实渠道成功。

```sh
pnpm install --frozen-lockfile
pnpm check:release
pnpm typecheck
pnpm test
pnpm lint
pnpm build
pnpm build:examples
pnpm check:api
pnpm test:sdk
pnpm lint:sdk
pnpm exec playwright install chromium
pnpm test:pack
pnpm test:e2e
```

## 仓库开放时由维护者操作

1. 确认仓库名称、可见性、官网及安全报告入口。验证安全报告渠道后再对外宣传。
2. 人工核对首次提交内容，在仓库上确认 CI 通过。设置主分支检查和最小权限。
3. 对已验证的提交创建对应版本标签。预览版勾选预发布，附[版本说明](../CHANGELOG.md)、演示和校验值。确认下载包可独立启动。
4. 在新浏览器中检查 README 链接、动图、Issue 模板及下载流程。
