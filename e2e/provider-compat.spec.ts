import { expect, test } from "@playwright/test";
import { POST as discover } from "../apps/web/src/app/api/openai/models/route";
import { POST as pollAudio } from "../apps/web/src/app/api/generate/audio/query/route";
import { parseOpenAIModels } from "../apps/web/src/lib/custom-channels";
import {
  executeAudioGeneration,
  executeImageGeneration,
} from "../apps/web/src/lib/generation-jobs";
import {
  defaultProtocol,
  mergeFetchedModels,
  normalizeCatalog,
} from "../apps/web/src/lib/model-catalog";
import { MEDIA_PROTOCOLS } from "../apps/web/src/providers/protocols";
import {
  findImageProvider,
  findQueuedAudioProvider,
  findVideoProvider,
} from "../apps/web/src/providers/registry";
import {
  mediaAudio,
  mediaImage,
  mediaVideo,
} from "../apps/web/src/providers/media";

const auth = { apiKey: "mock", baseUrl: "https://mock.invalid/v1" };
const img = "https://assets.invalid/result.png";
const audio = "https://assets.invalid/audio.mp3";
const image = {
  auth,
  model: "gpt-image-2",
  prompt: "test",
  protocol: "openai-images",
  count: 1,
  ratio: "16:9" as const,
  resolution: "1K" as const,
  quality: "low" as const,
  references: [] as string[],
};
function post(data: unknown) {
  return new Request("https://local.invalid", {
    method: "POST",
    body: JSON.stringify(data),
  });
}
const original = globalThis.fetch;
test.beforeEach(() => {
  globalThis.fetch = async () => {
    throw Error("Unexpected network request");
  };
});
test.afterEach(() => {
  globalThis.fetch = original;
});

test("every declared adapter is reachable and same-name models follow their own channel", () => {
  for (const p of MEDIA_PROTOCOLS) {
    if (p.capability === "image")
      expect(findImageProvider(p.id)?.id).toBe(p.id);
    if (p.capability === "video")
      expect(findVideoProvider(p.id)?.id).toBe(p.id);
    if (p.capability === "audio" && !p.id.endsWith("-speech"))
      expect(findQueuedAudioProvider(p.id)?.id).toBe(p.id);
  }
  for (const [channel, expected] of Object.entries({
    token75: ["chat-image", "token75-video", "token75-audio"],
    manju: ["media-image", "media-video", "media-audio"],
    openrouter: ["openrouter-image", "openrouter-video", "openrouter-speech"],
    openai: ["openai-images", "openai-video", "openai-speech"],
    custom: ["openai-images", "openai-video", "openai-speech"],
    gemini: ["gemini-image", "gemini-video", "gemini-speech"],
    ark: ["ark-image", "ark-video", "openai-speech"],
    dashscope: ["dashscope-image", "dashscope-video", "openai-speech"],
    fal: ["fal-image", "fal-video", "fal-audio"],
    replicate: ["replicate-image", "replicate-video", "replicate-audio"],
    kling: ["kling-image", "kling-video", "openai-speech"],
  })) {
    expect(
      [
        defaultProtocol(channel, "image", "gpt-image-2"),
        defaultProtocol(channel, "video", "video"),
        defaultProtocol(channel, "audio", "seed-tts-3"),
      ],
      channel,
    ).toEqual(expected);
  }
  const pinned = normalizeCatalog(
    [
      {
        id: "gpt-image-2",
        source: "manual",
        capability: "image",
        protocol: "openai-images",
        protocolPinned: true,
      },
    ],
    "token75",
  );
  expect(pinned[0].protocol).toBe("openai-images");
});

test("catalog reads typed outputs and preserves saved rows on empty sync", async () => {
  const models = parseOpenAIModels({
    data: [
      {
        model_id: "one",
        type: "model",
        metadata: { category: "text_to_speech" },
      },
      {
        model_name: "two",
        architecture: { output_modalities: ["text", "image"] },
      },
      {
        id: "three",
        output_modalities: [{ type: "video" }, { type: "audio" }],
      },
      { id: "one" },
    ],
  });
  const saved = mergeFetchedModels([], models, "manju").models;
  expect(saved.map((m) => m.protocol)).toEqual([
    "media-audio",
    "media-video",
    "media-image",
  ]);
  expect(mergeFetchedModels(saved, [], "manju").models).toEqual(saved);
  const changed = mergeFetchedModels(
    [{ ...saved[0], protocolPinned: true }],
    [{ id: "one", type: "video" }],
    "manju",
  );
  expect(changed.models[0].protocol).toBe("media-video");
  expect(changed.models[0].protocolPinned).toBeFalsy();
  globalThis.fetch = async () =>
    Response.json({ error: { message: "no access" } });
  expect(await (await discover(post(auth))).json()).toMatchObject({
    ok: false,
    error: "no access",
  });
  globalThis.fetch = async (url) =>
    Response.json({ data: [{ id: String(url).split("/").at(-2) }] });
  const list = await (
    await discover(post({ ...auth, baseUrl: "https://openrouter.ai/api/v1" }))
  ).json();
  expect(list.models).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "images", type: "image" }),
      expect.objectContaining({ id: "videos", type: "video" }),
    ]),
  );
});

