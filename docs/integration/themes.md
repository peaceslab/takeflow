# 主题

theme.library 和 theme.editor 独立选择 light、dark、system 或 custom。custom 以浅色为基础。配置示例见 [AI 接入](AI-INTEGRATION.md)。tokens 键对应 --tf- 前缀，可设置 bg、card、node、text、muted、border、accent、selected、hover、button、input、popup、menu、grid、edge、minimap、toolbar、sidebar、scrollbar、font、radius、shadow。

依赖现代浏览器 CSS @scope。React 组件内用 CanvasPortal 渲染到当前实例，portalContainer 可指定宿主容器。Web Component 额外使用 Shadow DOM。

