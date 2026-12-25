/**
 * Client-side Skill draft helpers — simplified three-field contract.
 */

export const SKILL_LIMITS = {
  name: 100,
  description: 1024,
  instructions: 20_000,
} as const;

export type SkillEditorDraft = {
  name: string;
  description: string;
  instructions: string;
};

export function emptySkillDraft(): SkillEditorDraft {
  return {
    name: '',
    description: '',
    instructions: '',
  };
}

export function skillFromApi(skill: {
  name?: string;
  description?: string;
  instructions?: string;
}): SkillEditorDraft {
  return {
    name: skill.name ?? '',
    description: skill.description ?? '',
    instructions: skill.instructions ?? '',
  };
}

export function draftToWriteInput(draft: SkillEditorDraft) {
  return {
    name: draft.name.trim().slice(0, SKILL_LIMITS.name),
    description: draft.description.trim().slice(0, SKILL_LIMITS.description),
    instructions: draft.instructions.trim().slice(0, SKILL_LIMITS.instructions),
  };
}

export function validateSkillDraftClient(draft: SkillEditorDraft): Array<{
  field: string;
  message: string;
}> {
  const errors: Array<{ field: string; message: string }> = [];
  if (!draft.name.trim()) errors.push({ field: 'name', message: '请填写技能名称' });
  if (!draft.description.trim()) errors.push({ field: 'description', message: '请填写描述' });
  if (!draft.instructions.trim()) errors.push({ field: 'instructions', message: '请填写指令' });
  return errors;
}
