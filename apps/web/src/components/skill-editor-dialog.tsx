"use client";

import { useState } from "react";
import { IconClose } from "./icons";
import {
  SKILL_LIMITS,
  emptySkillDraft,
  slugifySkillName,
  validateSkillDraft,
  type SkillDraft,
} from "@/lib/skill-document";

export function SkillEditorDialog({
  open,
  title,
  initial,
  nameLocked,
  saving,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  initial?: SkillDraft | null;
  nameLocked?: boolean;
  saving?: boolean;
  error?: string;
  onClose: () => void;
  onSave: (draft: SkillDraft) => void;
}) {
  if (!open) return null;
  return (
    <SkillEditorForm
      key={initial ? `${initial.name}:${initial.title}:${initial.description}:${initial.instructions}` : "new"}
      title={title}
      initial={initial}
      nameLocked={nameLocked}
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function SkillEditorForm({
  title,
  initial,
  nameLocked,
  saving,
  error,
  onClose,
  onSave,
}: {
  title: string;
  initial?: SkillDraft | null;
  nameLocked?: boolean;
  saving?: boolean;
  error?: string;
  onClose: () => void;
  onSave: (draft: SkillDraft) => void;
}) {
  const [draft, setDraft] = useState<SkillDraft>(initial || emptySkillDraft());
  const errors = validateSkillDraft({ ...draft, name: slugifySkillName(draft.name) });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#161616] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <h2 className="text-base font-medium text-zinc-100">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            aria-label="关闭"
          >
            <IconClose />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <label className="block">
            <span className="text-[12px] text-zinc-500">名称</span>
            <input
              value={draft.name}
              disabled={nameLocked || saving}
              maxLength={SKILL_LIMITS.name}
              placeholder="poster-layout"
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/4 px-3 font-mono text-sm text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-60"
            />
            <span className="mt-1 block text-[11px] text-zinc-600">调用时输入 /名称，只能用小写字母、数字和连字符。</span>
          </label>
          <label className="block">
            <span className="text-[12px] text-zinc-500">标题</span>
            <input
              value={draft.title}
              disabled={saving}
              maxLength={SKILL_LIMITS.title}
              placeholder="海报构图"
              onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/4 px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
            />
          </label>
          <label className="block">
            <span className="text-[12px] text-zinc-500">描述</span>
            <textarea
              value={draft.description}
              disabled={saving}
              maxLength={SKILL_LIMITS.description}
              rows={3}
              placeholder="这个技能适合做什么"
              onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
              className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-white/4 px-3 py-2 text-sm leading-6 text-zinc-100 outline-none placeholder:text-zinc-600"
            />
          </label>
          <label className="block">
            <span className="text-[12px] text-zinc-500">指令</span>
            <textarea
              value={draft.instructions}
              disabled={saving}
              maxLength={SKILL_LIMITS.instructions}
              rows={10}
              placeholder="写给智能体的步骤"
              onChange={(event) => setDraft((current) => ({ ...current, instructions: event.target.value }))}
              className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-white/4 px-3 py-2 text-sm leading-6 text-zinc-100 outline-none placeholder:text-zinc-600"
            />
          </label>
          {error ? <p className="text-sm text-amber-300">{error}</p> : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-white/8 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full px-4 text-sm text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || errors.length > 0}
            onClick={() => onSave({ ...draft, name: slugifySkillName(draft.name) })}
            className="h-9 rounded-full bg-zinc-100 px-4 text-sm font-medium text-black disabled:opacity-40"
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
