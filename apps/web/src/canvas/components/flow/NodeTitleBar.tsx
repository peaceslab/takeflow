"use client";

import { useTranslations } from "next-intl";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNodeId, useStore } from "@xyflow/react";
import { TITLE_TAG_COLORS, type TitleTagColorId } from "@canvas/lib/flow/titleTagColor";
import {
  clearNodeFailureNotice,
  noteNodeFailure,
} from "@canvas/lib/flow/nodeFailureNotice";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { NodeFailureStatusHint } from "@canvas/components/flow/NodeFailureNotice";
import { cn } from "@canvas/lib/utils";

export type NodeStatus =
  | "idle"
  | "pending"
  | "processing"
  | "completed"
  | "failed";

/** 合规通道菜单仍引用这些文案常量 */
export const ARK_COMPLIANCE_APPROVED_TOOLTIP =
  "\u6ee1\u8840\u7248\u89d2\u8272\u5df2\u5408\u89c4，\u5df2\u53ef\u7528\u4e8e\u6ee1\u8840\u7248\u751f\u6210";
export const ARK_COMPLIANCE_FAILED_TOOLTIP = "\u6ee1\u8840\u7248\u89d2\u8272\u8fdd\u89c4";

export const DAWNLOAD_COMPLIANCE_REVIEWING_TOOLTIP = "\u8865\u8d34\u7248\u89d2\u8272\u8ba4\u8bc1\u4e2d";
export const DAWNLOAD_COMPLIANCE_APPROVED_TOOLTIP =
  "\u8865\u8d34\u7248\u89d2\u8272\u5df2\u8ba4\u8bc1，\u5df2\u53ef\u7528\u4e8e\u8865\u8d34\u7248\u751f\u6210";
export const DAWNLOAD_COMPLIANCE_FAILED_TOOLTIP = "\u8865\u8d34\u7248\u89d2\u8272\u8ba4\u8bc1\u5931\u8d25";

export { TITLE_TAG_COLORS, type TitleTagColorId };

function resolveTitleTagColor(raw: unknown): (typeof TITLE_TAG_COLORS)[number] | null {
  if (typeof raw !== "string" || raw === "") return null;
  return TITLE_TAG_COLORS.find((item) => item.id === raw) ?? null;
}

/** 颜色标记改在顶部工具栏设置。这里只把颜色写到节点上，供筛选高亮使用。 */
function NodeTitleTagMark({ hostRef }: { hostRef: { current: HTMLDivElement | null } }) {
  const nodeId = useNodeId();
  const storedColor = useStore((state) => {
    if (!nodeId) return "";
    const node = state.nodeLookup.get(nodeId);
    const value = node?.data?.titleTagColor;
    return typeof value === "string" ? value : "";
  });
  const color = resolveTitleTagColor(storedColor);

  useLayoutEffect(() => {
    const host = hostRef.current?.closest(".react-flow__node");
    if (!(host instanceof HTMLElement)) return;
    if (color) host.setAttribute("data-title-tag", color.id);
    else host.removeAttribute("data-title-tag");
    return () => host.removeAttribute("data-title-tag");
  }, [color, hostRef]);

  return null;
}

export interface NodeTitleBarProps {
  selected: boolean;
  displayName: string;
  localName: string;
  placeholder?: string;
  status?: NodeStatus;
  statusLabels?: Partial<Record<NodeStatus, string | null>>;
  className?: string;
  style?: CSSProperties;
  autoFocus?: boolean;
  onPointerDownCapture?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onChange: (val: string) => void;
  onFocusStart?: () => void;
  onBlurCommit: (val: string) => void;
  onBlurEnd?: () => void;
  readOnly?: boolean;
}

export function NodeTitleBar({
  selected,
  displayName,
  localName,
  placeholder,
  status = "idle",
  statusLabels,
  className,
  style,
  autoFocus = false,
  onPointerDownCapture,
  onChange,
  onFocusStart,
  onBlurCommit,
  onBlurEnd,
  readOnly = false,
}: NodeTitleBarProps) {
  const t = useTranslations("flow");
  const resolvedPlaceholder = placeholder ?? t("titleBar.node");
  const nodeId = useNodeId();
  const { groupRuns } = useFlowContext();
  const groupRunPhase =
    nodeId && groupRuns?.some((run) => run.runningNodeIds.includes(nodeId))
      ? "running"
      : nodeId && groupRuns?.some((run) => run.standbyNodeIds.includes(nodeId))
        ? "standby"
        : null;
  const resolvedStatus = status || "idle";
  const failureError = useStore((state) => {
    if (!nodeId) return "";
    const value = state.nodeLookup.get(nodeId)?.data?.error;
    return typeof value === "string" ? value.trim() : "";
  });
  const sawActiveRunRef = useRef(
    resolvedStatus === "pending" || resolvedStatus === "processing",
  );
  const labelMap = {
    idle: null,
    pending: t("titleBar.generating"),
    processing: t("titleBar.generating"),
    completed: t("titleBar.done"),
    failed: t("titleBar.failed"),
    ...statusLabels,
  };
  const statusText = labelMap[resolvedStatus];
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoFocus || readOnly) return;
    inputRef.current?.focus();
  }, [autoFocus, readOnly]);

  useEffect(() => {
    if (!nodeId) return;
    if (resolvedStatus === "pending" || resolvedStatus === "processing") {
      sawActiveRunRef.current = true;
      clearNodeFailureNotice(nodeId);
      return;
    }
    if (resolvedStatus === "failed" && failureError) {
      if (sawActiveRunRef.current) {
        noteNodeFailure(nodeId, failureError);
        sawActiveRunRef.current = false;
      }
      return;
    }
    if (resolvedStatus !== "failed") {
      sawActiveRunRef.current = false;
      clearNodeFailureNotice(nodeId);
    }
  }, [failureError, nodeId, resolvedStatus]);

  return (
    <div
      ref={barRef}
      className={cn(
        "node-title-bar absolute left-0 right-0 bottom-full z-20 mb-2 flex min-w-0 items-center justify-between overflow-hidden text-sm font-semibold px-1",
        className,
      )}
      style={style}
      onPointerDownCapture={onPointerDownCapture}
    >
      <NodeTitleTagMark hostRef={barRef} />
      {selected && !readOnly ? (
        <input
          ref={inputRef}
          type="text"
          value={localName}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocusStart}
          onBlur={() => {
            onBlurEnd?.();
            if (localName.trim()) {
              onBlurCommit(localName.trim());
            }
          }}
          className="min-w-0 flex-1 bg-transparent border-none outline-none focus:outline-none focus:ring-0 rounded px-1 -mx-1 truncate"
          placeholder={placeholder}
        />
      ) : (
        <div className="min-w-0 flex-1 text-(--foreground)/60 text-sm truncate px-1 -mx-1">
          {displayName || resolvedPlaceholder}
        </div>
      )}

      <div className="ml-2 flex shrink-0 items-center gap-1.5">
        {groupRunPhase ? (
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-[11px] font-medium leading-none",
              groupRunPhase === "running"
                ? "bg-blue-500 text-white"
                : "bg-yellow-400 text-neutral-950",
            )}
          >
            {groupRunPhase === "running" ? t("titleBar.running") : t("titleBar.waiting")}
          </span>
        ) : null}
        {statusText ? (
          resolvedStatus === "failed" && failureError ? (
            <NodeFailureStatusHint error={failureError} label={statusText} />
          ) : (
            <div className="text-[11px] text-muted-foreground">{statusText}</div>
          )
        ) : null}
      </div>
    </div>
  );
}
