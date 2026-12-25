import { formatApprovalHistory, type AgentApproval } from "./agent-approval";
import { formatInquiryHistory, type AgentInquiry } from "./agent-inquiry";
import type { ConversationMessage, MessageAttachment } from "./types";

export const AGENT_RECENT_TURN_LIMIT = 30;
export const AGENT_BRIEF_LIMIT = 10;
export const AGENT_LATEST_IMAGE_LIMIT = 4;

export type AgentContextTurn = {
  role: "user" | "assistant";
  content: string;
  attachments?: MessageAttachment[];
  inquiry?: AgentInquiry;
  approval?: AgentApproval;
  generatedCount?: number;
};

export type AgentContext = {
  brief: string;
  olderSummary: string;
  messages: AgentContextTurn[];
};

function assistantReady(message: ConversationMessage) {
  if (message.jobStatus === "queued" || message.jobStatus === "processing") return false;
  if (message.jobStatus === "failed") {
    return Boolean(message.content || message.inquiry || message.approval);
  }
  return Boolean(
    message.content ||
      message.attachments?.length ||
      message.images?.length ||
      message.inquiry ||
      message.approval,
  );
}

export function conversationToTurns(messages: ConversationMessage[]): AgentContextTurn[] {
  return messages
    .filter((message) =>
      message.role === "user"
        ? Boolean(message.content || message.attachments?.length)
        : assistantReady(message),
    )
    .map((message) => {
      const parts = [message.content?.trim() || (message.images?.length ? "已生成图片" : "")];
      if (message.inquiry) parts.push(formatInquiryHistory(message.inquiry));
      if (message.approval) parts.push(formatApprovalHistory(message.approval));
      return {
        role: message.role,
        content: parts.filter(Boolean).join("\n\n"),
        attachments: message.attachments,
        inquiry: message.inquiry,
        approval: message.approval,
        generatedCount: message.images?.length || 0,
      };
    });
}

export function collectBrief(turns: AgentContextTurn[]) {
  const facts = new Map<string, string>();
  const order: string[] = [];
  for (const turn of turns) {
    for (const question of turn.inquiry?.questions || []) {
      const title = question.title.trim();
      const answer = question.answer?.trim();
      if (!title || !answer) continue;
      if (facts.has(title)) {
        order.splice(order.indexOf(title), 1);
      }
      order.push(title);
      facts.set(title, answer);
    }
  }
  return order
    .slice(-AGENT_BRIEF_LIMIT)
    .map((title) => `- ${title}：${facts.get(title)}`)
    .join("\n");
}

function unique(items: string[]) {
  return [...new Set(items.filter(Boolean))];
}

export function compactOlderTurns(older: AgentContextTurn[]) {
  if (older.length === 0) return "";
  const lines: string[] = [];
  const userSnippets = older
    .filter((item) => item.role === "user" && item.content.trim())
    .map((item) => item.content.replace(/\s+/g, " ").slice(0, 80))
    .slice(-10);
  if (userSnippets.length) {
    lines.push(`用户较早提到：${userSnippets.join("；")}`);
  }
  const imageNames = unique(
    older.flatMap(
      (item) => item.attachments?.filter((file) => file.kind === "image").map((file) => file.name) || [],
    ),
  ).slice(0, 5);
  if (imageNames.length) {
    lines.push(`较早上传过参考图：${imageNames.join("、")}`);
  }
  const generated = older.reduce((sum, item) => sum + (item.generatedCount || 0), 0);
  if (generated > 0 || older.some((item) => item.content.includes("已生成图片"))) {
    lines.push("较早轮次已经生成过图片。");
  }
  return lines.join("\n");
}

export function keepLatestImagesOnly(turns: AgentContextTurn[]): AgentContextTurn[] {
  let latest = -1;
  turns.forEach((item, index) => {
    if (item.role === "user" && item.attachments?.some((file) => file.kind === "image")) {
      latest = index;
    }
  });
  return turns.map((item, index) => {
    const images = item.attachments?.filter((file) => file.kind === "image") || [];
    if (index === latest) {
      return {
        ...item,
        attachments: images.slice(0, AGENT_LATEST_IMAGE_LIMIT),
      };
    }
    if (images.length === 0) {
      return { ...item, attachments: undefined };
    }
    const names = unique(images.map((file) => file.name)).join("、");
    return {
      ...item,
      attachments: undefined,
      content: [item.content.trim(), `（曾上传参考图：${names}）`].filter(Boolean).join(""),
    };
  });
}

export function formatContextInstructions(context: Pick<AgentContext, "brief" | "olderSummary">) {
  const parts: string[] = [];
  if (context.brief) {
    parts.push(`当前已确认的简报（不要再问这些）：\n${context.brief}`);
  }
  if (context.olderSummary) {
    parts.push(`更早的对话已压缩：\n${context.olderSummary}`);
  }
  return parts.join("\n\n");
}

export function buildAgentContext(turns: AgentContextTurn[]): AgentContext {
  const ready = turns.filter(
    (item) => item.content.trim() || item.attachments?.length || item.inquiry || item.approval,
  );
  const brief = collectBrief(ready);
  const recent = ready.slice(-AGENT_RECENT_TURN_LIMIT);
  const older = ready.slice(0, Math.max(0, ready.length - recent.length));
  return {
    brief,
    olderSummary: compactOlderTurns(older),
    messages: keepLatestImagesOnly(recent),
  };
}

export function prepareAgentHistory(
  messages: ConversationMessage[],
  current: { content: string; attachments?: MessageAttachment[] },
): AgentContext {
  return buildAgentContext([
    ...conversationToTurns(messages),
    {
      role: "user",
      content: current.content,
      attachments: current.attachments,
    },
  ]);
}
