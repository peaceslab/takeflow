"use client";

import { Sparkles } from "lucide-react";
import { useAgentPanel } from "./AgentPanelContext";

/** 画布右下角的智能体入口，点击打开右侧浮动面板；面板打开时隐藏。 */
export function AgentEntryButton() {
  const { setOpen, open } = useAgentPanel();

  return (
    <button
      type="button"
      aria-label="与 AI 对话"
      aria-expanded={open}
      onClick={() => setOpen(true)}
      className={`fixed bottom-6 right-6 z-20 flex h-11 items-center gap-2 rounded-full border border-white/10 bg-[#1f1f1f] pl-4 pr-5 text-sm font-medium text-zinc-100 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:border-white/20 hover:bg-[#262626] cursor-pointer ${
        open ? "pointer-events-none translate-x-4 opacity-0" : "pointer-events-auto opacity-100"
      }`}
    >
      <Sparkles className="h-4 w-4 text-zinc-300" />
      与 AI 对话
    </button>
  );
}
