"use client";

import { useTranslations } from "next-intl";

import { useMemo, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { FlowModelPicker } from "@canvas/components/flow/FlowModelPicker";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { AspectRatioIcon } from "@canvas/components/ui/aspect-ratio-icon";
import {
  EXPAND_ASPECT_PRESETS,
  type ExpandAspectPreset,
} from "@canvas/lib/flow/composeExpandCanvas";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";

const RESOLUTIONS = ["1K", "2K", "4K"] as const;
const IMAGE_COUNTS = [1, 2, 3, 4] as const;

const emptySubscribe = () => () => {};
function useIsClient() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function formatAspectLabel(preset: ExpandAspectPreset, originalLabel: string): string {
  if (preset === "original") return originalLabel;
  return preset.replace(":", " : ");
}

interface ExpandToolbarProps {
  aspect: ExpandAspectPreset;
  resolution: "1K" | "2K" | "4K";
  imageCount: 1 | 2 | 3 | 4;
  providerId: string;
  onProviderChange: (value: string) => void;
  /** 仅表示任务提交中（按钮文案「生成中...」） */
  isSubmitting: boolean;
  /** 控件禁用（如原图尺寸未就绪）；默认跟随 isSubmitting */
  disabled?: boolean;
  onAspectChange: (v: ExpandAspectPreset) => void;
  onResolutionChange: (v: "1K" | "2K" | "4K") => void;
  onImageCountChange: (v: 1 | 2 | 3 | 4) => void;
  onGenerate: () => void | Promise<void>;
  onClose: () => void;
}

/**
 * 扩图工具栏：固定在画布视口底部居中（对齐竞品 TapNow）。
 * 比例 / 分辨率 / 张数使用与 NodeOperationPanel 相同的 DropdownMenu；
 * Generate 使用操作区同款发送药丸按钮。
 * 必须 portal 到 body，避免落在 React Flow 节点 transform 内。
 */
export function ExpandToolbar({
  aspect,
  resolution,
  imageCount,
  providerId,
  onProviderChange,
  isSubmitting,
  disabled,
  onAspectChange,
  onResolutionChange,
  onImageCountChange,
  onGenerate,
  onClose,
}: ExpandToolbarProps) {
  const t = useTranslations("flow");
  const controlsDisabled = disabled ?? isSubmitting;
  const isClient = useIsClient();
  const { providers, isLoading: providersLoading } =
    useProvidersByType("image");

  const selectedProvider = providers.find((item) => item.id === providerId);
  const resolutionOptions = useMemo(() => {
    const supported = selectedProvider?.supportedImageResolutions;
    if (!supported?.length) return [...RESOLUTIONS];
    const filtered = RESOLUTIONS.filter((item) => supported.includes(item));
    return filtered.length ? filtered : [...RESOLUTIONS];
  }, [selectedProvider]);

  const generateDisabled = controlsDisabled || providersLoading || !providerId;

  if (!isClient) return null;

  return createPortal(
    <div
      role="toolbar"
      aria-label={t("expand.toolbar")}
      className="pointer-events-auto fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border/60 bg-background/95 px-2 py-1.5 shadow-lg backdrop-blur-sm whitespace-nowrap"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={onClose}
        disabled={controlsDisabled}
        title={t("expand.close")}
        aria-label={t("expand.close")}
      >
        <X className="h-4 w-4" />
      </Button>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <FlowModelPicker
        value={providerId}
        options={providers}
        placeholder={t("expand.pickModel")}
        disabled={controlsDisabled}
        ariaLabel={t("expand.model")}
        onChange={onProviderChange}
      />

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 shrink-0 justify-between min-w-24 gap-1 px-2 text-xs"
            disabled={controlsDisabled}
          >
            <span className="flex items-center gap-1.5">
              {aspect !== "original" && <AspectRatioIcon value={aspect} />}
              <span className="whitespace-nowrap">{formatAspectLabel(aspect, t("expand.original"))}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-28">
          {EXPAND_ASPECT_PRESETS.map((preset) => (
            <DropdownMenuItem
              key={preset}
              onClick={() => onAspectChange(preset)}
              className={aspect === preset ? "bg-accent" : ""}
            >
              <span className="flex items-center gap-2">
                {preset !== "original" && <AspectRatioIcon value={preset} />}
                {formatAspectLabel(preset, t("expand.original"))}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="px-1 text-xs text-muted-foreground whitespace-nowrap">
        {t("expand.drag")}
      </span>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 shrink-0 justify-between min-w-16 gap-1 px-2 text-xs"
            disabled={controlsDisabled}
          >
            <span className="whitespace-nowrap">{resolution}</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-20">
          {resolutionOptions.map((item) => (
            <DropdownMenuItem
              key={item}
              onClick={() => onResolutionChange(item)}
              className={resolution === item ? "bg-accent" : ""}
            >
              {item}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-8 shrink-0 justify-between min-w-16 gap-1 px-2 text-xs"
            disabled={controlsDisabled}
          >
            <span className="whitespace-nowrap">{t("expand.count", { count: imageCount })}</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-20">
          {IMAGE_COUNTS.map((count) => (
            <DropdownMenuItem
              key={count}
              onClick={() => onImageCountChange(count)}
              className={imageCount === count ? "bg-accent" : ""}
            >
              {t("expand.count", { count })}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="mx-1 h-6 w-px shrink-0 bg-border" />

      <FlowSubmitPill
        loading={isSubmitting}
        disabled={generateDisabled}
        onSubmit={onGenerate}
        submitTitle={!providerId ? t("expand.pickModel") : "Generate"}
        ariaLabel={isSubmitting ? t("expand.generating") : "Generate"}
      />
    </div>,
    document.body,
  );
}
