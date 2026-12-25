import fs from "node:fs";
import path from "node:path";
import { parseSkillDocument, SKILL_LIMITS, SKILL_NAME_PATTERN, type SkillDocument } from "./skill-document";

export type AgentSkillSummary = {
  name: string;
  title: string;
  description: string;
};

export type AgentSkill = AgentSkillSummary & {
  order: number;
  body: string;
};

export type UserSkillPayload = {
  name: string;
  title?: string;
  description?: string;
  instructions: string;
};

function skillsRoot() {
  const candidates = [
    path.join(process.cwd(), "skills"),
    path.join(process.cwd(), "apps", "web", "skills"),
  ];
  return candidates.find((dir) => fs.existsSync(/*turbopackIgnore: true*/ dir)) || candidates[0];
}

function catalogRoot() {
  const candidates = [
    path.join(process.cwd(), "skill-catalog"),
    path.join(process.cwd(), "apps", "web", "skill-catalog"),
  ];
  return candidates.find((dir) => fs.existsSync(/*turbopackIgnore: true*/ dir)) || candidates[0];
}

function parseSkillFile(filePath: string, folderName: string): AgentSkill | null {
  const raw = fs.readFileSync(/*turbopackIgnore: true*/ filePath, "utf8");
  const parsed = parseSkillDocument(raw, folderName);
  if (!parsed.ok || parsed.skill.name !== folderName) return null;
  return {
    name: parsed.skill.name,
    title: parsed.skill.title,
    description: parsed.skill.description,
    order: parsed.skill.order,
    body: parsed.skill.instructions,
  };
}

function listSkillDir(root: string): AgentSkill[] {
  if (!fs.existsSync(/*turbopackIgnore: true*/ root)) return [];
  return fs
    .readdirSync(/*turbopackIgnore: true*/ root, { withFileTypes: true })
    .filter((item) => item.isDirectory() && SKILL_NAME_PATTERN.test(item.name))
    .map((item) => parseSkillFile(path.join(root, item.name, "SKILL.md"), item.name))
    .filter((item): item is AgentSkill => Boolean(item))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

function toSummary(skill: AgentSkill): AgentSkillSummary {
  return { name: skill.name, title: skill.title, description: skill.description };
}

export function listAgentSkills(): AgentSkillSummary[] {
  return listSkillDir(skillsRoot()).map(toSummary);
}

export function listCatalogSkills(): AgentSkillSummary[] {
  const reserved = new Set(listAgentSkills().map((item) => item.name));
  return listSkillDir(catalogRoot())
    .filter((item) => !reserved.has(item.name))
    .map(toSummary);
}

export function readAgentSkill(name: string): AgentSkill | null {
  const skillName = name.trim();
  if (!SKILL_NAME_PATTERN.test(skillName)) return null;
  const filePath = path.join(skillsRoot(), skillName, "SKILL.md");
  if (!fs.existsSync(/*turbopackIgnore: true*/ filePath)) return null;
  return parseSkillFile(filePath, skillName);
}

export function readCatalogSkill(name: string): AgentSkill | null {
  const skillName = name.trim();
  if (!SKILL_NAME_PATTERN.test(skillName)) return null;
  if (readAgentSkill(skillName)) return null;
  const filePath = path.join(catalogRoot(), skillName, "SKILL.md");
  if (!fs.existsSync(/*turbopackIgnore: true*/ filePath)) return null;
  return parseSkillFile(filePath, skillName);
}

export function sanitizeUserSkillPayloads(raw: unknown): UserSkillPayload[] {
  if (!Array.isArray(raw)) return [];
  const skills: UserSkillPayload[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const instructions = typeof row.instructions === "string" ? row.instructions.trim() : "";
    if (!SKILL_NAME_PATTERN.test(name) || !instructions || seen.has(name)) continue;
    if (instructions.length > SKILL_LIMITS.instructions) continue;
    seen.add(name);
    skills.push({
      name,
      title: typeof row.title === "string" ? row.title.trim() : name,
      description: typeof row.description === "string" ? row.description.trim() : "",
      instructions,
    });
  }
  return skills;
}

export function invokedSkillInstructions(names: string[], userSkills: UserSkillPayload[] = []) {
  const extras = new Map(userSkills.map((item) => [item.name, item]));
  const skills = [...new Set(names)]
    .map((name) => {
      const system = readAgentSkill(name);
      if (system) return { name: system.name, body: system.body };
      const user = extras.get(name);
      return user ? { name: user.name, body: user.instructions } : null;
    })
    .filter((item) => item != null);
  if (!skills.length) return "";
  return [
    "用户用 / 指定了以下技能。只执行这些技能，不要自行启用其他技能。技能步骤优先于上面的出图、出视频习惯。",
    ...skills.map((item) => `## ${item.name}\n${item.body}`),
  ].join("\n\n");
}

export function catalogSkillDocument(name: string): SkillDocument | null {
  const skill = readCatalogSkill(name);
  if (!skill) return null;
  return {
    name: skill.name,
    title: skill.title,
    description: skill.description,
    instructions: skill.body,
    order: skill.order,
  };
}
