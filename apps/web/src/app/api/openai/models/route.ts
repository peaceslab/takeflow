import { isRouterVideoBase } from "@/providers/openrouter-video";
import { NextResponse } from "next/server";
import { parseOpenAIModels, splitOpenAIBase } from "@/lib/custom-channels";
import { errorMessage } from "@/lib/upstream";

type Body = {
  baseUrl?: string;
  apiKey?: string;
};

export async function POST(request: Request) {
  const body = (await request.json()) as Body;
  const apiKey = body.apiKey?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "缺少 API Key" },
      { status: 400 },
    );
  }

  let v1 = "";
  try {
    v1 = splitOpenAIBase(body.baseUrl).v1;
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Base URL 无效",
      },
      { status: 400 },
    );
  }

  try {
    const response = await fetch(`${v1}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      // 有些渠道不提供 OpenAI 兼容的 /models，但服务本身是通的。这不算连接失败，让用户手动添加模型 ID。
      if (
        response.status === 404 ||
        response.status === 405 ||
        response.status === 501
      ) {
        return NextResponse.json({
          ok: true,
          models: [],
          note: "渠道没有 /models 接口，连接是通的，请手动添加模型 ID",
        });
      }
      return NextResponse.json(
        { ok: false, error: errorMessage(data, response.status) },
        { status: response.status },
      );
    }
    const models = parseOpenAIModels(data);
    if (isRouterVideoBase(v1)) {
      const videos = await fetch(v1 + "/videos/models", {
        signal: AbortSignal.timeout(8000),
        redirect: "error",
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (Array.isArray(videos?.data)) {
        const byId = new Map(models.map((model) => [model.id, model]));
        for (const row of videos.data) {
          if (
            !row?.id ||
            row.upscale_factor ||
            (Array.isArray(row.supported_tasks) &&
              row.supported_tasks.length &&
              !row.supported_tasks.includes("generate"))
          )
            continue;
          const inputs = new Set(
            (Array.isArray(row.input_modalities)
              ? row.input_modalities
              : []
            ).map((item: { type: string }) => item?.type),
          );
          const [model] = parseOpenAIModels([
            {
              ...row,
              type: "video",
              supports_sound: row.generate_audio,
              max_reference_images: inputs.has("image") ? undefined : 0,
              max_reference_videos: inputs.has("video") ? undefined : 0,
              max_reference_audios: inputs.has("audio") ? undefined : 0,
            },
          ]);
          if (model) byId.set(model.id, model);
        }
        return NextResponse.json({ ok: true, models: [...byId.values()] });
      }
      return NextResponse.json({
        ok: true,
        models,
        note: "OpenRouter 视频目录暂时不可用，请重新同步",
      });
    }
    return NextResponse.json({ ok: true, models });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "无法连接这个渠道",
      },
      { status: 502 },
    );
  }
}
