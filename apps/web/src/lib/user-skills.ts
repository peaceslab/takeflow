import { persistedSetting } from "./persisted-setting";
import {
  SKILL_LIMITS,
  SKILL_NAME_PATTERN,
  slugifySkillName,
  validateSkillDraft,
  type SkillDraft,
} from "./skill-document";

export const USER_SKILLS_CHANGED_EVENT = "takeflow-user-skills-changed";

export type UserSkillOrigin = "created" | "uploaded" | "catalog" | "link";

export type UserSkill = SkillDraft & {
  origin: UserSkillOrigin;
  sourceUrl?: string;
  createdAt: number;
  updatedAt: number;
};

export type UserSkillInput = SkillDraft & {
  origin?: UserSkillOrigin;
  sourceUrl?: string;
};

function normalizeSkill(raw: unknown): UserSkill | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<UserSkill>;
  const name = slugifySkillName(item.name || "");
  const description = typeof item.description === "string" ? item.description.trim() : "";
  const instructions = typeof item.instructions === "string" ? item.instructions.trim() : "";
  if (!SKILL_NAME_PATTERN.test(name) || !description || !instructions) return null;
  const origin: UserSkillOrigin =
    item.origin === "uploaded" || item.origin === "catalog" || item.origin === "link" ? item.origin : "created";
  return {
    name,
    title: (typeof item.title === "string" && item.title.trim()) || name,
    description: description.slice(0, SKILL_LIMITS.description),
    instructions: instructions.slice(0, SKILL_LIMITS.instructions),
    origin,
    sourceUrl: typeof item.sourceUrl === "string" && item.sourceUrl.trim() ? item.sourceUrl.trim() : undefined,
    createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
    updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
  };
}

function normalizeUserSkills(raw: unknown): UserSkill[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const skills: UserSkill[] = [];
  for (const item of raw) {
    const skill = normalizeSkill(item);
    if (!skill || seen.has(skill.name)) continue;
    seen.add(skill.name);
    skills.push(skill);
  }
  return skills.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
}

const userSkills = persistedSetting({
  key: "user-skills",
  legacyKey: "takeflow.user-skills",
  changedEvent: USER_SKILLS_CHANGED_EVENT,
  normalize: normalizeUserSkills,
});

export const hydrateUserSkills = userSkills.hydrate;

export function listUserSkills() {
  return userSkills.get();
}

export function getUserSkill(name: string) {
  const skillName = slugifySkillName(name);
  return userSkills.get().find((item) => item.name === skillName) || null;
}

export function invokedUserSkills(names: string[]) {
  const wanted = new Set(names.map((name) => slugifySkillName(name)));
  return userSkills
    .get()
    .filter((item) => wanted.has(item.name))
    .map(({ name, title, description, instructions }) => ({ name, title, description, instructions }));
}

function writeSkills(next: UserSkill[]) {
  userSkills.set(normalizeUserSkills(next));
}

export function saveUserSkill(input: UserSkillInput, reservedNames: string[] = []) {
  const draft: SkillDraft = {
    name: slugifySkillName(input.name),
    title: input.title.trim() || slugifySkillName(input.name),
    description: input.description.trim(),
    instructions: input.instructions.trim(),
  };
  const errors = validateSkillDraft(draft);
  if (errors.length) throw new Error(errors[0]);
  if (reservedNames.includes(draft.name)) throw new Error(`「${draft.name}」是系统技能，请换一个名称`);

  const now = Date.now();
  const current = userSkills.get();
  const existing = current.find((item) => item.name === draft.name);
  const next: UserSkill = {
    ...draft,
    origin: input.origin || existing?.origin || "created",
    sourceUrl: input.sourceUrl?.trim() || existing?.sourceUrl,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  writeSkills([next, ...current.filter((item) => item.name !== draft.name)]);
  return next;
}

export function deleteUserSkill(name: string) {
  const skillName = slugifySkillName(name);
  writeSkills(userSkills.get().filter((item) => item.name !== skillName));
}
