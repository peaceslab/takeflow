import { USER_SKILLS_CHANGED_EVENT, hydrateUserSkills, listUserSkills, type UserSkill } from "./user-skills";

export type ListedSkill = {
  name: string;
  title?: string;
  description: string;
  source: "system" | "user" | "catalog";
};

export async function fetchSystemSkills() {
  const response = await fetch("/api/skills");
  if (!response.ok) throw new Error("skills");
  const data = (await response.json()) as { skills?: ListedSkill[]; catalog?: ListedSkill[] };
  return {
    skills: (data.skills || []).map((item) => ({ ...item, source: "system" as const })),
    catalog: (data.catalog || []).map((item) => ({ ...item, source: "catalog" as const })),
  };
}

export function mergeComposerSkills(system: ListedSkill[], user: UserSkill[] = listUserSkills()): ListedSkill[] {
  const reserved = new Set(system.map((item) => item.name));
  return [
    ...system,
    ...user
      .filter((item) => !reserved.has(item.name))
      .map((item) => ({
        name: item.name,
        title: item.title,
        description: item.description,
        source: "user" as const,
      })),
  ];
}

export async function loadComposerSkills() {
  await hydrateUserSkills();
  const { skills } = await fetchSystemSkills();
  return mergeComposerSkills(skills);
}

export { USER_SKILLS_CHANGED_EVENT };
