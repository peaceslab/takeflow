import { NextResponse } from "next/server";
import { readGenerationJob } from "@/lib/generation-jobs";

/** 画布离开后回来，用提交时的任务号取回图片、视频或音频。 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ ok: false, error: "缺少任务 ID" }, { status: 400 });
  const job = await readGenerationJob(id);
  if (!job) return NextResponse.json({ ok: false, error: "任务不存在" }, { status: 404 });
  return NextResponse.json({ ok: true, ...job });
}
