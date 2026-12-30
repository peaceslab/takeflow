import { NextResponse } from "next/server";
import { comfyVersion, normalizeComfyCheckpoints, splitComfyuiBase } from "@/lib/comfyui";

type Body = {
  baseUrl?: string;
};

function formatFetchError(error: unknown) {
  if (!(error instanceof Error)) return "无法连接 ComfyUI";
  const cause = (error as Error & { cause?: { code?: string } }).cause;
  const code = cause?.code || "";
  if (code === "ECONNREFUSED") return "ComfyUI 未启动，请先在本机启动 ComfyUI";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "无法解析 ComfyUI 地址";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "连接 ComfyUI 超时";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "连接 ComfyUI 超时";
  if (error.message === "fetch failed") return "无法连接 ComfyUI，请确认地址和服务已启动";
  return error.message;
}

async function getJson(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`ComfyUI 返回 ${response.status}`);
  return response.json().catch(() => null);
}

/** 探活 + 读出本机 checkpoint 与版本，供用户在设置页对照。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;

  let origin: string;
  try {
    origin = splitComfyuiBase(body.baseUrl).origin;
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "ComfyUI 地址无效" },
      { status: 400 },
    );
  }

  try {
    const stats = await getJson(`${origin}/system_stats`);
    const info = await getJson(`${origin}/object_info`);
    return NextResponse.json({
      ok: true,
      version: comfyVersion(stats),
      checkpoints: normalizeComfyCheckpoints(info),
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: formatFetchError(error) }, { status: 502 });
  }
}
