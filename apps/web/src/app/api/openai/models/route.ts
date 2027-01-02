import { asList, asRecord, textOf } from "@/providers/media-utils";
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
      if (
        response.status === 404 ||
        response.status === 405 ||
        response.status === 501
      ) {
        return NextResponse.json({
          ok: true,
          models: [],
          note: "渠道没有提供模型目录，无法验证密钥。请核对地址或手动添加模型 ID。",
        });
      }
      return NextResponse.json(
        { ok: false, error: errorMessage(data, response.status) },
        { status: response.status },
      );
    }
    const failedCode = data?.code != null && !["0", "200", "success"].includes(String(data.code).toLowerCase());
    if (data?.error || failedCode || data?.success === false || ![data, data?.data, data?.models].some(Array.isArray)) {
      return NextResponse.json({ ok: false, error: data?.error || data?.message || data?.msg
        ? errorMessage(data, 502) : "渠道没有返回有效模型目录，请核对 Base URL" }, { status: 502 });
    }
    const models = parseOpenAIModels(data);
    if (isRouterVideoBase(v1)) {
      const catalog = (kind: string) => fetch(v1 + "/" + kind + "/models", {
        signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      const [images, videos, speech] = await Promise.all([
        catalog("images"), catalog("videos"), catalog("audio/speech"),
      ]);
      const byId = new Map(models.map(model => [model.id, model]));
      const missing = [];
      if (Array.isArray(speech?.data)) {
        for (const row of speech.data) {
          const [model] = parseOpenAIModels([row]);
          if (!model) continue;
          const voices = asList(row?.output_modalities).flatMap(modality => {
            const params = asRecord(asRecord(modality)?.supported_parameters);
            return asList(asRecord(params?.voice)?.values).map(textOf).filter(Boolean);
          });
          byId.set(model.id, { ...model, type: "audio", voices: [...new Set(voices)] });
        }
      } else missing.push("语音");
      if (Array.isArray(images?.data)) {
        for (const model of parseOpenAIModels(images)) byId.set(model.id, { ...model, type: "image" });
      } else missing.push("图片");
      if (Array.isArray(videos?.data)) {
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
      } else missing.push("视频");
      return NextResponse.json({
        ok: true, models: [...byId.values()],
        note: missing.length ? `OpenRouter ${missing.join("、")}目录暂时不可用，请重新同步` : undefined,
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