test("OpenAI GPT Image sends standard JSON or multipart; OpenRouter sends references in its own shape", async () => {
  const calls: { url: string; body: unknown }[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
    });
    return Response.json({ data: [{ url: img }] });
  };
  await executeImageGeneration({ ...image, model: "gpt-image-1" });
  expect(calls[0]).toEqual({
    url: auth.baseUrl + "/images/generations",
    body: {
      model: "gpt-image-1",
      prompt: "test",
      n: 1,
      size: "1536x1024",
      quality: "low",
    },
  });
  await executeImageGeneration({
    ...image,
    references: ["data:image/png;base64,YWJj"],
  });
  expect(calls[1].url).toBe(auth.baseUrl + "/images/edits");
  expect((calls[1].body as FormData).has("image")).toBe(true);
  expect((calls[1].body as FormData).has("aspect_ratio")).toBe(false);
  await executeImageGeneration({
    ...image,
    protocol: "openrouter-image",
    references: [img],
  });
  expect(calls[2]).toMatchObject({
    url: auth.baseUrl + "/images",
    body: {
      quality: "low",
      n: 1,
      input_references: [{ type: "image_url", image_url: { url: img } }],
    },
  });
});

test("receipt, failed response and auth failure never trigger another generation", async () => {
  for (const [status, body] of [
    [200, { request_id: "trace" }],
    [200, { status: "failed", id: "id", error: { message: "bad" } }],
    [401, { error: "unauthorized" }],
    [404, { error: "Invalid URL" }],
    [200, { status: "completed", task_id: "empty" }],
  ] as const) {
    let count = 0;
    globalThis.fetch = async () => {
      count++;
      return Response.json(body, { status });
    };
    await expect(executeImageGeneration(image)).rejects.toThrow();
    expect(count).toBe(1);
  }
  globalThis.fetch = async () =>
    Response.json({ id: "receipt", data: { task_id: "real" } });
  expect((await executeImageGeneration(image)).taskIds).toEqual(["real"]);
});

test("Manju rejects failed submissions, terminates empty jobs and reads nested media", async () => {
  let body: unknown = {
    code: "200",
    data: { task_id: 2, status: "failed", error: "denied" },
  };
  globalThis.fetch = async () => Response.json(body);
  await expect(
    mediaAudio.create(auth, { model: "tts", prompt: "test", voice: "" }),
  ).rejects.toThrow("denied");
  body = { code: "202", data: { task_id: 2 } };
  expect(
    await mediaAudio.create(auth, { model: "tts", prompt: "test", voice: "" }),
  ).toEqual({ taskId: "2" });
  body = { code: "0", data: { status: "completed" } };
  expect(await mediaAudio.query(auth, "2")).toMatchObject({ status: "failed" });
  body = { code: 200, data: { status: "running", result_url: img } };
  expect(await mediaImage.query!(auth, "2")).toMatchObject({
    status: "processing",
  });
  body = {
    code: 200,
    data: { status: "success", output: { images: [{ url: img }] } },
  };
  expect(await mediaImage.query!(auth, "2")).toMatchObject({
    status: "completed",
    images: [img],
  });
  body = {
    code: 200,
    data: {
      is_final: true,
      result: { video_url: "https://assets.invalid/movie.mp4" },
    },
  };
  expect(await mediaVideo.query(auth, "2")).toMatchObject({
    status: "completed",
  });
  body = {
    code: 200,
    data: { status: "done", content: { audio_url: { url: audio } } },
  };
  expect(await mediaAudio.query(auth, "2")).toMatchObject({
    status: "completed",
    audio,
  });
});

