"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@canvas/components/ui/popover";
import {
  dismissNodeFailureNotice,
  getNodeFailureNoticeVersion,
  isNodeFailureNoticePending,
  subscribeNodeFailureNotice,
} from "@canvas/lib/flow/nodeFailureNotice";

const FAILURE_NOTICE_MS = 5000;
const HOVER_CLOSE_DELAY_MS = 160;

function useNodeFailureNoticePending(
  nodeId: string | null | undefined,
  error: string | null | undefined,
) {
  useSyncExternalStore(
    subscribeNodeFailureNotice,
    getNodeFailureNoticeVersion,
    getNodeFailureNoticeVersion,
  );
  return isNodeFailureNoticePending(nodeId, error);
}

export function NodeFailureStatusHint({
  error,
  label,
}: {
  error: string;
  label: string;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current == null) return;
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  };

  const show = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const hideSoon = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  useEffect(() => () => clearCloseTimer(), []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          className="nodrag nopan cursor-default text-[11px] text-muted-foreground"
          aria-label={t("titleBar.failureReason")}
          onMouseEnter={show}
          onMouseLeave={hideSoon}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {label}
        </span>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        className="z-[1400] w-auto max-w-sm p-2 nodrag nopan nowheel prevent-zoom"
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <p className="max-h-48 overflow-y-auto select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground">
          {error}
        </p>
      </PopoverContent>
    </Popover>
  );
}

export function NodeFailureNoticeBanner({
  nodeId,
  error,
}: {
  nodeId: string | null;
  error: string;
}) {
  const t = useTranslations("flow");
  const pending = useNodeFailureNoticePending(nodeId, error);
  const hoveringRef = useRef(false);
  const remainingRef = useRef(FAILURE_NOTICE_MS);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current == null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => {
    remainingRef.current = FAILURE_NOTICE_MS;
  }, [nodeId, error]);

  useEffect(() => {
    if (!pending || !nodeId) return;

    const schedule = () => {
      clearTimer();
      if (hoveringRef.current) return;
      startedAtRef.current = Date.now();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        dismissNodeFailureNotice(nodeId, error);
      }, remainingRef.current);
    };

    schedule();
    return () => clearTimer();
  }, [pending, nodeId, error]);

  if (!pending || !nodeId) return null;

  return (
    <div
      className="flex items-start gap-2 text-xs text-foreground/80"
      onMouseEnter={() => {
        hoveringRef.current = true;
        if (timerRef.current == null) return;
        clearTimer();
        remainingRef.current = Math.max(
          800,
          remainingRef.current - (Date.now() - startedAtRef.current),
        );
      }}
      onMouseLeave={() => {
        hoveringRef.current = false;
        if (!pending) return;
        startedAtRef.current = Date.now();
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          dismissNodeFailureNotice(nodeId, error);
        }, remainingRef.current);
      }}
    >
      <p className="min-w-0 flex-1 select-text whitespace-pre-wrap break-words leading-relaxed">
        {error}
      </p>
      <button
        type="button"
        aria-label={t("ops.dismissFailure")}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground nodrag nopan prevent-zoom"
        onClick={() => dismissNodeFailureNotice(nodeId, error)}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
