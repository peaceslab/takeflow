const CANVAS_MENTION_BODY = /^(图|视频|音频)\d{1,3}$/;
/** 「构图1 / 效果图1 / 分镜图1」等合成词，不能当成 @图1 回写 */
const IMAGE_MENTION_COMPOUND_PREFIX = "(?<![构插线底镜稿果])";

function unwrapMarkdownFence(text: string): string {
  const wrapped = text.match(/^```(?:[\w-]+)?\s*\n?([\s\S]*?)\n?```$/);
  if (wrapped?.[1]) {
    return wrapped[1].trim();
  }
  const embedded = text.match(/```(?:[\w-]+)?\s*\n([\s\S]*?)\n```/);
  if (embedded?.[1]) {
    return embedded[1].trim();
  }
  return text;
}

export function normalizeCanvasMentionLabels(labels?: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels || []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const withAt = trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
    const body = withAt.slice(1);
    if (!CANVAS_MENTION_BODY.test(body) || seen.has(withAt)) continue;
    seen.add(withAt);
    result.push(withAt);
  }
  return result;
}

function restoreCanvasMentionTags(text: string, mentionLabels?: string[]): string {
  const bodies = normalizeCanvasMentionLabels(mentionLabels)
    .map((label) => label.slice(1))
    .sort((left, right) => right.length - left.length);

  let next = text;
  for (const body of bodies) {
    const escaped = body.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const compoundGuard = body.startsWith("图") ? IMAGE_MENTION_COMPOUND_PREFIX : "";
    next = next.replace(
      new RegExp(`(?<!@)${compoundGuard}${escaped}(?!\\d)`, "g"),
      `@${body}`,
    );
  }
  return next;
}

export function sanitizeSeedanceOptimizedPrompt(
  raw: string,
  mentionLabels?: string[],
): string {
  let text = unwrapMarkdownFence((raw || "").trim());
  text = text.replace(/^(?:优化后(?:的)?提示词|优化结果)\s*[:：]\s*/, "").trim();
  text = text.replace(/@图片(\d+)/g, "@图$1");
  return restoreCanvasMentionTags(text, mentionLabels).trim();
}

export function extractOptimizedPromptFromTask(
  task: {
    items?: Array<{ metadata?: Record<string, unknown> }>;
  },
  mentionLabels?: string[],
): string {
  const content = task.items?.[0]?.metadata?.content;
  return typeof content === "string"
    ? sanitizeSeedanceOptimizedPrompt(content, mentionLabels)
    : "";
}

export function buildSeedancePromptOptimizeMentionLabels(media?: {
  images?: string[];
  videos?: string[];
  audios?: string[];
}): string[] {
  const labels: string[] = [];
  (media?.images ?? []).forEach((_, index) => {
    labels.push(`@图${index + 1}`);
  });
  (media?.videos ?? []).forEach((_, index) => {
    labels.push(`@视频${index + 1}`);
  });
  (media?.audios ?? []).forEach((_, index) => {
    labels.push(`@音频${index + 1}`);
  });
  return labels;
}
