# 接入新的图片、视频或语音协议

TakeFlow 按“协议”接入模型，不按单个模型。一个协议描述一种上游接口的调用方式，所有走这种接口的模型共用它。用户在设置页给模型选协议，生成时按协议找到实现。

## 目录

```
apps/web/src/providers/
  protocols.ts      协议的名称和接口路径（纯数据，浏览器端也会读）
  registry.ts       协议实现注册表、内置渠道的测试连接
  types.ts          协议接口与 ProviderError
  media-utils.ts    读参考图、下载结果、尺寸换算等共用工具
  openai-images.ts  OpenAI Images、对话生图、Gemini 中转、OpenRouter 图片
  openai-video.ts   OpenAI /v1/videos（Sora 及兼容中转）
  media.ts          漫剧猫等中转的 /v1/media/generate
  ark.ts            火山方舟 Seedream / Seedance
  dashscope.ts      阿里云百炼通义万相、Qwen TTS
  kling.ts          可灵官方（API Key 或 AccessKey:SecretKey 签 JWT）
  gemini.ts         Gemini 原生生图、视频、Interactions 语音
  token75-audio.ts  Token75 Seed TTS 异步语音
  route-utils.ts    统一路由用的小工具
apps/web/src/app/api/generate/
  audio/route.ts         POST 同步语音或登记语音任务
  audio/query/route.ts   POST 恢复异步语音任务
  image/route.ts         POST 出图（张数在这里并发展开）
  image/query/route.ts   POST 查生图任务
  video/route.ts         POST 创建视频任务
  video/query/route.ts   POST 查视频任务
apps/web/src/app/api/channels/test/route.ts   没有 /models 的内置渠道测试连接
```

浏览器只调用 `/api/generate/*`，密钥随请求带到本地服务端，再由服务端请求上游。

## 接入步骤

1. 在 `protocols.ts` 的 `MEDIA_PROTOCOLS` 里登记一行：

   ```ts
   { id: "foo-video", capability: "video", label: "Foo 视频", path: "POST /v1/videos" },
   ```

   设置页的协议下拉读这里，类型 `ImageProtocolId` / `VideoProtocolId` / `AudioProtocolId` 也从这里推导。这个文件会打进浏览器，只能放纯数据。

2. 在 `providers/` 下新建实现文件，例如 `foo.ts`：

   ```ts
   import { ProviderError, type VideoProvider } from "./types";

   export const fooVideo: VideoProvider<"foo-video"> = {
     id: "foo-video",
     capability: "video",
     async create(auth, request) {
       // 把 request 翻译成上游格式并提交，返回任务 ID
       return { taskId };
     },
     async query(auth, taskId) {
       // 返回 { status: "queued" | "processing" } / { status: "completed", videos } / { status: "failed", error }
     },
   };
   ```

3. 在 `registry.ts` 的 `imageProviders` 或 `videoProviders` 里加一行。第 1 步登记了但这里没实现，会直接编译失败。

4. 如果某个渠道的模型默认就该走这个协议，改 `lib/model-catalog.ts` 的 `CHANNEL_PROTOCOLS` 或 `defaultProtocol`。

## 新增内置渠道

内置渠道是“官方地址 + 一组预设模型 + 固定协议”的组合：

1. `lib/channels.ts`：在 `CLOUD_CHANNEL_IDS` 加 ID，在 `CHANNELS` 加渠道信息（默认地址、控制台链接、预设模型）。有 OpenAI 兼容 `GET /models` 时设 `listModels: true`。
2. `lib/model-catalog.ts`：在 `CHANNEL_PROTOCOLS` 指定这个渠道的生图 / 视频协议。
3. 没有 `/models` 的渠道，在 `registry.ts` 的 `channelTests` 里给一个只验证鉴权的轻量请求。
4. `components/settings-page.tsx`：在 `CHANNEL_NOTES` 写一段接口说明。

设置的存储和读取按 `CLOUD_CHANNEL_IDS` 自动展开，不需要改 `settings-store.ts`。

## 约定

