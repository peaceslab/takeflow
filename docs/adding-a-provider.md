# 接入新的生图 / 视频协议

TakeFlow 按“协议”接入模型，不按单个模型。一个协议描述一种上游接口的调用方式，所有走这种接口的模型共用它。用户在设置页给模型选协议，生成时按协议找到实现。

## 目录

```
apps/web/src/providers/
  protocols.ts      协议的名称和接口路径（纯数据，浏览器端也会读）
  registry.ts       协议实现注册表、内置渠道的测试连接
  types.ts          协议接口与 ProviderError
  media-utils.ts    读参考图、下载结果、尺寸换算等共用工具
  openai-images.ts  OpenAI Images（含 Gemini 走 chat/completions 的兼容）
  openai-video.ts   OpenAI /v1/videos（Sora 及兼容中转）
  media.ts          漫剧猫等中转的 /v1/media/generate
  ark.ts            火山方舟 Seedream / Seedance
  dashscope.ts      阿里云百炼通义万相
  kling.ts          可灵官方（API Key 或 AccessKey:SecretKey 签 JWT）
  gemini.ts         Gemini 原生 generateContent / Omni 视频
  route-utils.ts    统一路由用的小工具
apps/web/src/app/api/generate/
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

   设置页的协议下拉读这里，类型 `ImageProtocolId` / `VideoProtocolId` 也从这里推导。这个文件会打进浏览器，只能放纯数据。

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
