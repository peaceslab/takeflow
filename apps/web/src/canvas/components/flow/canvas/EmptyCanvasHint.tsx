"use client";

import { useTranslations } from "next-intl";

export function EmptyCanvasHint() {
  const t = useTranslations("flow.overlay");
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
      <div className="relative flex h-[300px] w-[440px] items-center justify-center">
        <div className="empty-canvas-dots" aria-hidden />
        <div className="empty-canvas-wave" aria-hidden />

        <div className="relative flex items-center gap-5 text-[13px] text-zinc-400">
          <span>{t("doubleClick")}</span>
          <span className="relative flex size-7 items-center justify-center" aria-hidden>
            <span className="empty-canvas-ripple absolute left-[6px] top-[4.5px] size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/50" />
            <svg viewBox="0 0 24 24" className="empty-canvas-cursor size-6 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">
              <defs>
                <linearGradient id="empty-canvas-cursor-fill" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#f4f4f5" />
                  <stop offset="100%" stopColor="#a1a1aa" />
                </linearGradient>
              </defs>
              <path
                d="M4 2.5 20 10.2l-6.8 2.1-2.4 6.9L4 2.5Z"
                fill="url(#empty-canvas-cursor-fill)"
                stroke="#18181b"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span>{t("emptyHint")}</span>
        </div>
      </div>
    </div>
  );
}