test("speech rejects JSON disguised as success and reads Gemini output", async () => {
  const input = {
    auth,
    model: "tts",
    voice: "",
    text: "hello",
    protocol: "openai-speech",
  };
  globalThis.fetch = async () =>
    Response.json({ error: { message: "unsupported" } });
  await expect(executeAudioGeneration(input)).rejects.toThrow("unsupported");
  globalThis.fetch = async () =>
    new Response(new Uint8Array([1, 2]), {
      headers: { "Content-Type": "audio/mpeg" },
    });
  expect(await executeAudioGeneration(input)).toBe(
    "data:audio/mpeg;base64,AQI=",
  );
  globalThis.fetch = async (url, init) => {
    expect(String(url)).toBe("https://mock.invalid/v1beta/interactions");
    expect(
      JSON.parse(String(init?.body)).generation_config.speech_config,
    ).toEqual([{ voice: "Kore" }]);
    return Response.json({
      steps: [
        {
          type: "model_output",
          content: [{ type: "audio", data: "UklGRg==" }],
        },
      ],
    });
  };
  expect(
    await executeAudioGeneration({ ...input, protocol: "gemini-speech" }),
  ).toBe("data:audio/wav;base64,UklGRg==");
});

test("fal and versioned Replicate submit schema-specific speech and resume through query route", async () => {
  const schema = {
    components: {
      schemas: { Input: { properties: { text: {}, voice_id: {}, width: {} } } },
    },
  };
  for (const protocol of ["fal-audio", "replicate-audio"]) {
    const fal = protocol === "fal-audio";
    const calls: string[] = [];
    globalThis.fetch = async (url, init) => {
      const path = String(url);
      calls.push(path);
      if (init?.method === "POST") {
        const data = JSON.parse(String(init.body));
        const input = { text: "hello", voice_id: "demo" };
        expect(data).toEqual(fal ? input : { input, version: "v2" });
        return Response.json(fal ? { request_id: "job" } : { id: "job" });
      }
      if (path.endsWith("/status"))
        return Response.json({ status: "COMPLETED" });
      if (path.endsWith("/job"))
        return Response.json(
          fal
            ? { audio: { url: audio } }
            : { status: "succeeded", output: audio },
        );
      return Response.json(fal ? schema : { openapi_schema: schema });
    };
    const { taskId } = await findQueuedAudioProvider(protocol)!.create(auth, {
      model: fal ? "owner/name" : "owner/name:v2",
      prompt: "hello",
      voice: "demo",
    });
    expect(
      await (await pollAudio(post({ ...auth, taskId, protocol }))).json(),
    ).toMatchObject({ ok: true, status: "completed", audio });
    if (!fal)
      expect(calls).toEqual(
        [
          "/models/owner/name/versions/v2",
          "/predictions",
          "/predictions/job",
        ].map((path) => auth.baseUrl + path),
      );
  }
});

test("official chat targets, Qwen TTS and custom overrides stay isolated", async () => {
  const { DEFAULT_SETTINGS } =
    await import("../apps/web/src/lib/settings-store");
  const { resolveModelTarget } =
    await import("../apps/web/src/lib/model-catalog");
  for (const [id, ending] of [
    ["gemini", "/v1beta/openai"],
    ["dashscope", "/compatible-mode/v1"],
  ] as const) {
    const settings = {
      ...DEFAULT_SETTINGS,
      [id]: {
        ...DEFAULT_SETTINGS[id],
        enabled: true,
        apiKey: "mock",
        models: normalizeCatalog(
          [{ id: "chat", capability: "chat", source: "manual", enabled: true }],
          id,
        ),
      },
    };
    const result = resolveModelTarget(settings, "chat", id, "chat");
    expect(result.ok && result.target.baseUrl.endsWith(ending)).toBe(true);
  }
  const model = "qwen3-tts-flash";
  const protocol = defaultProtocol("dashscope", "audio", model);
  expect(protocol).toBe("dashscope-speech");
  expect(defaultProtocol("custom", "audio", model)).toBe("openai-speech");
  globalThis.fetch = async (url, init) => {
    expect(String(url)).toBe(
      "https://mock.invalid/api/v1/services/aigc/multimodal-generation/generation",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      model,
      input: { voice: "Cherry", text: "hello", language_type: "Auto" },
    });
    return Response.json({ output: { audio: { url: audio } } });
  };
  expect(
    await executeAudioGeneration({
      model,
      protocol,
      text: "hello",
      voice: "",
      auth: { ...auth, baseUrl: "https://mock.invalid/compatible-mode/v1" },
    }),
  ).toBe(audio);
});

