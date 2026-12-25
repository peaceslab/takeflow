"use client";

import { Fragment, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Pencil,
  Download,
  Scissors,
  Eraser,
  WandSparkles,
  Gauge,
  Maximize2,
  Ungroup,
  ImageIcon,
  Grid2x2,
  Grid3x3,
  Clapperboard,
  Loader2,
  Play,
  Hd,
  Scaling,
  PackagePlus,
  ScanSearch,
  Cuboid,
  Library,
  RefreshCw,
  Circle,
  Camera,
  Upload,
  LayoutTemplate,
  AudioLines,
  Palette,
  SlidersHorizontal,
  Volume2,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import {
  FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_DIVIDER_CLASS,
  FLOW_NODE_TOOLBAR_HIDDEN_CLASS,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_ICON_CLASS,
  FLOW_NODE_TOOLBAR_POSITION_CLASS,
  FLOW_NODE_TOOLBAR_SHELL_CLASS,
  FLOW_NODE_TOOLBAR_TOOLTIP_CLASS,
  FLOW_NODE_TOOLBAR_TRANSITION_CLASS,
  FLOW_NODE_TOOLBAR_VISIBLE_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { NodeToolbarTagColors } from "@canvas/components/flow/NodeToolbarTagColors";
import { NodeToolbarOverflowMenu } from "@canvas/components/flow/NodeToolbarOverflowMenu";
import { cn } from "@canvas/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ComponentType, SVGProps } from "react";

/** 工具栏项类型：工具类 / 功能类。展示上都只保留图标，名称走 tooltip。 */
export type ToolbarItemCategory = "tool" | "function";

type ToolbarIconComponent =
  | LucideIcon
  | ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

// 工具栏图标配置 - 统一管理所有可用图标
const TOOLBAR_ICONS: Record<
  string,
  { icon: ToolbarIconComponent; labelKey: string; category: ToolbarItemCategory }
> = {
  pen: { icon: Pencil, labelKey: "toolbar.pen", category: "tool" },
  crop: { icon: Scissors, labelKey: "toolbar.crop", category: "tool" },
  multiAngle: { icon: Cuboid, labelKey: "toolbar.multiAngle", category: "tool" },
  gridCrop: { icon: Grid3x3, labelKey: "toolbar.gridCrop", category: "tool" },
  hd: { icon: Hd, labelKey: "upload.hd", category: "tool" },
  expand: { icon: Scaling, labelKey: "toolbar.expand", category: "tool" },
  reversePrompt: { icon: ScanSearch, labelKey: "toolbar.reversePrompt", category: "tool" },
  videoClip: { icon: Scissors, labelKey: "toolbar.clip", category: "tool" },
  subtitleErase: { icon: Eraser, labelKey: "toolbar.erase", category: "tool" },
  videoEnhance: { icon: WandSparkles, labelKey: "toolbar.enhance", category: "tool" },
  videoInterpolation: { icon: Gauge, labelKey: "toolbar.interp", category: "tool" },
  draftFinal: { icon: Clapperboard, labelKey: "toolbar.draftFinal", category: "tool" },
  avSeparate: { icon: AudioLines, labelKey: "toolbar.separate", category: "tool" },
  colorLut: { icon: Palette, labelKey: "toolbar.colorLut", category: "tool" },
  colorGradeEdit: { icon: SlidersHorizontal, labelKey: "toolbar.colorGradeEdit", category: "tool" },
  videoFrameCapture: { icon: Camera, labelKey: "toolbar.capture", category: "tool" },
  audioClip: { icon: Scissors, labelKey: "toolbar.audioClip", category: "tool" },
  audioAdjust: { icon: Volume2, labelKey: "toolbar.audioAdjust", category: "tool" },
  download: { icon: Download, labelKey: "toolbar.download", category: "function" },
  fullscreen: { icon: Maximize2, labelKey: "toolbar.fullscreen", category: "function" },
  setCover: { icon: ImageIcon, labelKey: "toolbar.cover", category: "function" },
  createAsset: {
    icon: PackagePlus,
    labelKey: "toolbar.asset",
    category: "function",
  },
  ungroup: {
    icon: Ungroup,
    labelKey: "toolbar.ungroup",
    category: "tool",
  },
  groupRun: {
    icon: Play,
    labelKey: "toolbar.submit",
    category: "tool",
  },
  groupBgColor: {
    icon: Circle,
    labelKey: "toolbar.bg",
    category: "tool",
  },
  groupLayout: {
    icon: LayoutTemplate,
    labelKey: "toolbar.layout",
    category: "tool",
  },
  workflowCreate: {
    icon: Library,
    labelKey: "toolbar.createFlow",
    category: "tool",
  },
  workflowUpdate: {
    icon: RefreshCw,
    labelKey: "toolbar.updateFlow",
    category: "tool",
  },
  screenshot: {
    icon: Camera,
    labelKey: "toolbar.shotNode",
    category: "function",
  },
  upload: {
    icon: Upload,
    labelKey: "toolbar.uploadImage",
    category: "function",
  },
  fourFaces: {
    icon: Grid2x2,
    labelKey: "toolbar.faces",
    category: "function",
  },
};

// 工具栏功能ID类型
export type ToolbarItemId = keyof typeof TOOLBAR_ICONS;

interface NodeToolbarProps {
  selected: boolean;
  items: ToolbarItemId[]; // 要显示的功能ID数组
  overflowItems?: ToolbarItemId[]; // 收进更多菜单的功能
  onItemClick: (id: ToolbarItemId) => void; // 统一回调函数
  loadingItems?: ToolbarItemId[]; // 处于 loading 的功能（显示转圈并禁用）
  disabledItems?: ToolbarItemId[]; // 禁用的功能
  activeItems?: ToolbarItemId[]; // 处于激活态的功能
  labelOverrides?: Partial<Record<ToolbarItemId, string>>;
  /** 禁用等原因的说明；有 hint 时 tooltip 会带上 */
  itemHints?: Partial<Record<ToolbarItemId, string>>;
  /** 覆盖某个工具项的渲染（如分组背景色 Popover）；返回 undefined 则走默认按钮 */
  renderToolItem?: (id: ToolbarItemId) => ReactNode | undefined;
}

export function resolveToolbarMediaKind(
  node: { type?: string; data?: Record<string, unknown> } | undefined,
): "image" | "video" | "audio" | undefined {
  if (!node) return undefined;
  const uploaded = node.data?.uploadedFileType;
  if (uploaded === "image" || uploaded === "video" || uploaded === "audio") {
    return uploaded;
  }
  if (node.type === "videoNode" || node.type === "processedVideoNode") return "video";
  if (node.type === "audioNode" || node.type === "processedAudioNode") return "audio";
  if (
    node.type === "imageNode" ||
    node.type === "processedImageNode" ||
    node.type === "uploadNode"
  ) {
    return "image";
  }
  return undefined;
}

function renderButtonContent(
  id: ToolbarItemId,
  config: (typeof TOOLBAR_ICONS)[ToolbarItemId],
  loadingItems: ToolbarItemId[],
) {
  const { icon: Icon } = config;
  const isLoading = loadingItems.includes(id);
  return isLoading ? (
    <Loader2 className={`${FLOW_NODE_TOOLBAR_ICON_CLASS} animate-spin`} />
  ) : (
    <Icon className={FLOW_NODE_TOOLBAR_ICON_CLASS} strokeWidth={1.75} />
  );
}

function toolbarLabel(
  id: ToolbarItemId,
  fallback: string,
  groupRunTitle: string,
  labelOverrides?: Partial<Record<ToolbarItemId, string>>,
): string {
  const override = labelOverrides?.[id];
  if (override != null) return override;
  if (id === "groupRun") return groupRunTitle;
  return fallback;
}

function ToolbarIconButton({
  label,
  hint,
  disabled,
  loading,
  active,
  onClick,
  children,
}: {
  label: string;
  hint?: string;
  disabled: boolean;
  loading: boolean;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const button = (
    <button
      type="button"
      className={cn(
        FLOW_NODE_TOOLBAR_BUTTON_BASE,
        FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
        active && FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
      )}
      onClick={onClick}
      disabled={disabled}
      aria-busy={loading}
      aria-pressed={active}
      aria-label={hint ? `${label}，${hint}` : label}
    >
      {children}
    </button>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabled ? <span className="inline-flex">{button}</span> : button}
      </TooltipTrigger>
      <TooltipContent side="top" className={FLOW_NODE_TOOLBAR_TOOLTIP_CLASS}>
        <p>{hint ? `${label} · ${hint}` : label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export function NodeToolbar({
  selected,
  items,
  overflowItems = [],
  onItemClick,
  loadingItems = [],
  disabledItems = [],
  activeItems = [],
  labelOverrides,
  itemHints,
  renderToolItem,
}: NodeToolbarProps) {
  const followStyle = useCanvasNodeFollowStyle("bottom");
  const t = useTranslations("flow");
  const tGroupRun = useTranslations("groupRun");
  const groupRunTitle = tGroupRun("title");
  const displayItems = items.filter((id) => id in TOOLBAR_ICONS) as ToolbarItemId[];
  const hiddenItems = overflowItems.filter((id) => id in TOOLBAR_ICONS) as ToolbarItemId[];

  const toolItems = displayItems.filter(
    (id) => TOOLBAR_ICONS[id]?.category === "tool",
  ) as ToolbarItemId[];
  const functionItems = displayItems.filter(
    (id) => TOOLBAR_ICONS[id]?.category === "function",
  ) as ToolbarItemId[];

  const renderItem = (id: ToolbarItemId) => {
    const config = TOOLBAR_ICONS[id];
    if (!config) return null;
    const overridden = renderToolItem?.(id);
    if (overridden !== undefined) {
      return <Fragment key={id}>{overridden}</Fragment>;
    }
    const label = toolbarLabel(id, t(config.labelKey), groupRunTitle, labelOverrides);
    const loading = loadingItems.includes(id);
    const disabled = loading || disabledItems.includes(id);
    return (
      <ToolbarIconButton
        key={id}
        label={label}
        hint={itemHints?.[id]}
        disabled={disabled}
        loading={loading}
        active={activeItems.includes(id)}
        onClick={() => onItemClick(id)}
      >
        {renderButtonContent(id, config, loadingItems)}
      </ToolbarIconButton>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className={cn(FLOW_NODE_TOOLBAR_POSITION_CLASS, !selected && "pointer-events-none")}
        style={followStyle}
      >
        <div
          className={cn(
            "flex flex-col items-center gap-1.5",
            FLOW_NODE_TOOLBAR_TRANSITION_CLASS,
            selected ? FLOW_NODE_TOOLBAR_VISIBLE_CLASS : FLOW_NODE_TOOLBAR_HIDDEN_CLASS,
          )}
        >
          <div className={FLOW_NODE_TOOLBAR_SHELL_CLASS}>
            {selected ? <NodeToolbarTagColors /> : null}
            {toolItems.length > 0 ? (
              <div className="flex items-center gap-1">{toolItems.map(renderItem)}</div>
            ) : null}

            {hiddenItems.length > 0 ? (
              <NodeToolbarOverflowMenu
                items={hiddenItems}
                getItem={(id) => {
                  const config = TOOLBAR_ICONS[id];
                  if (!config) return null;
                  return {
                    icon: config.icon,
                    label: toolbarLabel(id, t(config.labelKey), groupRunTitle, labelOverrides),
                  };
                }}
                loadingItems={loadingItems}
                disabledItems={disabledItems}
                itemHints={itemHints}
                labelOverrides={labelOverrides}
                onItemClick={onItemClick}
              />
            ) : null}

            {(toolItems.length > 0 || hiddenItems.length > 0) && functionItems.length > 0 ? (
              <div className="flex shrink-0 items-center px-0.5" aria-hidden>
                <div className={FLOW_NODE_TOOLBAR_DIVIDER_CLASS} />
              </div>
            ) : null}

            {functionItems.length > 0 ? (
              <div className="flex items-center gap-1">{functionItems.map(renderItem)}</div>
            ) : null}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
