export type ComposerToken =
  | { type: "text"; text: string }
  | { type: "skill"; name: string }
  | { type: "mention"; label: string };

const TOKEN_PATTERN = /(?:^|\s)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*)|@((?:图片|视频|音频|文档)\d+))/g;

export function tokenizeComposerText(text: string): ComposerToken[] {
  const tokens: ComposerToken[] = [];
  let cursor = 0;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const start = match.index ?? 0;
    const lead = match[0].startsWith("/") || match[0].startsWith("@") ? 0 : 1;
    const tokenStart = start + lead;
    if (tokenStart > cursor) tokens.push({ type: "text", text: text.slice(cursor, tokenStart) });
    if (match[1]) tokens.push({ type: "skill", name: match[1] });
    else if (match[2]) tokens.push({ type: "mention", label: match[2] });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) tokens.push({ type: "text", text: text.slice(cursor) });
  if (tokens.length === 0) tokens.push({ type: "text", text });
  return tokens;
}
