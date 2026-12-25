"use client";

import { useState } from "react";
import { IconChevron } from "./icons";
import type { AgentInquiry } from "@/lib/agent-inquiry";

export function AgentInquiryPicker({
  inquiry,
  onSubmit,
  onCancel,
}: {
  inquiry: AgentInquiry;
  onSubmit: (answers: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(inquiry.questions.map((item) => [item.id, item.answer || ""])),
  );

  function pick(questionId: string, label: string) {
    setDrafts((prev) => ({ ...prev, [questionId]: label }));
  }

  function submit() {
    const answers = Object.fromEntries(
      inquiry.questions.map((item) => [item.id, drafts[item.id]?.trim() || ""]),
    );
    if (inquiry.questions.some((item) => !answers[item.id])) return;
    onSubmit(answers);
  }

  const ready = inquiry.questions.every((item) => drafts[item.id]?.trim());

  return (
    <div className="rounded-[24px] border border-white/8 bg-[#1d1d20] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium tracking-wide text-zinc-300">
            {inquiry.persona || "询问"}
          </p>
          {inquiry.reason ? (
            <p className="mt-1 text-[13px] leading-6 text-zinc-400">{inquiry.reason}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded-full bg-white/8 px-3 text-[13px] text-zinc-200 hover:bg-white/12"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={submit}
            className="h-8 rounded-full bg-white px-3 text-[13px] font-medium text-zinc-950 disabled:bg-white/12 disabled:text-zinc-500"
          >
            确认
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-4">
        {inquiry.questions.map((question) => {
          const selected = drafts[question.id]?.trim() || "";
          return (
            <div key={question.id}>
              <p className="text-[14px] text-zinc-100">{question.title}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {question.options.map((option) => {
                  const active = selected === option.label;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => pick(question.id, option.label)}
                      className={`rounded-full px-3 py-1.5 text-[13px] transition-colors ${
                        active
                          ? "bg-white text-zinc-950"
                          : "bg-white/8 text-zinc-200 hover:bg-white/12"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {question.allowCustom !== false ? (
                <input
                  value={drafts[question.id] || ""}
                  onChange={(event) =>
                    setDrafts((prev) => ({ ...prev, [question.id]: event.target.value }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submit();
                    }
                  }}
                  placeholder="自定义"
                  className="mt-2 h-9 w-full rounded-xl bg-white/8 px-3 text-[13px] text-zinc-100 outline-none placeholder:text-zinc-500"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AgentInquiryLog({ inquiry }: { inquiry: AgentInquiry }) {
  const [open, setOpen] = useState(true);
  const cancelled = inquiry.status === "cancelled";
  const answered = inquiry.questions.filter((item) => item.answer?.trim()).length;

  return (
    <div className="mt-3 w-full rounded-2xl border border-white/8 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-10 w-full items-center gap-2 px-3 text-left text-[13px] text-zinc-400 hover:text-zinc-200"
      >
        <IconChevron className={`size-4 transition-transform ${open ? "" : "-rotate-90"}`} />
        <span>{cancelled ? "已取消询问" : "已询问"}</span>
        {cancelled ? null : (
          <span className="text-zinc-600">
            {answered}/{inquiry.questions.length}
          </span>
        )}
        {inquiry.persona ? <span className="ml-auto truncate text-zinc-600">{inquiry.persona}</span> : null}
      </button>
      {open ? (
        <div className="border-t border-white/6 px-3 pb-3 pt-2">
          {inquiry.reason ? (
            <p className="mb-2 text-[12px] leading-5 text-zinc-500">{inquiry.reason}</p>
          ) : null}
          <ul className="flex flex-col gap-1.5 text-[13px] leading-6 text-zinc-300">
            {inquiry.questions.map((item) => (
              <li key={item.id}>
                <span className="text-zinc-400">{item.title}</span>
                {item.answer ? (
                  <span className="text-zinc-100">：{item.answer}</span>
                ) : (
                  <span className="text-zinc-600">{cancelled ? "（已取消）" : "（待回答）"}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
