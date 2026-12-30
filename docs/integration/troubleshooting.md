# 排障

- 空白画布先核对父容器高度、React 19 单实例和有效 projectId。直接打开详情不会创建项目。
- PROJECTS_UNAVAILABLE 说明严格模式缺少 projects。NOT_FOUND 时检查站点、用户和工作区。
- CONFLICT 时先导出本地副本，重新加载服务器版本。
- 生成按钮缺失时检查 models.list 的 enabled、generation 和 permissions。TASK_ACTIVE 时查询原任务。超时先核对服务端回执。
- iframe 超时检查源、端口、握手和站点嵌入策略。素材预览失败检查 resolve、授权、内容类型与 CORS。
- 本地修改 SDK 后重新运行 pnpm build:sdk。在 Windows 用已安装 Chrome 时先设置 `$env:PW_CHANNEL="chrome"`。

