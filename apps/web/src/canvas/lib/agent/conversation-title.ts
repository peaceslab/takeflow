export const DEFAULT_AGENT_CONVERSATION_TITLE = "新会话";

export function deriveAgentConversationTitle(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return DEFAULT_AGENT_CONVERSATION_TITLE;
  return trimmed.slice(0, 40);
}

/** True when the session still uses the placeholder title and should be renamed from the first message. */
export function shouldAutoTitleConversation(title: string | null | undefined): boolean {
  return !title || title === DEFAULT_AGENT_CONVERSATION_TITLE;
}
