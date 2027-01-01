import type { ConversationMessage } from "@/lib/types";
import { isAgentStatusText } from "@/lib/agent-approval";
import { CrescentSpinner } from "./crescent-spinner";
import { MarkdownContent } from "./markdown-content";

export function pendingAgentAction(messages?: ConversationMessage[]) {
  const last = messages?.at(-1);
  const reply = last?.role === "assistant" ? last : undefined;
  const pendingInquiry =
    reply?.inquiry?.status === "pending" ? reply : undefined;
  const pendingApproval =
    !pendingInquiry && reply?.approval?.status === "pending"
      ? reply
      : undefined;
  return { pendingInquiry, pendingApproval };
}

export function AgentReply({ message }: { message: ConversationMessage }) {
  const { jobStatus, content, inquiry, approval } = message;
  const waiting =
    inquiry?.status === "pending" || approval?.status === "pending";
  const active = jobStatus === "processing" && !waiting;
  const status =
    !content || (content.length < 90 && isAgentStatusText(content));
  if (jobStatus === "failed")
    return (
      <p role="alert" className="whitespace-pre-wrap text-red-300">
        {content || "请求失败，请重试"}
      </p>
    );
  return (
    <>
      {content &&
        !(status && (active || waiting)) &&
        inquiry?.status !== "pending" &&
        !content.startsWith("正在发起询问") && (
          <MarkdownContent>{content}</MarkdownContent>
        )}
      {active && (
        <div
          role="status"
          className="flex items-center gap-2 text-sm text-zinc-400"
        >
          <CrescentSpinner size={16} className="text-zinc-200" />
          <span>
            {status && content ? content : content ? "正在回复…" : "正在思考…"}
          </span>
        </div>
      )}
    </>
  );
}
