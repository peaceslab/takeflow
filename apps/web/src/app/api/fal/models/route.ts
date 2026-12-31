import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/upstream";

import { falSchema } from "@/providers/fal";
import { falVideoLimits } from "@/providers/schema-input";
import { cleanLimits } from "@/lib/video-limits";
type Body = { apiKey?: string; videoId?: string };

/** fal 的模型目录在这一台独立主机上，和队列接口不是同一个域名。 */
const MODELS_ENDPOINT = "https://api.fal.ai/v1/models";
/** 目录有上千个模型，翻页到一定数量就够了，避免设置页卡住。 */
const MAX_PAGES = 12;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** 拉取 fal 模型目录：id 取 endpoint_id，用途取 metadata.category。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  if(typeof body.videoId==="string" && body.videoId.length<256){
    const schema=await falSchema(body.videoId);
    return schema?NextResponse.json({ok:true,limits:cleanLimits(falVideoLimits(schema))}):NextResponse.json({ok:false},{status:503});
  }
  const apiKey = body.apiKey?.trim();
  if (!apiKey) return NextResponse.json({ ok: false, error: "缺少 API Key" }, { status: 400 });

  const models: Array<{ id: string; type?: string }> = [];
  const seen = new Set<string>();
  let cursor = "";
  try {
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(MODELS_ENDPOINT);
      url.searchParams.set("limit", "100");
      if (cursor) url.searchParams.set("cursor", cursor);
      const response = await fetch(url, { headers: { Authorization: `Key ${apiKey}` }, cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return NextResponse.json({ ok: false, error: errorMessage(data, response.status) }, { status: response.status });
      }
      const record = asRecord(data);
      const before = models.length;
      const list = record?.models;
      if (Array.isArray(list)) {
        for (const item of list) {
          const model = asRecord(item);
          const id = typeof model?.endpoint_id === "string" ? model.endpoint_id.trim() : "";
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const category = asRecord(model?.metadata)?.category;
          models.push(typeof category === "string" && category.trim() ? { id, type: category.trim() } : { id });
        }
      }
      const next = record?.next_cursor;
      if (!record?.has_more || typeof next !== "string" || !next || models.length === before) break;
      cursor = next;
    }
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "无法连接 fal.ai" },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, models });
}
