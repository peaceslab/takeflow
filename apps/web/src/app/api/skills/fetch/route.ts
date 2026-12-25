import { NextResponse } from "next/server";
import { fetchSkillDocument } from "@/lib/skill-fetch";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url : "";
  if (!url.trim()) return NextResponse.json({ error: "请填写技能链接" }, { status: 400 });
  try {
    const skill = await fetchSkillDocument(url);
    return NextResponse.json({ skill });
  } catch (error) {
    const message = error instanceof Error ? error.message : "获取技能失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
