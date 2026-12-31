# 配置第一个模型

在「设置 → 渠道」选择服务商，填写服务商提供的地址和密钥，保存后测试。可拉取列表时选择要用的模型，否则手动填入准确的模型 ID。检查用途、协议和启用状态，再回到创作页选择该模型。

## 视频模型的规格与计费

在「设置 → 渠道 → 模型」点击模型下方的「视频规格」。例如渠道明确限制在 480p 和 30 秒，就只勾选 480p，时长填 `30`。填 `4-30` 表示 4 到 30 秒之间的整数，填 `5,10` 仅提供两个选项。清空对应设置后保存，即可恢复自动识别。手动设置按渠道和模型 ID 保存。

拉取 Token75 模型列表时，工作站会匿名读取[公开价格目录](https://www.token75.com/api/pricing)，按精确 ID 匹配视频说明和计费字段。公开数据可能缓存一小时，连接失败时沿用已保存的规格或内置快照。其他兼容渠道可提供模型标题、supported_resolutions、supported_durations 和 billing_unit。缺少准确规格时会沿用模型系列或通用参数，提交前请向渠道确认。

打开「按分辨率设置时长和参考素材」可指定不同档位允许的秒数、参考图片、视频和音频上限与声音开关。需要批量调整时使用「管理视频规格」，支持筛选、模板复制和 JSON 预览导入。每个模型可恢复最近十个版本的配置。详情见[规格管理与接入](integration/video-specs.md)。

按次计费的模型也可能支持多个时长。计费单位、固定输出规格、最长时长是不同条件。用量示例和推荐时长不能确定可选秒数。价格和最终扣费以渠道为准，工作站不会通过付费试生成来探测限制。

## 如何选协议

依据服务商给出的接口路径选择。下表整理自[协议定义](../apps/web/src/providers/protocols.ts)，描述客户端已实现的接口。某个模型是否有权限、支持参考图或允许指定分辨率，取决于该模型和账号。

| 接口类型 | 图片 | 视频 | 语音 |
| --- | --- | --- | --- |
| Token75 | OpenAI 兼容 | /v1/videos，JSON 多模态参考 | /v1/audio/speech |
| OpenRouter | — | /api/v1/videos，独立视频目录 | — |
| fal | queue.fal.run | 队列与端点输入定义 | queue.fal.run |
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

### Token75 的 MJ 和 Seedream 生图

按[渠道公开目录](https://www.token75.com/api/pricing)，`mj-imagine` 与 `seedream-5.5-1.5k`、`seedream-5.5-2k`、`seedream-5.5-3k` 默认使用「OpenAI 生图」。如果旧配置锁定了其他协议，在设置中检查对应模型行。

- MJ 当前支持文生图。画面比例转换为 `--ar`，已有比例指令时保留原文。仅当渠道明确要求 `/mj/submit/imagine` 时选择「Midjourney Proxy」，并使用该渠道指定的 API 根地址。
- Seedream 按模型后缀固定分辨率，最多使用 10 张参考图。1.5K 和 2K 的像素值参照[火山方舟尺寸表](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=en)，16:9 分别为 2048×1152 和 2816×1584。3K 是中转渠道档位，按 3072 长边换算，最终输出以渠道为准。
- 这几个型号创建失败后不会再向聊天接口发起第二次生成。若出现通用错误，请在渠道日志中用请求 ID 和时间查找原始原因，避免重复付费。
