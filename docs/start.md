# 从下载到第一张画布

使用桌面 Chrome 或 Edge，准备 Node.js 22.22+ 和 pnpm 10。没有 pnpm 时，在终端运行 `npm install -g pnpm@10.33.2`。首次安装依赖需要网络。解压完整源码，保留目录结构。

| 平台 | 从项目根目录启动 |
| --- | --- |
| Windows | 双击 `Start-TakeFlow.bat` |
| macOS | 终端运行 `sh Start-TakeFlow.command`。如需双击，先执行 `chmod +x Start-TakeFlow.command` |
| Linux | 运行 `node scripts/start.mjs` |

启动器检查运行环境和端口（默认 8300），按锁文件安装依赖，启动开发服务，再尝试打开 [本地首页](http://127.0.0.1:8300)。保留终端，按 Ctrl+C 停止。只检查环境可用 `node scripts/start.mjs --check`。支持通过 `--port <端口>` 或 `PORT=<端口>` 自定义端口。

## 不填密钥，先体验

1. 在首页点击「咖啡广告」，等待三个镜头展开。每行由文本、图片、视频三个节点组成。
2. 双击文本，改写镜头。双击空白处打开节点菜单，按 Esc 退出。
3. 从 Logo 菜单返回画布列表，再次打开已保存项目。重复点击首页示例会创建另一份副本。
4. 从设置导出画布备份。需要生成内容时再按[渠道配置](providers.md)启用模型。

## 可选的 Docker 方式

在根目录执行 `docker compose up --build`，打开上面的本地首页。运行 `docker compose down` 停止。首次构建需下载基础镜像和依赖。本机版和容器版共用端口，先停止其中一个。

浏览器仍负责保存工作区。容器重建可能丢失未完成任务的临时记录，先等待任务完成并备份。容器中的 127.0.0.1 指容器自身，连接宿主机 Ollama 需使用容器可达的地址。此配置面向单机使用，宿主机只映射回环地址。

更多问题见 [FAQ](faq.md)。
