"use client";

import { useTranslations } from "next-intl";

import { useMemo, useState, memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer } from "@xyflow/react";
import { CrescentSpinner } from "@/components/crescent-spinner";
import { Card } from "@canvas/components/ui/card";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { ReversePromptResultView } from "@canvas/components/flow/reverse-prompt/ReversePromptResultView";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { normalizeReversePromptResult } from "@canvas/lib/flow/reversePromptResult";
import { getNodeTypeDefaultName } from "@canvas/lib/flow/constants";
import { cn } from "@canvas/lib/utils";
import type { ReversePromptResult } from "@canvas/types/reversePrompt";

/** 对齐 Prompt Vision 双栏结果区 */
const DEFAULT_WIDTH = 1100;
const DEFAULT_HEIGHT = 720;
const MIN_WIDTH = 880;
const MIN_HEIGHT = 560;

function resolveReversePrompt(
  data: NodeProps["data"],
): ReversePromptResult | null {
  const sourceImageUrl =
    (typeof data?.sourceImageUrl === "string" && data.sourceImageUrl) ||
    "";

  const raw = data?.reversePrompt;
  if (raw) {
    const normalized = normalizeReversePromptResult(raw, sourceImageUrl);
    if (normalized) {
      return {
        ...normalized,
        sourceImageUrl:
          normalized.sourceImageUrl || sourceImageUrl || "",
      };
    }
    // 校验失败则视为无结果，不强制拼接空字段冒充成功
  }

  if (typeof data?.result === "string" && data.result.trim()) {
    return normalizeReversePromptResult(data.result, sourceImageUrl);
  }

  return null;
}

export const ReversePromptNode = memo(function ReversePromptNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const { updateNode, isReadOnly } = useFlowContext();
  const [localName, setLocalName] = useState(
    (data?.name as string) || getNodeTypeDefaultName("reversePromptNode"),
  );
  const [isEditingName, setIsEditingName] = useState(false);

  const status = ((data?.status as string) || "idle") as NodeStatus;
  const errorMessage =
    typeof data?.error === "string" ? data.error : undefined;

  const reversePrompt = useMemo(() => resolveReversePrompt(data), [data]);

  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  const isBusy = status === "pending" || status === "processing";
  /** 有结构化结果且非忙碌/失败即可展示（含 idle 残留结果，如粘贴副本） */
  const showResult = !!reversePrompt && !isBusy && status !== "failed";
  /** completed 但结构化结果解析失败 → 当作失败展示，避免「暂无分析结果」误导 */
  const showParseFailed =
    status === "completed" && !reversePrompt && !isBusy;

  return (
    <div
      className={cn(
        "relative flex flex-col gap-3 overflow-visible",
        !selected && "nopan",
      )}
      style={{
        width: width || DEFAULT_WIDTH,
        minWidth: MIN_WIDTH,
        height: height || DEFAULT_HEIGHT,
        minHeight: MIN_HEIGHT,
      }}
    >
      <NodeResizer
        minWidth={MIN_WIDTH}
        minHeight={MIN_HEIGHT}
        isVisible={selected && !isReadOnly}
      />

      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("reversePromptNode")}
        status={status}
        statusLabels={{
          pending: t("reverse.analyzing"),
          processing: t("reverse.analyzing"),
        }}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      <div className="relative min-h-0 flex-1">
        <Card
          className={cn(
            "node-surface relative flex h-full flex-col overflow-hidden border-0 bg-[#0b0b0b] p-3 shadow-none ring-1 transition-shadow",
            selected ? "ring-white/30 shadow-lg" : "ring-white/10",
          )}
        >
          <NodeTopProgressLine
            status={
              status as "pending" | "processing" | "completed" | "failed"
            }
          />

          {/* prevent-zoom：画布 noWheelClassName；内部 overflow 滚动不触发 panOnScroll */}
          <div className="nowheel prevent-zoom relative min-h-0 flex-1 overflow-hidden">
            {isBusy && !showResult ? (
              <div className="flex h-full flex-col items-center justify-center gap-3">
                <div className="h-full w-full animate-pulse rounded-md bg-white/5" />
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <CrescentSpinner size={24} className="text-white/80" label={t("reverse.analyzing")} />
                  <span className="text-sm text-white/70">{t("reverse.analyzing")}</span>
                </div>
              </div>
            ) : null}

            {(status === "failed" || showParseFailed) && !showResult ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  {errorMessage ||
                    (showParseFailed ? t("reverse.parseFailed") : t("reverse.failed"))}
                </p>
              </div>
            ) : null}

            {showResult && reversePrompt ? (
              <ReversePromptResultView result={reversePrompt} />
            ) : null}

            {!isBusy &&
            status !== "failed" &&
            !showParseFailed &&
            !showResult ? (
              <div className="flex h-full items-center justify-center p-6">
                <p className="text-sm text-white/40">{t("reverse.empty")}</p>
              </div>
            ) : null}
          </div>
        </Card>

        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("reversePromptNode", "target")}
        />
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("reversePromptNode", "source")}
        />
      </div>
    </div>
  );
});