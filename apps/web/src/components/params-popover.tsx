"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconSliders } from "./icons";

export function ParamsPopover({
  upward = true,
  open,
  onToggle,
  onClose,
  summary,
  title,
  children,
}: {
  upward?: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  summary: string;
  title?: string;
  children: ReactNode;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      onClose();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onClose]);

  const panel = open
    ? createPortal(
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            left: Math.max(12, Math.min(anchor?.left ?? 12, window.innerWidth - 332)),
            ...(upward
              ? { bottom: window.innerHeight - (anchor?.top ?? 0) + 8 }
              : { top: (anchor?.bottom ?? 0) + 8 }),
            width: 320,
          }}
          className="z-[80] max-h-[min(28rem,70vh)] overflow-y-auto rounded-2xl border border-white/10 bg-[#222226] p-4 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
        >
          {title ? <div className="mb-3 text-xs text-zinc-500">{title}</div> : null}
          <div className="space-y-4">{children}</div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        title={summary}
        onClick={(event) => {
          setAnchor(event.currentTarget.getBoundingClientRect());
          onToggle();
        }}
        className="flex h-8 max-w-[280px] items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-300 hover:bg-white/8"
      >
        <IconSliders className="size-3.5 text-zinc-500" />
        <span className="truncate">{summary}</span>
      </button>
      {panel}
    </>
  );
}

export function ParamsSection({
  title,
  columns,
  children,
}: {
  title: string;
  columns: number;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <div className="text-xs font-medium text-zinc-500">{title}</div>
      <div className="rounded-xl bg-white/6 p-1">
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(columns, 1)}, minmax(0, 1fr))` }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function ParamsChip({
  active,
  disabled,
  title,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? "bg-white/14 text-zinc-50" : "text-zinc-400 hover:bg-white/8 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

export function RatioMark({ value }: { value: string }) {
  const [rawW, rawH] = value.split(":").map(Number);
  const width = Number.isFinite(rawW) && rawW > 0 ? rawW : 1;
  const height = Number.isFinite(rawH) && rawH > 0 ? rawH : 1;
  const max = 14;
  const scale = max / Math.max(width, height);
  return (
    <span
      className="inline-block rounded-[2px] border border-current opacity-70"
      style={{ width: Math.max(6, width * scale), height: Math.max(6, height * scale) }}
      aria-hidden
    />
  );
}