test("Gemini relay and pinned Images respect endpoint and auth selection", async () => {
  const model = "gemini-flash-image";
  const calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer mock");
    calls.push(String(url));
    return Response.json({ data: [{ url: img }] });
  };
  await executeImageGeneration({
    ...image,
    model,
    protocol: defaultProtocol("custom", "image", model),
  });
  await executeImageGeneration({ ...image, model });
  expect(calls).toEqual([
    "https://mock.invalid/v1beta/models/gemini-flash-image:generateContent",
    auth.baseUrl + "/images/generations",
  ]);
});

test("OpenAI video rejects a failed receipt and omits missing seconds", async () => {
  const provider = findVideoProvider("openai-video")!;
  globalThis.fetch = async (_url, init) => {
    if (init?.method === "POST")
      expect((init.body as FormData).has("seconds")).toBe(false);
    return Response.json({ id: "trace", error: { message: "invalid model" } });
  };
  await expect(
    provider.create(auth, {
      model: "test",
      prompt: "test",
      images: [],
      resolution: "720p",
      ratio: "16:9",
      mode: "text-to-video",
    }),
  ).rejects.toThrow("invalid model");
  expect(await provider.query(auth, "trace")).toMatchObject({
    status: "failed",
    error: "invalid model",
  });
});

test("DashScope separates synchronous Qwen editing, Wan image synthesis and text-only requests", async () => {
  const base = "https://mock.invalid/api/v1";
  const input = {
    ...image,
    auth: { ...auth, baseUrl: base },
    protocol: "dashscope-image",
    model: "qwen-image-2.0-pro",
    resolution: "2K" as const,
    references: [img, img + "?2"],
  };
  const calls: { url: string; async: string | null; body: unknown }[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      async: new Headers(init?.headers).get("X-DashScope-Async"),
      body: JSON.parse(String(init?.body)),
    });
    if (String(url).includes("/multimodal-generation/"))
      return Response.json({
        output: {
          choices: [
            { message: { content: [{ text: "done" }, { image: img }] } },
          ],
        },
      });
    return Response.json({ output: { task_id: "job" } });
  };
  expect((await executeImageGeneration(input)).images).toEqual([img]);
  expect(calls[0]).toMatchObject({
    url: base + "/services/aigc/multimodal-generation/generation",
    async: null,
    body: {
      input: {
        messages: [
          {
            role: "user",
            content: [{ image: img }, { image: img + "?2" }, { text: "test" }],
          },
        ],
      },
      parameters: { size: "2048*1152", n: 1 },
    },
  });
  await executeImageGeneration({ ...input, model: "wan2.5-i2i-preview" });
  expect(calls[1]).toMatchObject({
    url: base + "/services/aigc/image2image/image-synthesis",
    async: "enable",
    body: { input: { images: input.references } },
  });
  await executeImageGeneration({
    ...input,
    model: "wanx2.1-t2i-turbo",
    references: [],
  });
  expect(calls[2].url).toBe(base + "/services/aigc/text2image/image-synthesis");
  await expect(
    executeImageGeneration({
      ...input,
      model: "qwen-image-edit",
      references: [],
    }),
  ).rejects.toThrow("需要参考图");
  await expect(
    executeImageGeneration({
      ...input,
      model: "qwen-image-2.0",
      references: [img, img, img, img],
    }),
  ).rejects.toThrow("3 张");
  await expect(
    executeImageGeneration({ ...input, model: "wanx2.1-t2i-turbo" }),
  ).rejects.toThrow("无法传入参考图");
  expect(calls).toHaveLength(3);
});

test("fal preserves resolution and workflow namespace, rejecting overflow before submission", async () => {
  const provider = findImageProvider("fal-image")!;
  const request = {
    ...image,
    model: "workflows/user/editor/v2",
    resolution: "2K" as const,
    references: [img, img + "?2"],
  };
  const calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    if (path.startsWith("https://fal.ai/api/"))
      return Response.json({
        components: {
          schemas: {
            Input: {
              properties: {
                prompt: {},
                image_urls: { type: "array", maxItems: 2 },
                resolution: { enum: ["1K", "2k", "4K"] },
                num_images: {},
                aspect_ratio: { enum: ["1:1", "16:9"] },
              },
            },
          },
        },
      });
    calls.push(path);
    if (init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({
        prompt: "test",
        image_urls: request.references,
        num_images: 1,
        resolution: "2k",
        aspect_ratio: "16:9",
      });
      return Response.json({ request_id: "ref" });
    }
    return Response.json(
      path.endsWith("/status")
        ? { status: "COMPLETED" }
        : { images: [{ url: img }] },
    );
  };
  const { taskId } = await provider.generate(auth, request);
  expect(await provider.query!(auth, taskId!)).toMatchObject({
    status: "completed",
    images: [img],
  });
  expect(calls).toEqual(
    ["/v2", "/requests/ref/status", "/requests/ref"].map(
      (path) => auth.baseUrl + "/workflows/user/editor" + path,
    ),
  );
  await expect(
    provider.generate(auth, { ...request, references: [img, img, img] }),
  ).rejects.toThrow("参考图数量");
  await expect(
    provider.generate(auth, { ...request, ratio: "9:16" }),
  ).rejects.toThrow("图片比例");
  expect(calls).toHaveLength(3);
});

