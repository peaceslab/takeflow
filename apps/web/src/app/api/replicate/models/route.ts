import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/upstream";

type Body = { apiKey?: string };

/** Replicate 的模型目录是独立 REST 接口，不是 OpenAI 兼容格式。 */
const MODELS_ENDPOINT = "https://api.replicate.com/v1/models";
/** 目录很大，翻页到一定数量就够了，避免设置页卡住。 */
const MAX_PAGES = 12;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** 拉取 Replicate 模型目录：id 取 owner/name，用途交给名字猜测。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const apiKey = body.apiKey?.trim();
  if (!apiKey) return NextResponse.json({ ok: false, error: "缺少 API Key" }, { status: 400 });

  const models: Array<{ id: string }> = [];
  const seen = new Set<string>();
  let next: string | null = MODELS_ENDPOINT;
  try {
    for (let page = 0; page < MAX_PAGES && next; page += 1) {
      const url = next === MODELS_ENDPOINT ? `${MODELS_ENDPOINT}?limit=100` : next;
      const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return NextResponse.json({ ok: false, error: errorMessage(data, response.status) }, { status: response.status });
      }
      const record = asRecord(data);
      const list = record?.results;
      if (!Array.isArray(list)) break;
      for (const item of list) {
        const model = asRecord(item);
        const owner = typeof model?.owner === "string" ? model.owner.trim() : "";
        const name = typeof model?.name === "string" ? model.name.trim() : "";
        const id = owner && name ? `${owner}/${name}` : "";
        if (!id || seen.has(id)) continue;
        seen.add(id);
        models.push({ id });
      }
      next = typeof record?.next === "string" && record.next ? record.next : null;
    }
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "无法连接 Replicate" },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, models });
}
