import { NextResponse } from "next/server";
import { catalogSkillDocument, listAgentSkills, listCatalogSkills } from "@/lib/agent-skills";

export async function GET(request: Request) {
  const catalogName = new URL(request.url).searchParams.get("catalog")?.trim();
  if (catalogName) {
    const skill = catalogSkillDocument(catalogName);
    if (!skill) return NextResponse.json({ error: "没有这个可获取技能" }, { status: 404 });
    return NextResponse.json({ skill });
  }

  const skills = listAgentSkills().map((item) => ({ ...item, source: "system" as const }));
  const catalog = listCatalogSkills().map((item) => ({ ...item, source: "catalog" as const }));
  return NextResponse.json({ skills, catalog });
}
