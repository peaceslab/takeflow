import { clampImageCount, type ImageCount } from "./image-models";

export type AgentApprovalStatus = "pending" | "approved" | "denied";

export type AgentApprovalToolName = "generate_image" | "generate_video" | "mcp";

export type AgentApprovalJob = {
  approvalId: string;
  toolCallId: string;
  prompt: string;
  count: ImageCount;
  duration?: number;
};

export type AgentApproval = {
  approvalId: string;
  toolCallId: string;
  toolName: AgentApprovalToolName;
  prompt: string;
  count: ImageCount;
  jobs: AgentApprovalJob[];
  model: string;
  modelName: string;
  videoChannel?: string;
  ratio: string;
  resolution: string;
  quality?: string;
  duration?: number;
  referenceImages?: boolean;
  status: AgentApprovalStatus;
  resumeMessages?: unknown[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function normalizeJob(value: unknown): AgentApprovalJob | undefined {
  const rec = asRecord(value);
  if (!rec) return undefined;
  const approvalId = typeof rec.approvalId === "string" ? rec.approvalId.trim() : "";
  const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : "";
  if (!approvalId || !prompt) return undefined;
  const duration = Number(rec.duration);
  return {
    approvalId,
    toolCallId: typeof rec.toolCallId === "string" ? rec.toolCallId : approvalId,
    prompt,
    count: clampImageCount(rec.count),
    duration: Number.isFinite(duration) ? Math.round(duration) : undefined,
  };
}

export function approvalJobs(approval: Pick<AgentApproval, "approvalId" | "toolCallId" | "prompt" | "count" | "jobs">) {
  if (approval.jobs?.length) return approval.jobs;
  if (!approval.approvalId || !approval.prompt) return [];
  return [
    {
      approvalId: approval.approvalId,
      toolCallId: approval.toolCallId || approval.approvalId,
      prompt: approval.prompt,
      count: approval.count,
    },
  ];
}

export function approvalTotalCount(jobs: AgentApprovalJob[]) {
  return jobs.reduce((sum, job) => sum + job.count, 0);
}

export function normalizeApproval(value: unknown): AgentApproval | undefined {
  const rec = asRecord(value);
  if (!rec) return undefined;
  const nested = asRecord(rec.approval) || rec;
  const rawJobs = Array.isArray(nested.jobs) ? nested.jobs.map(normalizeJob).filter(Boolean) : [];
  const fallback = normalizeJob({
    approvalId: nested.approvalId,
    toolCallId: nested.toolCallId,
    prompt: nested.prompt,
    count: nested.count,
  });
  const jobs = (rawJobs.length ? rawJobs : fallback ? [fallback] : []) as AgentApprovalJob[];
  const first = jobs[0];
  if (!first) return undefined;
  const status: AgentApprovalStatus =
    nested.status === "approved" || nested.status === "denied" ? nested.status : "pending";
  const resumeMessages = Array.isArray(nested.resumeMessages) ? nested.resumeMessages : undefined;
  const duration = Number(nested.duration);
  return {
    approvalId: first.approvalId,
    toolCallId: first.toolCallId,
    toolName:
      nested.toolName === "generate_video" || nested.toolName === "mcp" ? nested.toolName : "generate_image",
    prompt: first.prompt,
    count: first.count,
    jobs,
    model: typeof nested.model === "string" ? nested.model : "",
    videoChannel: typeof nested.videoChannel === "string" ? nested.videoChannel : undefined,
    modelName: typeof nested.modelName === "string" ? nested.modelName : "",
    ratio: typeof nested.ratio === "string" ? nested.ratio : "",
    resolution: typeof nested.resolution === "string" ? nested.resolution : "",
    quality: typeof nested.quality === "string" ? nested.quality : undefined,
    duration: Number.isFinite(duration) ? duration : undefined,
    referenceImages: nested.referenceImages === true,
    status,
    resumeMessages: status === "pending" ? resumeMessages : undefined,
  };
}

export function isAgentStatusText(text: string) {
  return /^(准备生成|正在生成|正在提交|视频排队|正在思考|正在读取画布|正在整理画布修改|正在发起询问|正在分析图片|模型连接中断，正在重试|正在调用|正在连接|准备调用)/.test(text.trim());
}

export function keepAgentNarrative(original?: string, next?: string) {
  const base = original?.trim() || "";
  const extra = next?.trim() || "";
  const baseReal = base && !isAgentStatusText(base) ? base : "";
  const extraReal = extra && !isAgentStatusText(extra) ? extra : "";
  if (baseReal && extraReal) {
    if (baseReal.includes(extraReal)) return baseReal;
    if (extraReal.includes(baseReal)) return extraReal;
    return `${baseReal}\n\n${extraReal}`;
  }
  return baseReal || extraReal || extra || base;
}

export function approvalFallbackText(approval: AgentApproval) {
  if (approval.toolName === "mcp") {
    if (approval.status === "denied") return "已取消这次工具调用。";
    const n = approvalJobs(approval).length;
    return n > 1 ? `准备调用 ${n} 个外部工具，请确认后再执行。` : "准备调用外部工具，请确认后再执行。";
  }
  const video = approval.toolName === "generate_video";
  if (approval.status === "denied") return video ? "已取消这次视频。" : "已取消这次生图。";
  const n = approvalJobs(approval).length;
  if (video) {
    return n > 1 ? `准备生成 ${n} 条视频，请确认提示词后再执行。` : "准备生成视频，请确认提示词后再执行。";
  }
  if (n > 1) return `准备生成 ${n} 张不同画面，请确认提示词后再执行。`;
  return "准备生成图片，请确认提示词后再执行。";
}

function videoDurationLabel(approval: AgentApproval, jobs: AgentApprovalJob[]) {
  const seconds = jobs.map((job) => job.duration).filter((item): item is number => item != null);
  if (seconds.length > 1 && new Set(seconds).size > 1) return seconds.map((item) => `${item}秒`).join(" / ");
  const value = seconds[0] || approval.duration;
  return value ? `${value}秒` : "";
}

const QUALITY_HISTORY: Record<string, string> = {
  low: "标准",
  medium: "品质",
  high: "旗舰",
};

export function formatApprovalHistory(approval: AgentApproval) {
  const jobs = approvalJobs(approval);
  if (approval.toolName === "mcp") {
    const prompts =
      jobs.length > 1
        ? jobs.map((job, index) => `${index + 1}. ${job.prompt}`).join("\n")
        : approval.prompt;
    if (approval.status === "approved") return `[工具确认] 已确认：\n${prompts}`;
    if (approval.status === "denied") return "[工具确认] 用户取消了这次工具调用。";
    return `[工具确认] 待确认：\n${prompts}`;
  }
  const video = approval.toolName === "generate_video";
  const spec = [
    approval.modelName,
    approval.ratio,
    approval.resolution,
    video ? "" : approval.quality ? QUALITY_HISTORY[approval.quality] || approval.quality : "",
    video ? videoDurationLabel(approval, jobs) : jobs.length > 1 ? `${jobs.length}条画面` : `${approval.count}张`,
    video && jobs.length > 1 ? `${jobs.length}条` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const prompts =
    jobs.length > 1
      ? jobs
          .map((job, index) => {
            const seconds = video && job.duration ? `${job.duration}秒 · ` : "";
            return `${index + 1}. ${seconds}${job.prompt}`;
          })
          .join("\n")
      : approval.prompt;
  const label = video ? "视频确认" : "生图确认";
  if (approval.status === "approved") {
    return `[${label}] 已确认${spec ? `（${spec}）` : ""}：\n${prompts}`;
  }
  if (approval.status === "denied") {
    return `[${label}] 用户取消了这次${video ? "视频" : "生图"}。`;
  }
  return `[${label}] 待确认${spec ? `（${spec}）` : ""}：\n${prompts}`;
}

export function applyApprovalInputsToMessages(
  messages: unknown[],
  jobs: AgentApprovalJob[],
): unknown[] {
  const byCall = new Map(jobs.map((job) => [job.toolCallId, job]));
  return messages.map((item) => {
    const rec = asRecord(item);
    if (!rec || rec.role !== "assistant" || !Array.isArray(rec.content)) return item;
    return {
      ...rec,
      content: rec.content.map((part) => {
        const next = asRecord(part);
        if (!next || next.type !== "tool-call") return part;
        const toolCallId = typeof next.toolCallId === "string" ? next.toolCallId : "";
        const job = byCall.get(toolCallId);
        if (!job) return part;
        const input = asRecord(next.input) || {};
        return {
          ...next,
          input: {
            ...input,
            prompt: job.prompt,
            count: job.count,
            ...(job.duration != null ? { duration: job.duration } : {}),
          },
        };
      }),
    };
  });
}
