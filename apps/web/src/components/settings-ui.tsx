"use client";

import { useState, type ReactNode } from "react";
import { IconEye, IconEyeOff } from "./icons";

export type Feedback = { ok: boolean; text: string } | null;

export function PanelHeader({
  title,
  summary,
  status,
  actions,
}: {
  title: string;
  summary?: ReactNode;
  status?: { ready: boolean; label: string };
  actions?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h2 className="truncate text-xl font-medium text-zinc-100">{title}</h2>
          {status ? <StatusBadge ready={status.ready} label={status.label} /> : null}
        </div>
        {summary ? <p className="mt-1.5 text-sm text-zinc-500">{summary}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function StatusBadge({ ready, label }: { ready: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] ${
        ready ? "bg-emerald-500/12 text-emerald-300" : "bg-white/6 text-zinc-400"
      }`}
    >
      <span className={`size-1.5 rounded-full ${ready ? "bg-emerald-400" : "bg-zinc-500"}`} />
      {label}
    </span>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-white/8 bg-[#121212]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/6 px-5 py-4">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-zinc-100">{title}</h3>
          {description ? <p className="mt-0.5 text-xs text-zinc-500">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs text-zinc-400">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[11px] leading-5 text-zinc-600">{hint}</span> : null}
    </label>
  );
}

const INPUT_CLASS =
  "h-9 w-full rounded-lg border border-white/8 bg-black/30 px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-white/25";

export function TextInput({
  value,
  onChange,
  placeholder,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onEnter?: () => void;
}) {
  return (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onEnter?.();
      }}
      placeholder={placeholder}
      spellCheck={false}
      className={INPUT_CLASS}
    />
  );
}

export function SecretInput({
  value,
  onChange,
  placeholder = "sk-...",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        className={`${INPUT_CLASS} pr-9`}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "隐藏密钥" : "显示密钥"}
        className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
      >
        {visible ? <IconEyeOff className="size-3.5" /> : <IconEye className="size-3.5" />}
      </button>
    </div>
  );
}

export function Button({
  children,
  onClick,
  disabled,
  variant = "secondary",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger";
}) {
  const tone =
    variant === "primary"
      ? "bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-white/30 disabled:text-zinc-600"
      : variant === "danger"
        ? "bg-rose-500/12 text-rose-300 hover:bg-rose-500/20"
        : "bg-white/8 text-zinc-200 hover:bg-white/12 disabled:text-zinc-600 disabled:hover:bg-white/8";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] transition-colors disabled:cursor-not-allowed ${tone}`}
    >
      {children}
    </button>
  );
}

export function FeedbackText({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <span className={`min-w-0 text-xs leading-5 ${feedback.ok ? "text-emerald-300" : "text-rose-300"}`}>
      {feedback.text}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
        checked ? "bg-emerald-500" : "bg-white/12 hover:bg-white/18"
      }`}
    >
      <span
        className={`absolute left-0 top-0.5 size-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function ApiNotes({ children }: { children: ReactNode }) {
  return (
    <details className="group border-t border-white/6 px-5 py-3">
      <summary className="cursor-pointer select-none list-none text-xs text-zinc-500 hover:text-zinc-300">
        <span className="inline-block transition-transform group-open:rotate-90">›</span> 接口说明
      </summary>
      <div className="mt-2 text-xs leading-6 text-zinc-500 [&_code]:rounded [&_code]:bg-white/6 [&_code]:px-1 [&_code]:text-zinc-300">
        {children}
      </div>
    </details>
  );
}
