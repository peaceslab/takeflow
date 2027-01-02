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
| Token75 | gpt-image-2 默认走对话生图，其他按模型设置 | /v1/videos，JSON 多模态参考 | seed-tts-3 使用 /v1/audio/generations，其他默认 /v1/audio/speech |
| OpenRouter | /api/v1/images，独立图片目录 | /api/v1/videos，独立视频目录 | /api/v1/audio/speech，按模型读取音色 |
| fal | queue.fal.run | 队列与端点输入定义 | 队列与端点输入定义 |
| Replicate | Predictions | Predictions | Predictions |
| OpenAI 兼容 | /v1/images/generations | /v1/videos | /v1/audio/speech |
| 漫剧猫等媒体中转 | /v1/media/generate | /v1/media/generate | /v1/media/generate |
| 火山方舟 | /api/v3/images/generations | /api/v3/contents/generations/tasks | — |
| 百炼 | 千问同步多模态、万相异步文生图与图生图 | video-generation/video-synthesis | Qwen TTS 多模态接口 |
| 可灵 | /v1/images/generations | /v1/videos/text2video 或 image2video | — |
| Gemini 原生 | generateContent | interactions | 支持 Interactions 的 TTS 模型 |

横线表示目前没有对应的专用语音协议。文字对话可用自定义 OpenAI 兼容渠道或本地 Ollama。Ollama 默认地址为 `http://127.0.0.1:11434`，请先在本机启动服务并准备模型。

## 聚合渠道的特殊接口

在「设置 → 渠道 → 模型」核对用途和协议旁的来源。手动选择协议会锁定当前用途与协议，也可以直接点「锁定」。再次拉取目录会保留锁定。点「恢复自动」重新计算协议，用途仍保留。不同渠道的同名模型独立设置。

自动选择优先使用已知的特定渠道规则和官方协议。例如 Token75 的 `gpt-image-2` 走对话生图，`seed-tts-3` 走异步语音。自定义渠道可从模型目录识别已支持的提交路径。例如图片模型声明 `{"endpoints":[{"method":"POST","path":"/v1/media/generate"}]}` 时会选择媒体中转协议。目录不能改写服务器地址。

多个匹配接口会显示「多个接口，待确认」。没有明确声明时会根据渠道、名称或兼容格式建议协议。生成前请用渠道文档核对，尤其是分组专用路由和官转别名。一次生成不会为了找路由而依次试发多个接口。Token75 的 `seedream-5.5-2k` 仍需渠道确认可用路径。

如果鉴权、请求字段、异步查询或结果结构与现有选项不同，请提供脱敏的请求、成功和失败回执，按[新增渠道指南](adding-a-provider.md)添加适配器。

## 协议选择和验证范围

模型目录、鉴权、生成、结果下载分别验证。读取目录不会触发付费生成，也无法证明单个模型有生成权限。拉取不到列表时保留当前配置。自动识别会参考渠道、模型 ID、用途和输出类型。手动锁定的协议在用途相符时保留。用途改变时需要重新核对协议。

