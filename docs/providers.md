# 配置第一个模型

在「设置 → 渠道」选择服务商，填写服务商提供的地址和密钥，保存后测试。可拉取列表时选择要用的模型，否则手动填入准确的模型 ID。检查用途、协议和启用状态，再回到创作页选择该模型。

## 如何选协议

依据服务商给出的接口路径选择。下表整理自[协议定义](../apps/web/src/providers/protocols.ts)，描述客户端已实现的接口。某个模型是否有权限、支持参考图或允许指定分辨率，取决于该模型和账号。

| 接口类型 | 图片 | 视频 | 语音 |
| --- | --- | --- | --- |
| OpenAI 兼容 | /v1/images/generations | /v1/videos | /v1/audio/speech |
| 媒体中转 | /v1/media/generate | /v1/media/generate | /v1/media/generate |
| 火山方舟 | /api/v3/images/generations | /api/v3/contents/generations/tasks | — |
| 百炼 | image-generation/generation | video-generation/video-synthesis | — |
| 可灵 | /v1/images/generations | /v1/videos/text2video 或 image2video | — |
| Gemini 原生 | generateContent | interactions | — |

横线表示目前没有对应的专用语音协议。文字对话可用自定义 OpenAI 兼容渠道或本地 Ollama。Ollama 默认地址为 `http://127.0.0.1:11434`，请先在本机启动服务并准备模型。

## 第一次验证

1. 先发送简短文字，检查流式回复。看图需要具有视觉输入能力的对话模型。
2. 打开「品牌视觉」示例，选中一张非敏感图片，在画布对话中询问图片内容。确认预览正确、回答能对应图片。
3. 选择一个图片节点，用最低可用成本生成一张，确认能保存和重新打开。需要视频时，先核对时长、比例和计费再提交。
4. 连接测试成功只代表该接口有响应。遇到超时，先检查渠道任务记录，避免重复计费。

密钥保存在当前浏览器。只向信任的地址发送密钥和素材，避免把密钥写入截图、问题报告或仓库。开发新协议见[开发者指南](adding-a-provider.md)。
