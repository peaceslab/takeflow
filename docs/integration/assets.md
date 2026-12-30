# 资产和主体

assets.resolve(id) 异步返回可访问地址或 Blob。Blob URL 由预览组件创建并释放。失效时可重试。跨域文件由宿主代理或正确配置 CORS。输入、输出使用稳定 ID，删除节点不会删除源文件。assets.pick 可调用宿主弹窗，upload(file,progress) 上报百分比，save 幂等登记结果。生成服务应先保存原文件，返回对应 asset。主体 images 和 voiceId 均为资产 ID。

默认 IndexedDB 使用独立 records 表。小于 32 MiB 的上传按内容去重，大文件直接存 Blob，不做分片。生产环境断点续传与授权刷新由自定义适配器处理。