- [OpenAI Images](https://developers.openai.com/api/docs/guides/image-generation) 的 GPT 图片模型使用 JSON 生成图像，有参考图时使用 multipart 编辑。每张请求只提交一次。遇到 404、错误回执或缺少结果时，先检查渠道记录，再决定是否调整协议。仅有请求追踪号不会启动轮询。
- [OpenRouter](https://openrouter.ai/docs/guides/overview/multimodal/image-generation) 的图片模型用独立的图片接口，参考图放入 `input_references`。可用分辨率和参考图数量以该模型目录为准。语音模型和音色从独立的[语音目录](https://github.com/OpenRouterTeam/python-sdk/blob/main/src/openrouter/tts.py)读取。已有配置请重新拉取模型。目录未列音色时，客户端省略音色字段，要求指定音色的模型仍可能拒绝请求。
- Gemini 官方生图使用 Google API Key。需要 Bearer 鉴权的中转可选择「Gemini 中转生图」。[Gemini 语音](https://ai.google.dev/gemini-api/docs/speech-generation) 使用 Interactions，画布默认 Kore。仅支持旧版 generateContent 的语音模型需要另行适配。
- 百炼的 [Qwen Image 2.0](https://www.alibabacloud.com/help/en/model-studio/qwen-image-edit-api) 可以直接输入文字，也可以附带一到三张参考图。Qwen Image Edit 需要参考图。万相 2.2 和 2.5 的 i2i 型号通过图生图任务提交，不能用 t2i 型号代替。
- 百炼的 [Qwen TTS](https://www.alibabacloud.com/help/en/model-studio/qwen-tts-api) 使用多模态同步接口。画布提供 Cherry。声音复刻、声音设计和 CosyVoice 需要各自的输入与音色配置。
- fal 的 `fal-ai/bytedance/seedream/v4` 和 `fal-ai/bytedance/seedream/v4.5` 根据是否带图选择 [text-to-image](https://fal.ai/models/fal-ai/bytedance/seedream/v4/text-to-image/api) 或 [edit](https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/api)。`fal-ai/nano-banana` 带图时走 [edit](https://fal.ai/models/fal-ai/nano-banana/edit/api)。已写明任务路径时沿用原路径。上述规则仅适用于 fal。
- [fal](https://fal.ai/docs/api-reference/inference-api/queue/status) 与 [Replicate](https://replicate.com/docs/reference/http/) 按模型输入定义填写文字和音色。Replicate 手动 ID 支持 `owner/name` 或 `owner/name:version`。模型要求额外必填字段时，需要单独配置或扩展适配器。
- 漫剧猫的媒体接口使用提交和查询两步流程，部分 Seedance 官转模型使用火山方舟协议。已结束的任务缺少媒体地址时显示失败。测试连接只检查任务查询接口。

[渠道回归用例](../e2e/provider-compat.spec.ts) 使用模拟请求核对路由、请求参数、任务恢复及错误处理。它们不验证真实密钥、账号分组、生产环境模型可用性和计费。模型清单中的语音用途目前以文字转语音为主，不能据此推断可用语音识别、音乐生成或克隆。

## 第一次验证

1. 先发送简短文字，检查流式回复。看图需要具有视觉输入能力的对话模型。
2. 打开「品牌视觉」示例，选中一张非敏感图片，在画布对话中询问图片内容。确认预览正确、回答能对应图片。
3. 选择一个图片节点，用最低可用成本生成一张，确认能保存和重新打开。需要视频时，先核对时长、比例和计费再提交。
4. 连接测试成功只代表该接口有响应。遇到超时，先检查渠道任务记录，避免重复计费。

密钥保存在当前浏览器。只向信任的地址发送密钥和素材，避免把密钥写入截图、问题报告或仓库。开发新协议见[开发者指南](adding-a-provider.md)。

### Token75 的 GPT-Image-2、MJ 和 Seedream 生图

Token75 的 `gpt-image-2` 默认使用「对话接口生图」，直接向 `/v1/chat/completions` 提交一次，从回复中读取图片。已有配置中自动选择的「OpenAI 生图」会在重新加载时更新。手动锁定的协议保持不变，若遇到 `Invalid URL (POST /v1/images/generations)`，请在渠道设置的模型行选择「对话接口生图」。此项对话路由仅匹配 Token75 的这个 ID。对话接口的实际输出尺寸可能与请求不同。

按[渠道公开目录](https://www.token75.com/api/pricing)，`mj-imagine` 与 `seedream-5.5-1.5k`、`seedream-5.5-2k`、`seedream-5.5-3k` 默认使用「OpenAI 生图」。如果旧配置锁定了其他协议，在设置中检查对应模型行。

- MJ 当前支持文生图。画面比例转换为 `--ar`，已有比例指令时保留原文。仅当渠道明确要求 `/mj/submit/imagine` 时选择「Midjourney Proxy」，并使用该渠道指定的 API 根地址。
- Seedream 按模型后缀固定分辨率，最多使用 10 张参考图。1.5K 和 2K 的像素值参照[火山方舟尺寸表](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=en)，16:9 分别为 2048×1152 和 2816×1584。3K 是中转渠道档位，按 3072 长边换算，最终输出以渠道为准。
- 这几个型号创建失败后不会再向聊天接口发起第二次生成。若出现通用错误，请在渠道日志中用请求 ID 和时间查找原始原因，避免重复付费。


### Token75 的 Seed TTS 3

`seed-tts-3` 使用「Token75 Seed TTS」协议，按 [AIGAS 音频文档](https://aigasapi.com/docs/api/audio) 提交朗读文本和音色 ID，收到任务号后每 3 秒查询一次。单次最多 10,000 个字符。画布提供已验证的示例音色「Seed 默认音色」，不使用 Ash 等 OpenAI 音色。

重新加载后，自动选择的旧版「OpenAI 语音」配置会更新。若曾手动锁定该模型的协议，请在渠道设置中将其改为「Token75 Seed TTS」。