- **生图**：`generate` 每次只出一张。同步接口返回 `{ images }`，异步接口返回 `{ images: [], taskId }` 并实现 `query`。张数由统一路由并发调用。
- **视频**：必须实现 `create` 和 `query`，客户端每 8 秒查一次。任务 ID 是字符串，查询需要额外信息时可以编码进去（参考 `kling.ts` 的「接口/ID」）。
- **错误**：上游报错时抛 `ProviderError(message, status)`，`message` 会直接显示给用户，尽量用上游自己的错误文案。
- **参考图**：`references` / `images` 是 http(s) 地址或 data URL。上游要原始字节或 base64 时用 `media-utils.ts` 的 `readMedia` / `readMediaBlob`。
- **需要密钥才能下载的结果**：用 `downloadAsDataUrl` 在服务端取回再交给浏览器，不要把带密钥的链接返回给页面。
- **参数范围**：分辨率、时长等选项表在 `lib/image-models.ts`、`lib/video-models.ts`（`VIDEO_RULES`），按模型名配置；没有配置的模型用通用范围，由上游校验。
- 协议文件只做请求翻译和结果解析，不要读写设置或 IndexedDB。

## 语音接入与回归

异步语音实现 `AudioProvider` 并在 `registry.ts` 的 `queuedAudio` 注册，创建和恢复任务使用同一张表。同步语音在 `QueuedAudioId` 中排除，在 `generation-jobs.ts` 的 `executeAudioGeneration` 中分发。画布在 `canvas/lib/idb/local-generate.ts` 中定义各协议音色。新增模型规则时同时覆盖默认选择、手动锁定、同名模型跨渠道和旧配置恢复。

运行 `pnpm exec playwright test e2e/provider-compat.spec.ts` 检查模拟协议。新增协议至少模拟创建成功、业务错误和无结果的终态，异步协议再覆盖轮询与恢复。不要依赖真实密钥做回归。

## 源码对照和回归场景

下表记录适配时核对的开源实现。链接指向上游分支，接口可能随版本变化。项目没有引入这些仓库的运行时依赖。修改适配器时用模型 ID、实际请求路径、参数和返回状态做断言，密钥和真实素材不要写入测试。

| 平台 | 参考实现 | 在 TakeFlow 中检查的行为 |
| --- | --- | --- |
| OpenRouter | [官方图片 SDK](https://github.com/OpenRouterTeam/python-sdk/blob/main/src/openrouter/images.py)、[语音参数](https://github.com/OpenRouterTeam/python-sdk/blob/main/src/openrouter/components/speechvoiceparameter.py)、[LiteLLM 图片适配](https://github.com/BerriAI/litellm/blob/main/litellm/llms/openrouter/image_generation/images_api_transformation.py) | 使用同步图片接口，传比例、分辨率、质量和单张数量。语音从模型输出能力的 supported_parameters.voice.values 读取，模型切换后过滤旧音色。 |
| fal | [官方队列](https://github.com/fal-ai/fal-js/blob/main/libs/client/src/queue.ts)、[LobeHub 路由](https://github.com/lobehub/lobehub/blob/canary/packages/model-runtime/src/providers/fal/endpoint.ts)、[Vercel AI SDK](https://github.com/vercel/ai/blob/main/packages/fal/src/fal-image-model.ts) | 先选择任务端点，再取对应输入定义。保留显式路径，分辨率枚举保留原大小写，拒绝超出上限的参考图。只有缺少完整轮询地址时才按命名空间和任务号构造地址。 |
| 阿里云百炼 | [LobeHub 千问与万相适配](https://github.com/lobehub/lobehub/blob/canary/packages/model-runtime/src/providers/qwen/createImage.ts)、[百炼文档](https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference) | 同步多模态直接解析 output.choices，异步接口按任务号查询。编辑指令之前按输入顺序逐张传图。 |
| 火山方舟 | [官方图片 SDK](https://github.com/volcengine/volcengine-python-sdk/blob/master/volcenginesdkarkruntime/resources/images/images.py)、[官方视频任务](https://github.com/volcengine/volcengine-python-sdk/blob/master/volcenginesdkarkruntime/resources/content_generation/tasks.py)、[LiteLLM 方舟适配](https://github.com/BerriAI/litellm/blob/main/litellm/llms/volcengine/image_generation/transformation.py) | 区分顶层错误、逐张结果和任务状态。没有可用图片时保留单张失败信息。任务已过期或返回错误时停止等待。 |

这些实现可用于核对通用协议。中转渠道的模型别名、路径和分组权限仍需用该渠道自己的证据核实。不能从方舟的模型路径推断 Token75 中同名型号的路由。
