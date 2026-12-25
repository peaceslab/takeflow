"use client";

import { useTranslations } from "next-intl";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { cn } from "@canvas/lib/utils";

const PILL_BACKGROUND =
  "radial-gradient(94.74% 157.5% at 50% 21.25%, rgb(26, 26, 26) 0%, rgb(101, 103, 102) 100%)";

export type FlowSubmitPillProps = {
  /** 外部 loading（mutation / 节点 status） */
  loading?: boolean;
  /** 表单未就绪等禁用（不含 loading） */
  disabled?: boolean;
  onSubmit: () => void | Promise<void>;
  /** 空闲态按钮 title */
  submitTitle?: string;
  /** loading 态按钮 title */
  busyTitle?: string;
  /** 无障碍 label，默认与 submitTitle / busyTitle 一致 */
  ariaLabel?: string;
  className?: string;
};

/**
 * 画布发送药丸按钮。
 * 内置点击即锁：第一次点击立刻 loading，请求结束前忽略重复点击。
 */
export function FlowSubmitPill({
  loading = false,
  disabled = false,
  onSubmit,
  submitTitle,
  busyTitle,
  ariaLabel,
  className,
}: FlowSubmitPillProps) {
  const t = useTranslations("flow");
  const [localSubmitting, setLocalSubmitting] = useState(false);
  const prevExternalLoadingRef = useRef(false);
  const externalLoadingRef = useRef(loading);
  /** 同步锁：不依赖 re-render，同 tick 连点也只放行一次 */
  const localSubmittingRef = useRef(false);

  const isBusy = loading || localSubmitting;
  const isDisabled = disabled || isBusy;

  useLayoutEffect(() => {
    externalLoadingRef.current = loading;
    if (prevExternalLoadingRef.current && !loading) {
      localSubmittingRef.current = false;
      // 异步清除 UI 锁，避免在 effect 体内同步 setState 触发 lint/级联渲染
      queueMicrotask(() => {
        setLocalSubmitting(false);
      });
    }
    prevExternalLoadingRef.current = loading;
  }, [loading]);

  const releaseLocalLockIfIdle = useCallback(() => {
    if (!externalLoadingRef.current) {
      localSubmittingRef.current = false;
      setLocalSubmitting(false);
    }
  }, []);

  const handleSubmit = useCallback(() => {
    // 用 ref 读 loading，避免 useCallback 闭包滞后于父组件 isPending / status 更新
    if (disabled || externalLoadingRef.current || localSubmittingRef.current) {
      return;
    }
    localSubmittingRef.current = true;
    setLocalSubmitting(true);
    try {
      const result = onSubmit();
      void Promise.resolve(result)
        .catch(() => {
          // 错误由 onSubmit 自行 toast；此处仅避免 unhandled rejection
        })
        .finally(() => {
          // 留一帧给父组件 re-render（pending / isPending → loading=true），避免过早释放 ref 锁
          requestAnimationFrame(() => {
            queueMicrotask(releaseLocalLockIfIdle);
          });
        });
    } catch {
      releaseLocalLockIfIdle();
    }
  }, [disabled, onSubmit, releaseLocalLockIfIdle]);

  const resolvedSubmitTitle = submitTitle ?? t("submit.send");
  const resolvedBusyTitle = busyTitle ?? t("submit.busy");
  const resolvedAriaLabel = ariaLabel ?? (isBusy ? resolvedBusyTitle : resolvedSubmitTitle);

  return (
    <div
      className={cn(
        "flex items-center gap-1 rounded-full border border-white/10 p-1 shrink-0 backdrop-blur-[10px]",
        className,
      )}
      style={{ background: PILL_BACKGROUND }}
    >
      <Button
        type="button"
        size="icon"
        className="h-6 w-6 shrink-0 rounded-full bg-white text-black hover:bg-white/90 disabled:bg-white/70 disabled:opacity-50"
        onClick={handleSubmit}
        disabled={isDisabled}
        title={isBusy ? resolvedBusyTitle : resolvedSubmitTitle}
        aria-label={resolvedAriaLabel}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <ArrowUpRight className="h-3.5 w-3.5" />
        )}
      </Button>
    </div>
  );
}
