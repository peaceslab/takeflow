import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { falVideo } from "../apps/web/src/providers/fal";
import { routerVideo } from "../apps/web/src/providers/openrouter-video";

const img = "https://assets.example/image.png",
  vid = "https://assets.example/video.mp4",
  audio = "https://assets.example/sound.wav";
const common = {
  apiKey: "mock",
  prompt: "mock",
  ratio: "16:9",
  resolution: "720p",
  duration: 5,
};
test("video channel adapters keep SKU and roles through create and poll", async ({
  request,
}) => {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const path = req.url!;
    calls.push({ path, body: raw.startsWith("{") ? JSON.parse(raw) : {} });
    const create = req.method === "POST";
    const reply = path.startsWith("/api/v1/")
      ? {
          output: create
            ? { task_id: "demo" }
            : { task_status: "SUCCEEDED", video_url: vid },
        }
      : create
        ? { id: "demo" }
        : {
            status: "completed",
            urls: [vid],
            video_url: vid,
            content: { video_url: vid },
          };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(reply));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const origin = "http://127.0.0.1:" + address.port;
    const submit = async (
      protocol: string,
      model: string,
      fields: Record<string, unknown>,
      expected: Record<string, unknown>,
      path: string,
      poll: string,
    ) => {
      calls.length = 0;
      const data = { ...common, baseUrl: origin, protocol, model, ...fields };
      const response = await request.post("/api/generate/video", { data });
      const job = await response.json();
      expect(job, model).toMatchObject({ ok: true, taskId: "demo" });
      expect(calls[0]).toMatchObject({ path, body: { model, ...expected } });
      const result = await request.post("/api/generate/video/query", {
        data: { ...data, taskId: job.taskId },
      });
      expect(await result.json()).toMatchObject({
        ok: true,
        status: "completed",
        videos: [vid],
      });
      expect(calls.map((x) => x.path)).toEqual([path, poll]);
    };
    for (const resolution of ["480p", "720p", "1080p"]) {
      const model = "sd-2.5-" + resolution;
      await submit(
        "token75-video",
        model,
        {
          resolution,
          duration: 30,
          images: [img],
          videos: [vid],
          audios: [audio],
        },
        {
          duration: 30,
          resolution,
          references: [
            { type: "image", role: "reference", url: img },
            { type: "video", role: "reference", url: vid },
            { type: "audio", role: "reference", url: audio },
          ],
        },
        "/v1/videos",
        "/v1/videos/demo",
      );
    }
    await submit(
      "token75-video",
      "sd-2.5-480P-novideo",
      { resolution: "480p", images: [img], audios: [audio] },
      {
        references: [
          { type: "image", url: img },
          { type: "audio", url: audio },
        ],
      },
      "/v1/videos",
      "/v1/videos/demo",
    );
    await submit(
      "token75-video",
      "opaque",
      { videoLimits: { billing: "request", durations: [30] }, duration: 30 },
      {},
      "/v1/videos",
      "/v1/videos/demo",
    );
    expect(calls[0].body).not.toHaveProperty("duration");
    await submit(
      "openrouter-video",
      "google/veo-3.1",
      { duration: 8, images: [img], mode: "image-to-video" },
      {
        duration: 8,
        aspect_ratio: "16:9",
        frame_images: [{ frame_type: "first_frame", image_url: { url: img } }],
      },
      "/v1/videos",
      "/v1/videos/demo",
    );
    await submit(
      "ark-video",
      "doubao-seedance-2-0-260128",
      { videos: [vid], audios: [audio] },
      {
        content: [
          { type: "text" },
          { role: "reference_video" },
          { role: "reference_audio" },
        ],
      },
      "/api/v3/contents/generations/tasks",
      "/api/v3/contents/generations/tasks/demo",
    );
    const dash = "/api/v1/services/aigc/video-generation/video-synthesis";
    await submit(
      "dashscope-video",
      "wan2.6-t2v",
      {},
      { parameters: { size: "1280*720", duration: 5 } },
      dash,
      "/api/v1/tasks/demo",
    );
    await submit(
      "dashscope-video",
      "wan2.6-i2v",
      { images: [img] },
      { input: { img_url: img }, parameters: { resolution: "720P" } },
      dash,
      "/api/v1/tasks/demo",
    );
    await submit(
      "dashscope-video",
      "wan2.6-r2v",
      { images: [img], videos: [vid] },
      { input: { reference_urls: [img, vid] } },
      dash,
      "/api/v1/tasks/demo",
    );
    calls.length = 0;
    for (const fields of [
      { model: "sd-2.5-480p", videoLimits: { resolutions: ["720p"] } },
      {
        model: "sd-2.5-480p-novideo",
        resolution: "480p",
        videos: [vid],
        videoLimits: {
          maxVideos: 5,
          byResolution: { "480p": { maxVideos: 5 } },
        },
      },
      { model: "opaque", videoLimits: { billing: "second", durations: [30] } },
      { model: "sd-2.0-720-900" },
      { model: "sd-2.5-720p", images: ["data:image/png;base64,AA=="] },
      { protocol: "dashscope-video", model: "wan2.6-i2v" },
      { protocol: "dashscope-video", model: "wan2.6-t2v", images: [img] },
    ]) {
      const res = await request.post("/api/generate/video", {
        data: {
          ...common,
          baseUrl: origin,
          protocol: "token75-video",
          ...fields,
        },
      });
      expect(res.status(), JSON.stringify(fields)).toBe(400);
    }
    expect(calls).toEqual([]);
  } finally {
    server.close();
  }
});