test("OpenRouter speech discovery preserves vendor voice identifiers and skips unknown defaults", async () => {
  const router = { ...auth, baseUrl: "https://openrouter.ai/api/v1" };
  globalThis.fetch = async (url) =>
    Response.json({
      data: String(url).endsWith("/audio/speech/models")
        ? [
            {
              id: "vendor/reader",
              output_modalities: [
                {
                  type: "speech",
                  supported_parameters: {
                    voice: { type: "enum", values: ["a-1", "b-2", "a-1"] },
                  },
                },
              ],
            },
          ]
        : [],
    });
  const catalog = await (await discover(post(router))).json();
  const [model] = normalizeCatalog(
    mergeFetchedModels([], catalog.models, "openrouter").models,
    "openrouter",
  );
  expect(model).toMatchObject({
    capability: "audio",
    protocol: "openrouter-speech",
    voices: ["a-1", "b-2"],
  });
  for (const voice of ["b-2", ""]) {
    globalThis.fetch = async (url, init) => {
      expect(String(url)).toBe(router.baseUrl + "/audio/speech");
      const body = JSON.parse(String(init?.body));
      expect(body.voice).toBe(voice || undefined);
      return new Response(new Uint8Array([1]), {
        headers: { "content-type": "audio/mpeg" },
      });
    };
    await executeAudioGeneration({
      auth: router,
      protocol: model.protocol,
      model: model.id,
      text: "hi",
      voice,
    });
  }
});

test("Ark and OpenRouter reject embedded errors even with a task ID, Ark preserves per-image errors", async () => {
  globalThis.fetch = async () =>
    Response.json({ id: "trace", error: { message: "unauthorized" } });
  for (const id of ["ark-video", "openrouter-video"]) {
    await expect(
      findVideoProvider(id)!.create(auth, {
        model: "video",
        prompt: "test",
        images: [],
        resolution: "720p",
        ratio: "16:9",
      }),
    ).rejects.toThrow("unauthorized");
  }
  globalThis.fetch = async () =>
    Response.json({ data: [{ error: { message: "image rejected" } }] });
  await expect(
    executeImageGeneration({
      ...image,
      model: "doubao-seedream",
      protocol: "ark-image",
    }),
  ).rejects.toThrow("image rejected");
  globalThis.fetch = async () => Response.json({ status: "expired" });
  expect(await findVideoProvider("ark-video")!.query(auth, "id")).toMatchObject(
    { status: "failed", error: expect.stringContaining("过期") },
  );
});

test("fal selects the matching schema and submission path only for known family IDs", async () => {
  const provider = findImageProvider("fal-image")!;
  for (const [model, editing, suffix] of [
    ["fal-ai/bytedance/seedream/v4", false, "/text-to-image"],
    ["fal-ai/bytedance/seedream/v4.5", true, "/edit"],
    ["fal-ai/nano-banana", true, "/edit"],
    ["fal-ai/nano-banana/edit", true, ""],
    ["owner/nano-banana", true, ""],
  ] as const) {
    const calls: string[] = [];
    globalThis.fetch = async (url, init) => {
      if (init?.method === "POST") {
        calls.push(String(url));
        return Response.json({ request_id: "ref" });
      }
      calls.push(new URL(String(url)).searchParams.get("endpoint_id") || "");
      return Response.json({
        components: {
          schemas: {
            Input: {
              properties: { prompt: {}, image_urls: { type: "array" } },
            },
          },
        },
      });
    };
    await provider.generate(auth, {
      ...image,
      model,
      references: editing ? [img] : [],
    });
    expect(calls).toEqual([
      model + suffix,
      auth.baseUrl + "/" + model + suffix,
    ]);
  }
});
