import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SKILL_LIMITS = {
  name: 64,
  title: 40,
  description: 1024,
  instructions: 20_000,
  documentBytes: 256 * 1024,
} as const;

export type SkillDocument = {
  name: string;
  title: string;
  description: string;
  instructions: string;
  order: number;
};

export type SkillDraft = {
  name: string;
  title: string;
  description: string;
  instructions: string;
};

export function emptySkillDraft(): SkillDraft {
  return { name: "", title: "", description: "", instructions: "" };
}

export function slugifySkillName(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, SKILL_LIMITS.name);
}

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function parseSkillDocument(
  raw: string,
  fallbackName = "",
): { ok: true; skill: SkillDocument } | { ok: false; error: string } {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) return { ok: false, error: "SKILL.md 必须以 YAML Frontmatter 开头" };
  const end = text.indexOf("\n---", 3);
  if (end < 0) return { ok: false, error: "SKILL.md Frontmatter 未正确闭合" };

  let parsed: unknown;
  try {
    parsed = parseYaml(text.slice(3, end).replace(/^\n/, ""), {
      strict: true,
      uniqueKeys: true,
      maxAliasCount: 0,
      schema: "core",
      prettyErrors: false,
    });
  } catch {
    return { ok: false, error: "SKILL.md Frontmatter YAML 非法" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "SKILL.md Frontmatter 必须是对象" };
  }

  const fields = parsed as Record<string, unknown>;
  const name = slugifySkillName(asText(fields.name) || fallbackName);
  const title = asText(fields.title) || name;
  const description = asText(fields.description);
  const instructions = text.slice(end + 4).replace(/^\n/, "").trim();
  const order = Number(fields.order);

  if (!SKILL_NAME_PATTERN.test(name)) {
    return { ok: false, error: "技能名称只能用小写字母、数字和连字符，例如 poster-layout" };
  }
  if (!description) return { ok: false, error: "请填写技能描述" };
  if (description.length > SKILL_LIMITS.description) return { ok: false, error: "技能描述过长" };
  if (!instructions) return { ok: false, error: "SKILL.md 正文不能为空" };
  if (instructions.length > SKILL_LIMITS.instructions) return { ok: false, error: "技能指令过长" };

  return {
    ok: true,
    skill: {
      name,
      title: title.slice(0, SKILL_LIMITS.title) || name,
      description,
      instructions,
      order: Number.isFinite(order) ? order : 100,
    },
  };
}

export function serializeSkillDocument(skill: SkillDraft) {
  const name = slugifySkillName(skill.name);
  const title = skill.title.trim() || name;
  const frontmatter = stringifyYaml(
    {
      name,
      title,
      description: skill.description.trim(),
    },
    { lineWidth: 0 },
  ).trim();
  return ["---", frontmatter, "---", "", skill.instructions.trim(), ""].join("\n");
}

export function validateSkillDraft(draft: SkillDraft) {
  const errors: string[] = [];
  const name = slugifySkillName(draft.name);
  if (!SKILL_NAME_PATTERN.test(name)) errors.push("技能名称只能用小写字母、数字和连字符");
  if (!draft.description.trim()) errors.push("请填写描述");
  if (draft.description.trim().length > SKILL_LIMITS.description) errors.push("描述过长");
  if (!draft.instructions.trim()) errors.push("请填写指令");
  if (draft.instructions.trim().length > SKILL_LIMITS.instructions) errors.push("指令过长");
  return errors;
}

export function draftFromDocument(skill: SkillDocument): SkillDraft {
  return {
    name: skill.name,
    title: skill.title,
    description: skill.description,
    instructions: skill.instructions,
  };
}
