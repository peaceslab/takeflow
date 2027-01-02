# 安全说明

## 支持范围

当前维护的是 `main` 分支上的最新代码。

## 密钥与本机数据

TakeFlow 是本地工作站。API Key 和渠道配置由使用者自己填写，保存在本机浏览器中，请求时经本地服务转发。

任务文件默认位于 `~/.takeflow/jobs`，Docker Compose 使用命名卷。目录可能包含媒体、签名链接和上游错误详情，请限制访问并避免公开分享。超过 24 小时的记录在后续任务触发清理时移除，停用服务后可能继续保留。

请不要：

- 把 `.env`、API Key 或渠道密钥提交到仓库
- 把密钥、Token 或私人素材贴到公开 Issue、讨论或 Pull Request
- 在截图或日志里带上完整密钥

## 报告漏洞

如果你发现安全问题，请不要先开公开 Issue。

仓库公开后，请使用 GitHub 的 **Security → Report a vulnerability** 私下报告。报告里请写清影响范围、复现步骤和你建议的修复方式。不要附上真实密钥。

官网：[https://www.takeflow.ai](https://www.takeflow.ai)
