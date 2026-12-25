export type AgentInquiryOption = {
  id: string;
  label: string;
};

export type AgentInquiryQuestion = {
  id: string;
  title: string;
  options: AgentInquiryOption[];
  allowCustom?: boolean;
  answer?: string;
};

export type AgentInquiry = {
  status: "pending" | "answered" | "cancelled";
  persona?: string;
  reason?: string;
  questions: AgentInquiryQuestion[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function normalizeOption(value: unknown, index: number): AgentInquiryOption | null {
  const rec = asRecord(value);
  const label = typeof rec?.label === "string" ? rec.label.trim() : "";
  if (!label) return null;
  const id = typeof rec?.id === "string" && rec.id.trim() ? rec.id.trim() : `opt-${index + 1}`;
  return { id, label };
}

function normalizeQuestion(value: unknown, index: number): AgentInquiryQuestion | null {
  const rec = asRecord(value);
  const title = typeof rec?.title === "string" ? rec.title.trim() : "";
  if (!title) return null;
  const options = (Array.isArray(rec?.options) ? rec.options : [])
    .map(normalizeOption)
    .filter((item): item is AgentInquiryOption => Boolean(item))
    .slice(0, 4);
  if (options.length < 2) return null;
  const id = typeof rec?.id === "string" && rec.id.trim() ? rec.id.trim() : `q-${index + 1}`;
  return {
    id,
    title,
    options,
    allowCustom: rec?.allowCustom !== false,
    answer: typeof rec?.answer === "string" && rec.answer.trim() ? rec.answer.trim() : undefined,
  };
}

export function normalizeInquiry(value: unknown): AgentInquiry | undefined {
  const rec = asRecord(value);
  if (!rec) return undefined;
  const nested = asRecord(rec.inquiry) || rec;
  const questions = (Array.isArray(nested.questions) ? nested.questions : [])
    .map(normalizeQuestion)
    .filter((item): item is AgentInquiryQuestion => Boolean(item))
    .slice(0, 4);
  if (questions.length === 0) return undefined;
  return {
    status:
      nested.status === "answered" ? "answered" : nested.status === "cancelled" ? "cancelled" : "pending",
    persona: typeof nested.persona === "string" ? nested.persona.trim() : undefined,
    reason: typeof nested.reason === "string" ? nested.reason.trim() : undefined,
    questions,
  };
}

export function inquiryFallbackText(inquiry: AgentInquiry) {
  if (inquiry.reason) return inquiry.reason;
  if (inquiry.persona) return `先以${inquiry.persona}的身份确认几件事。`;
  return "先确认这几件事，再继续。";
}

export function formatInquiryHistory(inquiry: AgentInquiry) {
  const head = inquiry.persona ? `[询问·${inquiry.persona}]` : "[询问]";
  if (inquiry.status === "cancelled") {
    return [head, inquiry.reason, "用户取消了这次询问，没有回答。"].filter(Boolean).join("\n");
  }
  const lines = inquiry.questions.map((item) => {
    const answer = item.answer?.trim();
    return `- ${item.title}${answer ? `：${answer}` : "（待回答）"}`;
  });
  return [head, inquiry.reason, ...lines].filter(Boolean).join("\n");
}

export function formatInquiryReply(inquiry: AgentInquiry, answers: Record<string, string>) {
  const lines = inquiry.questions
    .map((item) => {
      const answer = answers[item.id]?.trim();
      return answer ? `${item.title}：${answer}` : "";
    })
    .filter(Boolean);
  return lines.join("\n");
}

export function applyInquiryAnswers(inquiry: AgentInquiry, answers: Record<string, string>): AgentInquiry {
  return {
    ...inquiry,
    status: "answered",
    questions: inquiry.questions.map((item) => ({
      ...item,
      answer: answers[item.id]?.trim() || item.answer,
    })),
  };
}
