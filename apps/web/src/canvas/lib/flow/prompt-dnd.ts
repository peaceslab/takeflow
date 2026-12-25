export const PROMPT_DRAG_MIME = "application/x-takeflow-prompt";

export type PromptDragPayload = {
  title: string;
  prompt: string;
};

export function parsePromptDragPayload(raw: string): PromptDragPayload | null {
  try {
    const value = JSON.parse(raw) as Partial<PromptDragPayload>;
    if (typeof value.prompt !== "string" || !value.prompt.trim()) return null;
    return { title: typeof value.title === "string" ? value.title : "", prompt: value.prompt };
  } catch {
    return null;
  }
}