test("fal schema preserves multimodal inputs and rejects changed seconds, OpenRouter polls regional host", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  const auth = { apiKey: "mock", baseUrl: "https://queue.fal.run" };
  const input = {
    ...common,
    model: "mock/sku",
    images: [img],
    videos: [vid],
    audios: [audio],
    hasSound: true,
  };
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    calls.push(path);
    if (path.startsWith("https://fal.ai/api/"))
      return Response.json({
        components: {
          schemas: {
            Input: {
              properties: {
                prompt: {},
                reference_image_urls: { type: "array" },
                video_urls: { type: "array" },
                audio_urls: { type: "array" },
                generate_audio: { type: "boolean" },
                resolution: { enum: ["720p"] },
                duration: { enum: ["5s", "30s"] },
              },
            },
          },
        },
      });
    if (path === auth.baseUrl + "/mock/sku") {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        reference_image_urls: [img],
        video_urls: [vid],
        audio_urls: [audio],
        duration: "5s",
        resolution: "720p",
        generate_audio: true,
      });
      return Response.json({ request_id: "test" });
    }
    if (path.endsWith("/status")) return Response.json({ status: "COMPLETED" });
    if (path.endsWith("/requests/test"))
      return Response.json({ video: { url: vid } });
    if (path === "https://openrouter.ai/api/v1/videos")
      return Response.json({
        id: "test",
        polling_url: "https://eu.openrouter.ai/api/v1/videos/test",
      });
    if (path === "https://eu.openrouter.ai/api/v1/videos/test")
      return Response.json({ status: "completed", urls: [vid] });
    throw Error(path);
  };
  try {
    const job = await falVideo.create(auth, input);
    expect(await falVideo.query(auth, job.taskId)).toMatchObject({
      videos: [vid],
    });
    await expect(
      falVideo.create(auth, { ...input, duration: 6 }),
    ).rejects.toThrow(/duration/);
    expect(calls.filter((url) => url.endsWith("/mock/sku"))).toHaveLength(1);
    const router = { ...auth, baseUrl: "https://openrouter.ai/api/v1" };
    const task = await routerVideo.create(router, input);
    expect(await routerVideo.query(router, task.taskId)).toMatchObject({
      videos: [vid],
    });
  } finally {
    globalThis.fetch = original;
  }
});

import {
  mergeFetchedModels,
  normalizeCatalog,
} from "../apps/web/src/lib/model-catalog";
import { parseOpenAIModels } from "../apps/web/src/lib/custom-channels";
import { POST as discover } from "../apps/web/src/app/api/openai/models/route";
import { GET as prices } from "../apps/web/src/app/api/token75/video-limits/route";
test("video discovery survives reload, explicit pins and structured billing", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/api/pricing")) {
      expect(init?.headers).toBeUndefined();
      return Response.json({
        data: [
          {
            model_name: "opaque30",
            tags: "视频",
            description: "只能一次性生成30秒",
            billing_usage_schema: { request_count: { unit: "count" } },
          },
          {
            model_name: "sd-2.5-480-fixed",
            tags: "视频",
            description: "按次收费，4 ~ 30s",
            billing_usage_schema: { request_count: {} },
          },
        ],
      });
    }
    if (String(url).endsWith("/videos/models"))
      return Response.json({
        data: [
          {
            id: "opaque",
            supported_durations: [4, 6, 8],
            supported_resolutions: ["720p"],
            input_modalities: [{ type: "image" }],
          },
        ],
      });
    return Response.json({ data: [{ id: "gpt-test" }] });
  };
  try {
    const list = await (
      await discover(
        new Request("http://localhost", {
          method: "POST",
          body: JSON.stringify({
            baseUrl: "https://openrouter.ai/api/v1",
            apiKey: "test",
          }),
        }),
      )
    ).json();
    const models = mergeFetchedModels([], list.models, "openrouter").models;
    const saved = normalizeCatalog(
      JSON.parse(JSON.stringify(models)),
      "openrouter",
    ).find((x) => x.id === "opaque")!;
    expect(saved).toMatchObject({
      protocol: "openrouter-video",
      capability: "video",
      videoCatalog: {
        durations: [4, 6, 8],
        maxVideos: 0,
        resolutions: ["720p"],
      },
    });
    expect(
      normalizeCatalog(
        [{ ...saved, protocol: "ark-video", protocolPinned: true }],
        "openrouter",
      )[0].protocol,
    ).toBe("ark-video");
    const catalog = await (await prices()).json();
    expect(catalog.opaque30).toMatchObject({
      durations: [30],
      billing: "request",
    });
    expect(catalog["sd-2.5-480-fixed"].durations).toHaveLength(27);
    const [sku] = parseOpenAIModels([
      {
        id: "opaque",
        type: "video",
        fixed_duration: "30s",
        fixed_resolution: "480p",
        billing_unit: "per_request",
      },
    ]);
    expect(sku.videoCatalog).toMatchObject({
      durations: [30],
      resolutions: ["480p"],
      billing: "request",
    });
  } finally {
    globalThis.fetch = original;
  }
});
