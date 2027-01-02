"use client";
import { useLocale, useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import { estimateVideoCost } from "@takeflow/models";
import { billingLabels } from "@/lib/video-models";
import { toast } from "sonner";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";
import {
  useMemo,
  useEffect,
  useState,
  useRef,
  useCallback,
  useDeferredValue,
} from "react";
import { useNodeId, useReactFlow, useStore } from "@xyflow/react";
import { createPortal } from "react-dom";
import {
  PromptEditor,
  type PromptEditorHandle,
  type AtMentionSource,
} from "@canvas/components/flow/PromptEditor";
import {
  AudioWaveformThumb,
  atMentionSerialLabel,
} from "@canvas/components/flow/MentionChip";
import Image from "next/image";
import { DndContext, pointerWithin } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { isPaymentUnlockGatedProviderBlocked } from "@canvas/lib/flow/paymentUnlockGate";
import {
  getNodeTypeDefaultName,
  untitledNodeName,
  NODE_TYPES,
  type NodeType,
} from "@canvas/lib/flow/constants";
import { getProviderDiscountBadge } from "@canvas/lib/flow/providerDiscountBadges";
import { ProviderDiscountBadge } from "@canvas/components/flow/ProviderDiscountBadge";
import { useAccountSettingsStore } from "@canvas/stores/accountSettingsStore";
import { useReferencePickStore } from "@canvas/stores/referencePickStore";
import type { PredecessorNodeData } from "@canvas/lib/flow/predecessor";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import { Card } from "@canvas/components/ui/card";
import { PromptLibraryDialog } from "@canvas/components/flow/prompt-library/PromptLibraryDialog";
import {
  PromptLibrarySlashMenu,
  type PromptLibrarySlashMenuHandle,
} from "@canvas/components/flow/prompt-library/PromptLibrarySlashMenu";
import type { PromptItem } from "@canvas/lib/prompt-library/prompt-library";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import {
  ChevronDown,
  X,
  Settings2,
  FileText,
  ImageIcon,
  Video,
  Music2,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Wand2,
  BookOpen,
  Loader2,
  ArrowLeft,
} from "lucide-react";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import { NodeFailureNoticeBanner } from "@canvas/components/flow/NodeFailureNotice";
import { Badge } from "@canvas/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@canvas/components/ui/dialog";
import type { ApiProviderInfo } from "@canvas/types/api";
import {
  HorizontalChipScroller,
  horizontalChipClassName,
} from "@canvas/components/flow/HorizontalChipScroller";
import { ResizeHandleIcon, VideoSoundIcon } from "@canvas/components/icons";
import { AspectRatioIcon } from "@canvas/components/ui/aspect-ratio-icon";
import { usePaymentUnlock } from "@canvas/hooks/api/useCredits";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import {
  isVideoModeCompatible,
  shouldShowVideoAspectRatioIcon,
} from "@canvas/lib/videoModeBehavior";
import { resolveImageGenerationSelection } from "@canvas/lib/generation/imageConstraints";
import {
  resolutionFromYouchuanNative2k,
  supportsYouchuanNative2kToggle,
  youchuanNative2kEnabledFromResolution,
} from "@canvas/lib/generation/youchuanNative2k";
import { INDEXTTS24_MAX_PROMPT_CHARS } from "@canvas/constants/generation.constants";
import { cn, countRealChars } from "@canvas/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@canvas/components/ui/tabs";
import { Slider } from "@canvas/components/ui/slider";
import { Switch } from "@canvas/components/ui/switch";
import {
  SEEDANCE_DRAFT_RESOLUTION,
  isDraftModeAvailable,
} from "@canvas/lib/flow/seedanceDraft";
import type { LipVoiceEmotionExt } from "@canvas/lib/lipVoiceEmotion";
import { LIP_VOICE_EMOTION_SLIDERS } from "@canvas/lib/lipVoiceEmotion";
import { resolveSlashImagePresetIdFromLabel } from "@canvas/lib/flow/slash-image-presets";
import { pickSlashCopy } from "@canvas/lib/flow/slashCommandCatalog";
import { useSlashCommands } from "@canvas/hooks/api/useSlashCommands";
import { resolveDefaultVideoOutputFormat } from "@canvas/lib/flow/nodeConfigDefaults";
import {
  isWan30OutputDurationDisabled,
  isWan30VideoProvider,
} from "@canvas/lib/flow/wan30VideoLimits";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { SortableMediaItem } from "./SortableMediaItem";
import { usePredecessorOrder } from "./usePredecessorOrder";
import {
  usePromptDialogSize,
  DIALOG_MAX_H_VH_RATIO,
  getDialogDefaultHeightPx,
} from "./usePromptDialogSize";
import { usePanelModelSettings } from "./usePanelModelSettings";

/** 提示词区高度：绝对下限、上限与默认高度（px） */
const PROMPT_RESIZE_MIN_ABS_PX = 72;
const PROMPT_RESIZE_MAX_PX = 480;
const PROMPT_RESIZE_DEFAULT_PX = 96;

function parseCssPxLength(value: string | undefined, fallback: number): number {
  if (!value || typeof value !== "string") return fallback;
  const m = value.trim().match(/^(\d+(?:\.\d+)?)px$/i);
  if (!m) return fallback;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

/**
 * 配置变更来源：
 * - "user"：用户在底部设置里主动点击/选择（应记忆为长期偏好）
 * - "auto"：NodeOperationPanel 因 provider/前置不兼容自动修正（不应写入缓存）
 * 不传时按 "user" 处理，保持向后兼容。
 */
export type NodeConfigChangeMeta = { source?: "user" | "auto" };

export interface NodeOperationGenerateParams {
  /** 处理后的提示词（包含 slash 标签等），留空时由节点自行使用本地 prompt */
  effectivePrompt?: string;
  /** 画布「/」图片指令 stable id；与 effectivePrompt 二选一语义由节点处理 */
  slashPresetId?: string;
  /**
   * 发送瞬间从 Tiptap 读取的纯文本（含 @图1），优先于 React state 的 prompt，
   * 避免受控更新滞后或 getText 漏字导致提交/落库与界面不一致。
   */
  userPromptLine?: string;
  /** 前置图片 URL 顺序（通常是用户拖拽后的顺序） */
  predecessorImages?: string[];
  /** 前置视频 URL 顺序（预留） */
  predecessorVideos?: string[];
  /** 前置音频 URL 顺序（预留） */
  predecessorAudios?: string[];
  /** 与 predecessorImages 对应的前置节点 ID */
  predecessorImageNodeIds?: string[];
  /** 与 predecessorVideos 对应的前置节点 ID */
  predecessorVideoNodeIds?: string[];
  /** 前置音频对应的节点 ID */
  predecessorAudioNodeIds?: string[];
}

export interface NodeOperationPanelProps {
  selected: boolean;
  prompt: string;
  onPromptChange: (value: string) => void;
  provider: string;
  onProviderChange: (value: string, meta?: NodeConfigChangeMeta) => void;
  providers: ApiProviderInfo[];
  loading: boolean;
  error: string | null;
  /** 节点状态：仅 failed 时显示错误提示 */
  status?: string;
  /**
   * 点击发送按钮时调用（Enter 仅换行，不触发发送）
   * - effectivePrompt：若有 slash 标签则仅为用户补充行，模板由服务端拼接；否则由节点自行决定
   * - predecessorImages / predecessorVideos：当前展示顺序下的前置媒体 URL
   */
  onGenerate: (params?: NodeOperationGenerateParams) => void | Promise<void>;
  placeholder?: string;
  textareaMinHeight?: string;
  // 前置节点状态
  predecessorInfo?: {
    inputs: PredecessorNodeData[];
    hasUnfinished: boolean;
  };
  // 🎯 是否可以生成（基于模式和必需字段）
  canGenerate?: boolean;
  /** 整组执行占用该节点时禁用提交，仍可编辑提示词 */
  generateDisabled?: boolean;
  // 🖼️ 前置节点的媒体数据（图片/视频/音频）
  predecessorMedia?: {
    images: string[]; // 图片 URL 数组
    videos: string[]; // 视频 URL 数组
    audios?: string[]; // 音频 URL 数组
    imageNodeIds?: string[];
    videoNodeIds?: string[];
    audioNodeIds?: string[];
    /** 视频 URL → 时长（秒）映射，由生成时写入 result 并经 predecessor.utils 提取 */
    videoDurations?: Record<string, number>;
    /** 音频 URL → 时长（秒）映射 */
    audioDurations?: Record<string, number>;
  };
  /** 当前模式是否支持视频前置节点输入（控制面板是否展示视频区域） */
  showVideoPredecessors?: boolean;
  /** 当前模式是否支持音频前置节点输入（控制面板是否展示音频区域） */
  showAudioPredecessors?: boolean;
  /** 前置媒体拖拽顺序变化时回调（用于持久化） */
  onPredecessorMediaOrderChange?: (mediaOrder: {
    images: string[];
    videos: string[];
    audios: string[];
    imageNodeIds: string[];
    videoNodeIds: string[];
    audioNodeIds: string[];
  }) => void;
  /** 点击前置媒体项右上角的删除按钮时回调，参数为该媒体的 URL */
  onDeletePredecessorUrl?: (url: string) => void;
  // 图片生成相关属性
  aspectRatio?: string;
  onAspectRatioChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  resolution?: string;
  onResolutionChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  imageCount?: number;
  onImageCountChange?: (value: number, meta?: NodeConfigChangeMeta) => void;
  /** 图片画质档位，仅声明 supportedImageQualities 的 provider 生效 */
  quality?: string;
  onQualityChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  /** 图片背景，仅声明 supportedImageBackgrounds 的 provider 生效 */
  background?: string;
  onBackgroundChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  // 视频生成相关属性
  videoAspectRatio?: string;
  onVideoAspectRatioChange?: (
    value: string,
    meta?: NodeConfigChangeMeta,
  ) => void;
  videoDuration?: number;
  onVideoDurationChange?: (value: number, meta?: NodeConfigChangeMeta) => void;
  videoResolution?: string;
  onVideoResolutionChange?: (
    value: string,
    meta?: NodeConfigChangeMeta,
  ) => void;
  videoMode?: string;
  onVideoModeChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  videoHasSound?: boolean;
  onVideoHasSoundChange?: (value: boolean, meta?: NodeConfigChangeMeta) => void;
  videoOutputFormat?: string;
  onVideoOutputFormatChange?: (
    value: string,
    meta?: NodeConfigChangeMeta,
  ) => void;
  /** Seedance 2.5 样片模式；仅 isDraftModeAvailable 为真时显示开关 */
  videoDraftMode?: boolean;
  onVideoDraftModeChange?: (
    value: boolean,
    meta?: NodeConfigChangeMeta,
  ) => void;
  videoConnectedImageCount?: number;
  videoConnectedVideoCount?: number;
  videoConnectedAudioCount?: number;
  // 音频生成相关属性
  audioMode?: string;
  onAudioModeChange?: (value: string) => void;
  voice?: string;
  onVoiceChange?: (value: string) => void;
  audioGenre?: string;
  onAudioGenreChange?: (value: string, meta?: NodeConfigChangeMeta) => void;
  /** LipVoice 语气参考（genre=1）时的 8 维情绪，与请求体 ext 一致 */
  audioEmotionExt?: LipVoiceEmotionExt;
  onAudioEmotionExtChange?: (ext: LipVoiceEmotionExt) => void;
  audioPredecessorInfo?: {
    hasTextPredecessor: boolean;
    hasAudioUploadPredecessor: boolean;
    hasAnyPredecessor: boolean;
  };
  /**
   * 前置文本节点合并后的真实字符数（按 Unicode 码点）。
   * 用于按字数计费的音频提供商（如 TTS）：实际提交文本 = 前置文本 + 本地输入，
   * 用于校验合并后文本是否超过字数上限。
   */
  audioPromptPrefixChars?: number;
  /**
   * 文本节点计费字数：须与提交的 formatPromptForAI(前置文本+本地输入) 的 .length 一致。
   * 未传时回退为 formatPromptForAI(prompt).length。
   */
  textBillingCharCount?: number;
  /** 图片、全景、视频节点为 true：显示按 "/" 呼出的指令菜单及上方标签 */
  enableSlashMenu?: boolean;
  /** 菜单请求的场景。图片和全景用 image，视频用 video */
  slashScene?: "image" | "text" | "video";
  /** 为 true 时启用 @ 提及功能，在输入框插入前置节点 chip */
  enableAtMenu?: boolean;
  /** 已保存的指令标签（用于恢复），与 enableSlashMenu 搭配使用 */
  slashTagLabel?: string | null;
  /** 与 slashTagLabel 对应的 stable id，用于请求主后端 */
  slashPresetId?: string | null;
  /** 指令标签变更时回调，用于持久化到节点 data（仅保存标签，不保存提示词） */
  onSlashTagLabelChange?: (
    label: string | null,
    options?: { skipHistory?: boolean },
  ) => void;
  /** slash preset id 变更时持久化到节点 data */
  onSlashPresetIdChange?: (presetId: string | null) => void;
  /** 输入框失焦时回调，用于持久化当前提示词到节点 */
  onPromptBlur?: (prompt: string) => void;
  /** 为 true 时不渲染提供商下拉（由调用方固定 provider，如全景节点） */
  hideProviderSelect?: boolean;
  /**
   * 与提供商、设置等同一行、同一左侧 flex 容器内展示；通常紧贴发送区左侧，文案左对齐。
   */
  toolbarCaption?: string;
  /**
   * Seedance 2.5 提示词优化：显示在操作区右上角放大按钮左侧。
   */
  promptOptimize?: {
    visible: boolean;
    loading: boolean;
    onOptimize: (prompt: string) => void;
  };
  /** 外部回写提示词（优化结果）时递增，驱动 PromptEditor 同步 */
  promptSyncToken?: string | number;
  /**
   * Seedance 正片节点：提示词只读，只保留输出格式（MP4 / MOV）与发送。
   */
  draftFinal?: {
    onBackToDraft: () => void;
  };
}

const DRAFT_FINAL_OUTPUT_FORMATS = ["mp4", "mov"] as const;

const AT_MENTION_MENU_WIDTH = 360;

function connectedNodeDisplayName(
  node:
    | {
        type?: string | null;
        data?: { name?: unknown };
      }
    | undefined,
): string {
  const raw = typeof node?.data?.name === "string" ? node.data.name.trim() : "";
  if (raw) return raw;
  const type = node?.type ?? "";
  if (type in NODE_TYPES) {
    return getNodeTypeDefaultName(type as NodeType);
  }
  return untitledNodeName();
}

export function NodeOperationPanel(props: NodeOperationPanelProps) {
  const {
    selected,
    prompt,
    onPromptChange,
    provider,
    onProviderChange,
    providers,
    loading,
    error,
    status,
    onGenerate,
    placeholder,
    textareaMinHeight = "90px",
    predecessorInfo,
    canGenerate,
    generateDisabled = false,
    predecessorMedia,
    onPredecessorMediaOrderChange,
    onDeletePredecessorUrl,
    // 图片属性
    aspectRatio,
    onAspectRatioChange,
    resolution,
    onResolutionChange,
    imageCount,
    onImageCountChange,
    quality,
    onQualityChange,
    background,
    onBackgroundChange,
    // 视频属性
    videoAspectRatio,
    onVideoAspectRatioChange,
    videoDuration,
    onVideoDurationChange,
    videoResolution,
    onVideoResolutionChange,
    videoMode,
    onVideoModeChange,
    videoHasSound,
    onVideoHasSoundChange,
    videoOutputFormat,
    onVideoOutputFormatChange,
    videoDraftMode = false,
    onVideoDraftModeChange,
    videoConnectedImageCount,
    videoConnectedVideoCount,
    videoConnectedAudioCount,
    // 音频属性
    audioMode,
    // 保留以保持接口兼容性，但不再使用（使用自动判断）
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    onAudioModeChange,
    voice,
    onVoiceChange,
    audioGenre,
    onAudioGenreChange,
    audioEmotionExt,
    onAudioEmotionExtChange,
    // 保留以保持接口兼容性，但不再使用（使用自动判断）
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    audioPredecessorInfo,
    audioPromptPrefixChars = 0,
    enableSlashMenu = false,
    slashScene = "image",
    enableAtMenu = false,
    slashTagLabel,
    slashPresetId,
    onSlashTagLabelChange,
    onSlashPresetIdChange,
    onPromptBlur,
    hideProviderSelect = false,
    toolbarCaption,
    showVideoPredecessors = true,
    showAudioPredecessors = false,
    promptOptimize,
    promptSyncToken,
    draftFinal,
  } = props;
  const locale = useLocale();
  const slashCommandsQuery = useSlashCommands(enableSlashMenu, slashScene);
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(
    () => bindCanvasTools(canvasMessages),
    [canvasMessages],
  );
  const resolvedPlaceholder = placeholder ?? t("ops.promptPlaceholder");
  const { isReadOnly } = useFlowContext();
  const isDraftFinal = draftFinal != null;
  const promptLocked = isReadOnly || isDraftFinal;
  const [isPromptLibraryOpen, setPromptLibraryOpen] = useState(false);
  const [librarySyncToken, setLibrarySyncToken] = useState<number>();
  const nodeId = useNodeId();
  const referencePicking =
    useReferencePickStore((state) => state.anchorNodeId) === nodeId;
  const toggleReferencePick = useReferencePickStore((state) => state.toggle);
  const {
    localMedia,
    sensors,
    handleMediaDragEnd,
    imageIds,
    videoIds,
    audioIds,
  } = usePredecessorOrder({
    predecessorMedia,
    onPredecessorMediaOrderChange,
    isReadOnly,
  });
  const connectedVideoInputCounts = useMemo(
    () => ({
      imageCount: videoConnectedImageCount ?? 0,
      videoCount: videoConnectedVideoCount ?? 0,
      audioCount: videoConnectedAudioCount ?? 0,
    }),
    [
      videoConnectedAudioCount,
      videoConnectedImageCount,
      videoConnectedVideoCount,
    ],
  );

  const promptResizeMinPx = useMemo(
    () =>
      Math.max(
        PROMPT_RESIZE_MIN_ABS_PX,
        parseCssPxLength(textareaMinHeight, 90),
      ),
    [textareaMinHeight],
  );

  // 提示词编辑器固定高度（已移除用户拖拽调高能力，保持默认高度）。
  const promptEditorHeightPx = useMemo(
    () =>
      Math.min(
        PROMPT_RESIZE_MAX_PX,
        Math.max(PROMPT_RESIZE_DEFAULT_PX, promptResizeMinPx),
      ),
    [promptResizeMinPx],
  );

  // 管理所有下拉菜单的开关状态，确保同时只有一个打开
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  /** 图片/视频生成参数 Popover，与提供商等下拉互斥 */
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false);

  // 输入 "/" 呼出的提示词库浮层
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const slashMenuRef = useRef<PromptLibrarySlashMenuHandle>(null);

  const promptEditorRef = useRef<PromptEditorHandle>(null);
  // 保存 Suggestion 扩展传来的替换函数：不传参只删 /关键词，传文本则原位插入
  const removeTriggerRef = useRef<((text?: string) => void) | null>(null);

  // 放大/还原：非持久化状态，仅当前会话。inline Card 与模态 Dialog 互斥渲染。
  const [expanded, setExpanded] = useState(false);
  // 放大按钮引用，用于 Dialog 关闭后恢复焦点
  const expandBtnRef = useRef<HTMLButtonElement | null>(null);
  // 记录上一次 expanded，用于还原时把焦点恢复到放大按钮
  const prevExpandedRef = useRef(false);

  const {
    dialogSize,
    resetDialog,
    dialogMinW,
    dialogDefaultH,
    dialogDefaultHReady,
    toolbarRef,
    dialogContentRef,
    handleDialogResizePointerMove,
    handleDialogResizePointerUp,
    handleDialogResizePointerDown,
    handleDialogResizeKeyDown,
  } = usePromptDialogSize(expanded);

  // @ 提及菜单
  const [atMenuOpen, setAtMenuOpen] = useState(false);
  const [atSelectedIndex, setAtSelectedIndex] = useState(0);
  const [atMenuRect, setAtMenuRect] = useState<DOMRect | null>(null);
  const [atQuery, setAtQuery] = useState("");
  const atClientRectGetterRef = useRef<(() => DOMRect | null) | null>(null);
  const atRemoveTriggerRef = useRef<
    ((source?: AtMentionSource) => void) | null
  >(null);

  // 选择 slash 项只在上方显示标签，不写入输入框；删除即移除标签；支持从 slashTagLabel 恢复
  const [localTags, setLocalTags] = useState<string[]>([]);

  useEffect(() => {
    if (!enableSlashMenu) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setLocalTags(
        slashTagLabel != null && slashTagLabel !== "" ? [slashTagLabel] : [],
      );
    });
    return () => {
      cancelled = true;
    };
  }, [enableSlashMenu, slashTagLabel]);

  useEffect(() => {
    if (!enableSlashMenu) return;
    const presetId = slashPresetId?.trim();
    const commands = slashCommandsQuery.data?.commands;
    if (!presetId || !commands) return;
    const command = commands.find((item) => item.presetKey === presetId);
    if (!command) return;
    const label = pickSlashCopy(command, locale).label;
    if (label === slashTagLabel) return;
    onSlashTagLabelChange?.(label, { skipHistory: true });
  }, [
    enableSlashMenu,
    locale,
    onSlashTagLabelChange,
    slashCommandsQuery.data,
    slashPresetId,
    slashTagLabel,
  ]);

  // 有选中指令时用当前语言的 placeholder；已停用则回到节点默认提示
  const effectivePlaceholder = useMemo(() => {
    if (!(enableSlashMenu && localTags.length > 0)) return resolvedPlaceholder;
    const commands = slashCommandsQuery.data?.commands ?? [];
    const presetId = slashPresetId?.trim();
    const byId = presetId
      ? commands.find((command) => command.presetKey === presetId)
      : undefined;
    const label = localTags[0];
    const command =
      byId ??
      commands.find((item) => item.name === label || item.nameEn === label);
    if (!command) return resolvedPlaceholder;
    return pickSlashCopy(command, locale).placeholder;
  }, [
    enableSlashMenu,
    localTags,
    locale,
    resolvedPlaceholder,
    slashCommandsQuery.data,
    slashPresetId,
  ]);

  // @ 提及菜单：全量数据源（由 predecessorMedia 派生）
  // label 仍是提交用的「图1 / 视频2 / 音频1」；displayLabel 只用于弹窗和芯片展示节点名
  const predecessorNameKey = useStore((state) => {
    if (!enableAtMenu) return "";
    const ids = [
      ...(localMedia?.imageNodeIds ?? []),
      ...(localMedia?.videoNodeIds ?? []),
      ...(showAudioPredecessors ? (localMedia?.audioNodeIds ?? []) : []),
    ];
    const lookup = state.nodeLookup as Map<
      string,
      { type?: string | null; data?: { name?: unknown } }
    >;
    const seen = new Set<string>();
    const entries: Array<{ id: string; type: string; name: string }> = [];
    for (const id of ids) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const node = lookup?.get(id);
      const raw =
        typeof node?.data?.name === "string" ? node.data.name.trim() : "";
      entries.push({ id, type: node?.type ?? "", name: raw });
    }
    return JSON.stringify(entries);
  });

  const predecessorNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (!predecessorNameKey) return map;
    const entries = JSON.parse(predecessorNameKey) as Array<{
      id: string;
      type: string;
      name: string;
    }>;
    for (const entry of entries) {
      if (!entry.id) continue;
      map.set(
        entry.id,
        connectedNodeDisplayName({
          type: entry.type,
          data: { name: entry.name },
        }),
      );
    }
    return map;
  }, [predecessorNameKey]);

  const atMenuSources = useMemo((): AtMentionSource[] => {
    if (!enableAtMenu) return [];
    const sources: AtMentionSource[] = [];
    const pushSource = (
      type: AtMentionSource["type"],
      url: string,
      index: number,
      nodeId: string | undefined,
      labelPrefix: string,
    ) => {
      sources.push({
        type,
        url,
        label: `${labelPrefix}${index + 1}`,
        displayLabel: nodeId ? predecessorNameById.get(nodeId) : undefined,
        nodeId,
      });
    };
    (localMedia?.images ?? []).forEach((url, i) => {
      pushSource("image", url, i, localMedia?.imageNodeIds?.[i], "\u56fe");
    });
    if (showVideoPredecessors) {
      (localMedia?.videos ?? []).forEach((url, i) => {
        pushSource(
          "video",
          url,
          i,
          localMedia?.videoNodeIds?.[i],
          "\u89c6\u9891",
        );
      });
    }
    if (showAudioPredecessors) {
      (localMedia?.audios ?? []).forEach((url, i) => {
        pushSource(
          "audio",
          url,
          i,
          localMedia?.audioNodeIds?.[i],
          "\u97f3\u9891",
        );
      });
    }
    return sources;
  }, [
    enableAtMenu,
    localMedia?.images,
    localMedia?.videos,
    localMedia?.audios,
    showVideoPredecessors,
    localMedia?.imageNodeIds,
    localMedia?.videoNodeIds,
    localMedia?.audioNodeIds,
    showAudioPredecessors,
    predecessorNameById,
  ]);

  // 把 mentionSources 标记为低优先级更新，避免拖拽松手时 PromptEditor（Tiptap）同步重渲染
  // 拖拽松手那帧先完成动画（高优先级），Tiptap DOM 同步推迟到空闲帧（低优先级）
  const deferredMentionSources = useDeferredValue(atMenuSources);

  const refreshAtMenuRect = useCallback(() => {
    const nextRect = atClientRectGetterRef.current?.() ?? null;
    // 允许写入 null：当 caret 无法计算时清空定位，避免沿用旧坐标导致漂移
    setAtMenuRect(nextRect);
  }, []);

  // @ 菜单：根据用户输入的 query 过滤（忽略大小写、支持中文标签匹配）
  const filteredAtMenuSources = useMemo(() => {
    if (!atQuery) return atMenuSources;
    const q = atQuery.toLowerCase();
    return atMenuSources.filter((s) => {
      const display = (s.displayLabel || s.label).toLowerCase();
      return display.includes(q) || s.label.toLowerCase().includes(q);
    });
  }, [atMenuSources, atQuery]);

  const predecessorVideoDurations = useMemo(() => {
    const videos = localMedia?.videos ?? [];
    const durMap = predecessorMedia?.videoDurations ?? {};
    return videos
      .map((url) => durMap[url])
      .filter(
        (duration): duration is number =>
          typeof duration === "number" && Number.isFinite(duration),
      );
  }, [localMedia?.videos, predecessorMedia?.videoDurations]);

  // 视频输入模式下前置视频的总时长（秒），与请求提交使用相同的视频顺序
  const predecessorVideosDuration = useMemo(() => {
    return predecessorVideoDurations.reduce(
      (sum, duration) => sum + duration,
      0,
    );
  }, [predecessorVideoDurations]);

  const isAudioPanel = onVoiceChange !== undefined || audioMode !== undefined;
  // 按字数阶梯计费的音频提供商（TTS）
  const isCharTierAudio = provider === "indextts2.4" && isAudioPanel;
  const promptMaxLength = isCharTierAudio
    ? INDEXTTS24_MAX_PROMPT_CHARS
    : undefined;
  // 本地输入框真实字符数
  const localPromptChars = useMemo(() => countRealChars(prompt), [prompt]);
  // 实际提交文本 = 前置文本节点合并 + 本地输入（join("\n") 之间含一个换行分隔符）
  const combinedAudioChars = isCharTierAudio
    ? audioPromptPrefixChars +
      localPromptChars +
      (audioPromptPrefixChars > 0 && localPromptChars > 0 ? 1 : 0)
    : 0;

  const draftModeAvailable = useMemo(
    () =>
      onVideoDraftModeChange !== undefined &&
      isDraftModeAvailable(
        providers.find((p) => p.id === provider),
        videoMode ?? "",
      ),
    [onVideoDraftModeChange, provider, providers, videoMode],
  );
  const draftModeOn = videoDraftMode && draftModeAvailable;

  // Popover 挂载到 Card 内并用 absolute 定位
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const cardContainerRef = useCallback((el: HTMLDivElement | null) => {
    setPortalContainer(el);
  }, []);

  /** 输入框当前正文：优先读编辑器实例，避免 state 未提交 */
  const readUserPromptLine = useCallback((): string => {
    return (promptEditorRef.current?.getPlainText?.() ?? prompt).trim();
  }, [prompt]);

  // ── 放大/还原：统一切换协议 ───────────────────────────────────────────
  // 放大、还原、遮罩关闭、ESC 关闭都必须走此方法。
  // 切换前：读取编辑器最新正文回写父级（降低 IME 边界丢字风险）→ 关闭所有活动浮层 → 切换 expanded。
  const switchPresentationMode = useCallback(
    (nextExpanded: boolean) => {
      // 1-3. 刷新正文：非只读时把编辑器最新纯文本回写父级，避免最后输入丢失。
      if (!isReadOnly && onPromptChange) {
        const latest = promptEditorRef.current?.getPlainText?.() ?? null;
        if (latest != null && latest !== prompt) {
          onPromptChange(latest);
        }
      }
      // 4-8. 关闭所有活动浮层，避免把 inline 模式的浮层/Suggestion 带进 Dialog。
      setOpenMenu(null);
      setSettingsPopoverOpen(false);
      setSlashMenuOpen(false);
      setAtMenuOpen(false);
      setAtSelectedIndex(0);
      setAtQuery("");
      setAtMenuRect(null);
      removeTriggerRef.current = null;
      atRemoveTriggerRef.current = null;
      atClientRectGetterRef.current = null;
      // 9. 最后切换
      setExpanded(nextExpanded);
      resetDialog(nextExpanded);
    },
    [isReadOnly, onPromptChange, prompt, resetDialog],
  );

  // 放大后聚焦 PromptEditor 文末（重挂完成后）；还原时焦点恢复到放大按钮。
  useEffect(() => {
    if (expanded) {
      const t = setTimeout(() => {
        promptEditorRef.current?.focus("end");
      }, 0);
      prevExpandedRef.current = true;
      return () => clearTimeout(t);
    }
    if (prevExpandedRef.current) {
      prevExpandedRef.current = false;
      expandBtnRef.current?.focus();
    }
  }, [expanded]);

  // Dialog ESC 拦截：用 window capture 阶段监听 + stopImmediatePropagation。
  // 不能用 DialogContent.onEscapeKeyDown —— Radix DismissableLayer 的最高层机制会让
  // 内层 DropdownMenu/Popover 抢占 ESC（只有 stack 最高层才执行 onEscapeKeyDown），
  // 外层 Dialog 的 onEscapeKeyDown 被跳过，永远收不到 ESC。
  // window capture 早于 document capture/bubble，能先于 Radix 的 document keydown 监听拦截；
  // stopImmediatePropagation 阻止同节点及后续所有 listener（含 Radix document bubble、
  // ProseMirror contenteditable bubble），故 Tiptap Suggestion 收不到 ESC，不会自清 @/slash，
  // 必须在此主动调 removeTriggerRef/atRemoveTriggerRef 删除触发范围。
  // 无浮层时放行，让 Radix Dialog 正常关闭。
  useEffect(() => {
    if (!expanded) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const hasFloating =
        slashMenuOpen || atMenuOpen || openMenu || settingsPopoverOpen;
      if (!hasFloating) return; // 无浮层：放行 Radix Dialog 关闭
      e.preventDefault();
      e.stopImmediatePropagation();
      // Provider 下拉 / 设置 Popover（Radix 浮层）
      if (openMenu) setOpenMenu(null);
      if (settingsPopoverOpen) setSettingsPopoverOpen(false);
      // Slash：删除 / 触发范围 + 关菜单
      if (slashMenuOpen) {
        removeTriggerRef.current?.();
        removeTriggerRef.current = null;
        setSlashMenuOpen(false);
      }
      // @：删除 @ 触发范围 + 关菜单
      if (atMenuOpen) {
        atRemoveTriggerRef.current?.();
        atRemoveTriggerRef.current = null;
        atClientRectGetterRef.current = null;
        setAtMenuOpen(false);
        setAtSelectedIndex(0);
        setAtQuery("");
        setAtMenuRect(null);
      }
    };
    window.addEventListener("keydown", handler, true); // window capture
    return () => window.removeEventListener("keydown", handler, true);
  }, [expanded, slashMenuOpen, atMenuOpen, openMenu, settingsPopoverOpen]);

  // 点击 @ 菜单（portal 到 body）不应被 Dialog 当作 outside interaction 而关闭。
  const handleDialogInteractOutside = useCallback((e: Event) => {
    const target = (e.target as HTMLElement | null) ?? null;
    if (target?.closest?.("[data-at-menu-popup]")) {
      e.preventDefault();
    }
  }, []);

  // expanded 模式下，body Portal 浮层（@ 提及 / Slash 菜单 / 图片/视频/音频属性设置）位于
  // DialogContent 之外，被 Dialog 滚动锁（react-remove-scroll）阻止默认滚轮滚动。
  // 这里手动转发 deltaY 到浮层 scrollTop，并用 preventDefault + stopPropagation
  // 避免「原生滚动 + 手动 scrollTop」双重滚动，以及滚轮穿透到生成区 Dialog。
  // overscroll-y-contain（在 className 中）防止滚到底后滚动外溢。
  // 注意：onWheel 必须绑在真正 overflow 可滚动的节点上，否则 maxScrollTop===0 无效。
  const handleExpandedFloatingWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!expanded) return;
      // chip 行溢出时已 stopPropagation；未溢出时仍要拦住，避免滚轮穿透到生成区
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget;
      const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
      if (maxScrollTop <= 0) return;
      el.scrollTop = Math.min(
        maxScrollTop,
        Math.max(0, el.scrollTop + e.deltaY),
      );
    },
    [expanded],
  );

  const insertSlashPrompt = useCallback((item: PromptItem) => {
    removeTriggerRef.current?.(item.prompt);
    removeTriggerRef.current = null;
    setSlashMenuOpen(false);
  }, []);

  const browseLibraryFromSlash = useCallback(() => {
    removeTriggerRef.current?.();
    removeTriggerRef.current = null;
    setSlashMenuOpen(false);
    setPromptLibraryOpen(true);
  }, []);

  // 有指令标签时只返回用户补充行；模板正文由服务端按 slashPresetId 拼接
  const getEffectivePrompt = useCallback((): string | undefined => {
    if (!enableSlashMenu || localTags.length === 0) return undefined;
    return readUserPromptLine();
  }, [enableSlashMenu, localTags, readUserPromptLine]);

  const allowSendWithoutPromptText = enableSlashMenu && localTags.length > 0;

  const buildSlashGenerateParams = useCallback((): Pick<
    NodeOperationGenerateParams,
    "slashPresetId"
  > => {
    if (!enableSlashMenu || localTags.length === 0) return {};
    const id =
      slashPresetId?.trim() || resolveSlashImagePresetIdFromLabel(localTags[0]);
    return id ? { slashPresetId: id } : {};
  }, [enableSlashMenu, localTags, slashPresetId]);

  const promptTooLong =
    isCharTierAudio &&
    promptMaxLength != null &&
    combinedAudioChars > promptMaxLength;
  // 仅前置文本节点本身就已超限（本地无论怎么删都救不回来），文案区分提示
  const prefixAloneTooLong =
    isCharTierAudio &&
    promptMaxLength != null &&
    audioPromptPrefixChars > promptMaxLength;

  const canSubmitForm = isDraftFinal
    ? !isReadOnly && selected
    : !isReadOnly &&
      selected &&
      !promptTooLong &&
      !promptOptimize?.loading &&
      (canGenerate !== undefined
        ? canGenerate
        : prompt.trim() !== "" || allowSendWithoutPromptText) &&
      !predecessorInfo?.hasUnfinished;

  const handleSubmitGenerate = useCallback(() => {
    if (promptOptimize?.loading) {
      return;
    }
    if (!provider) {
      toast.error(tTools("toast.needModel"));
      return;
    }
    const promptText = `${readUserPromptLine()} ${getEffectivePrompt() ?? ""}`;
    if (hasUnfilledPromptArgument(promptText)) {
      toast.error(tTools("toast.unfilledArgument"));
      return;
    }
    const result = onGenerate({
      userPromptLine: readUserPromptLine(),
      effectivePrompt: getEffectivePrompt(),
      ...buildSlashGenerateParams(),
      predecessorImages: localMedia?.images ?? [],
      predecessorVideos: localMedia?.videos ?? [],
      predecessorAudios: localMedia?.audios ?? [],
      predecessorImageNodeIds: localMedia?.imageNodeIds ?? [],
      predecessorVideoNodeIds: localMedia?.videoNodeIds ?? [],
      predecessorAudioNodeIds: localMedia?.audioNodeIds ?? [],
    });
    if (expanded) switchPresentationMode(false);
    return result;
  }, [
    onGenerate,
    readUserPromptLine,
    getEffectivePrompt,
    buildSlashGenerateParams,
    localMedia,
    expanded,
    switchPresentationMode,
    promptOptimize?.loading,
    provider,
    tTools,
  ]);

  const {
    activeVideoSpec,
    currentProvider,
    selectedDiscountBadge,
    selectableVideoAspectRatios,
    selectableVideoResolutions,
    videoEditMode,
    videoExtendMode,
    ratioFollowsVideo,
    videoModeSelectorLayout,
    videoDurationSelectorLayout,
    imageAspectRatiosForResolution,
  } = usePanelModelSettings(props, {
    localMedia,
    draftModeOn,
    predecessorVideosDuration,
    connectedVideoInputCounts,
  });
  // 计算实际显示的 provider 值（确保始终有有效值）
  const displayProvider = useMemo(() => {
    if (provider && providers.some((p) => p.id === provider)) {
      return provider;
    }
    return providers.length > 0 ? providers[0].id : "";
  }, [provider, providers]);

  const isVideoContext =
    typeof videoMode === "string" &&
    typeof onVideoModeChange === "function" &&
    typeof videoConnectedImageCount === "number" &&
    typeof videoConnectedVideoCount === "number";

  const { data: paymentUnlock } = usePaymentUnlock();
  const openSettings = useAccountSettingsStore((s) => s.openSettings);

  const showImageGenSettingsPopover = Boolean(
    currentProvider &&
    ((imageAspectRatiosForResolution.length > 0 && onAspectRatioChange) ||
      (Boolean(currentProvider.supportedImageResolutions?.length) &&
        onResolutionChange) ||
      (supportsYouchuanNative2kToggle(currentProvider) && onResolutionChange) ||
      (Boolean(currentProvider.supportedImageQualities?.length) &&
        onQualityChange) ||
      (Boolean(currentProvider.supportedImageBackgrounds?.length) &&
        onBackgroundChange)),
  );

  const showVideoGenSettingsPopover = Boolean(
    !isDraftFinal &&
    currentProvider &&
    ((currentProvider.supportedVideoModes && onVideoModeChange) ||
      (selectableVideoAspectRatios?.length && onVideoAspectRatioChange) ||
      (currentProvider.supportedVideoDurations && onVideoDurationChange) ||
      (selectableVideoResolutions?.length && onVideoResolutionChange) ||
      (currentProvider.supportedVideoOutputFormats?.length &&
        onVideoOutputFormatChange)),
  );

  const showAudioGenreSettingsPopover = Boolean(
    currentProvider?.supportedAudioGenres?.length && onAudioGenreChange,
  );

  const followStyle = useCanvasNodeFollowStyle("top");
  const cardPositionClassName = cn(
    "nodrag nopan nowheel prevent-zoom absolute left-1/2 top-full",
    !selected && "pointer-events-none",
  );
  const cardPositionStyle = {
    ...followStyle,
    zIndex: 1200,
    marginTop: belowNodeAnchorMargin("1rem"),
  };
  const cardClassName = `min-w-[560px] w-max max-w-none p-2 shadow-lg transition-all duration-150 ${
    selected
      ? "opacity-100 translate-y-0"
      : "opacity-0 translate-y-1 pointer-events-none"
  }`;

  // 顶栏跟内容同一文档流，走卡片内边距，不另做绝对定位。
  const cornerActionButtonClass =
    "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted nodrag nopan prevent-zoom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
  const promptOptimizeBusy = Boolean(promptOptimize?.loading || loading);
  const applyLibraryPrompt = (item: PromptItem) => {
    if (promptLocked) return;
    const current = (
      promptEditorRef.current?.getPlainText?.() ?? prompt
    ).trimEnd();
    onPromptChange(current ? `${current}\n\n${item.prompt}` : item.prompt);
    setLibrarySyncToken((token) => (token ?? 0) + 1);
  };
  const { fitView } = useReactFlow();
  const panelCornerActions = (
    <div className="flex shrink-0 items-start justify-between gap-3">
      {draftFinal ? (
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              if (expanded) switchPresentationMode(false);
              draftFinal.onBackToDraft();
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 text-xs text-foreground transition-colors hover:bg-accent nodrag nopan prevent-zoom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("seedanceDraft.final.backToDraft")}
          </button>
          <span className="truncate text-xs text-muted-foreground">
            {t("seedanceDraft.final.readOnlyHint")}
          </span>
        </div>
      ) : (
        <div className="flex flex-1 min-w-0 flex-wrap items-center gap-2 max-h-48 overflow-y-auto nodrag">
          <TooltipProvider delayDuration={200}>
            {predecessorInfo?.inputs.map(
              ({ nodeId, nodeType, nodeName, result }) => {
                if (nodeType !== "textNode") return null;
                const text = String(result ?? "").trim();
                return (
                  <Tooltip key={nodeId}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={`${t("ops.locatePredecessor")} ${nodeName}`}
                        className="flex size-12 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (expanded) switchPresentationMode(false);
                          void fitView({
                            nodes: [{ id: nodeId }],
                            padding: 0.3,
                            duration: 350,
                          });
                        }}
                      >
                        <FileText className="size-5" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="top"
                      className="z-[99999] max-w-xs [overflow-wrap:anywhere]"
                    >
                      <div className="font-medium">{nodeName}</div>
                      {text && (
                        <p className="mt-1 line-clamp-6 whitespace-pre-wrap text-xs text-muted-foreground">
                          {text}
                        </p>
                      )}
                    </TooltipContent>
                  </Tooltip>
                );
              },
            )}
          </TooltipProvider>
          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            onDragEnd={handleMediaDragEnd}
          >
            {/* 显示图片（可拖拽排序） */}
            <SortableContext items={imageIds}>
              {localMedia?.images.map((imageUrl, index) => (
                <SortableMediaItem
                  key={imageIds[index] ?? `image-${index}-${imageUrl}`}
                  id={imageIds[index] ?? `image-${index}-${imageUrl}`}
                  type="image"
                  url={imageUrl}
                  index={index}
                  sourceNodeId={localMedia.imageNodeIds?.[index]}
                  targetNodeId={nodeId ?? undefined}
                  onDelete={isReadOnly ? undefined : onDeletePredecessorUrl}
                  onSwap={
                    isReadOnly || !nodeId
                      ? undefined
                      : () => {
                          if (expanded) switchPresentationMode(false);
                          toggleReferencePick(nodeId);
                        }
                  }
                />
              ))}
            </SortableContext>

            {/* 显示视频（可拖拽排序） */}
            {showVideoPredecessors && (
              <SortableContext items={videoIds}>
                {localMedia?.videos.map((videoUrl, index) => (
                  <SortableMediaItem
                    key={videoIds[index] ?? `video-${index}-${videoUrl}`}
                    id={videoIds[index] ?? `video-${index}-${videoUrl}`}
                    type="video"
                    url={videoUrl}
                    index={index}
                    sourceNodeId={localMedia.videoNodeIds?.[index]}
                    targetNodeId={nodeId ?? undefined}
                    onDelete={isReadOnly ? undefined : onDeletePredecessorUrl}
                    onSwap={
                      isReadOnly || !nodeId
                        ? undefined
                        : () => {
                            if (expanded) switchPresentationMode(false);
                            toggleReferencePick(nodeId);
                          }
                    }
                  />
                ))}
              </SortableContext>
            )}

            {/* 显示音频：仅当当前模式支持音频输入时展示 */}
            {showAudioPredecessors && (
              <SortableContext items={audioIds}>
                {localMedia?.audios?.map((audioUrl, index) => (
                  <SortableMediaItem
                    key={audioIds[index] ?? `audio-${index}-${audioUrl}`}
                    id={audioIds[index] ?? `audio-${index}-${audioUrl}`}
                    type="audio"
                    url={audioUrl}
                    index={index}
                    sourceNodeId={localMedia.audioNodeIds?.[index]}
                    targetNodeId={nodeId ?? undefined}
                    onDelete={isReadOnly ? undefined : onDeletePredecessorUrl}
                    onSwap={
                      isReadOnly || !nodeId
                        ? undefined
                        : () => {
                            if (expanded) switchPresentationMode(false);
                            toggleReferencePick(nodeId);
                          }
                    }
                  />
                ))}
              </SortableContext>
            )}
          </DndContext>

          {/* + 号按钮：默认是 + 号，而不是 +参考，不用带字 */}
          {!isReadOnly && (
            <button
              type="button"
              disabled={isReadOnly}
              title={t("ops.reference")}
              aria-label={t("ops.reference")}
              aria-pressed={referencePicking}
              onClick={(event) => {
                event.stopPropagation();
                if (!nodeId || isReadOnly) return;
                // 放大弹窗会挡住画布，进入点选前先还原到节点下方。
                if (expanded) switchPresentationMode(false);
                toggleReferencePick(nodeId);
              }}
              className={cn(
                "relative size-12 shrink-0 rounded-lg flex items-center justify-center transition-colors nodrag nopan prevent-zoom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
                referencePicking
                  ? "bg-accent text-accent-foreground border-2 border-[#c4d6f4] ring-1 ring-[#c4d6f4]"
                  : "bg-zinc-800/80 hover:bg-zinc-700/80 text-zinc-400 hover:text-zinc-200 border border-white/10 hover:border-[#c4d6f4]",
              )}
            >
              <Plus className="size-5" />
            </button>
          )}
        </div>
      )}
      <div className="flex items-center gap-0.5 shrink-0 pt-1">
        {!promptLocked ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setPromptLibraryOpen(true);
            }}
            title={t("promptLibrary.open")}
            aria-label={t("promptLibrary.open")}
            className={cornerActionButtonClass}
          >
            <BookOpen className="h-4 w-4" />
          </button>
        ) : null}
        {promptOptimize?.visible && !promptLocked ? (
          <button
            type="button"
            onClick={() => {
              if (promptOptimizeBusy) return;
              const latest =
                promptEditorRef.current?.getPlainText?.() ?? prompt;
              promptOptimize.onOptimize(latest);
            }}
            disabled={promptOptimizeBusy}
            title={t("ops.optimize")}
            aria-label={t("ops.optimize")}
            className={cornerActionButtonClass}
          >
            {promptOptimize.loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4" />
            )}
          </button>
        ) : null}
        <button
          ref={expandBtnRef}
          type="button"
          onClick={() => switchPresentationMode(!expanded)}
          title={expanded ? t("ops.restore") : t("ops.expand")}
          aria-label={expanded ? t("ops.restore") : t("ops.expand")}
          className={cornerActionButtonClass}
        >
          {expanded ? (
            <Minimize2 className="h-4 w-4" />
          ) : (
            <Maximize2 className="h-4 w-4" />
          )}
        </button>
      </div>
      {!promptLocked ? (
        <PromptLibraryDialog
          open={isPromptLibraryOpen}
          onOpenChange={setPromptLibraryOpen}
          actionLabel={t("promptLibrary.use")}
          onAction={applyLibraryPrompt}
        />
      ) : null}
    </div>
  );

  const cardContent = (
    <div
      className={cn(
        "relative",
        expanded
          ? // expanded：纵向 flex 撑满弹窗，编辑器 flex-1 自适应剩余高度，工具栏固定底部。
            "flex h-full min-h-0 flex-col gap-3"
          : "space-y-3",
      )}
    >
      {error && status === "failed" && (
        <NodeFailureNoticeBanner
          nodeId={nodeId}
          error={error}
          expanded={expanded}
        />
      )}
      {panelCornerActions}

      {/* 仅图片节点：选择 slash 项后只在上方显示标签，删除即移除 */}
      {enableSlashMenu && localTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {localTags.map((tag, i) => (
            <Badge
              key={`${tag}-${i}`}
              variant="secondary"
              className="pl-2 pr-1 py-0.5 text-xs font-normal gap-0.5 nodrag"
            >
              {tag}
              <button
                type="button"
                disabled={isReadOnly}
                className="rounded-full p-0.5 hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
                onClick={() => {
                  if (isReadOnly) return;
                  setLocalTags((prev) => prev.filter((item) => item !== tag));
                  onSlashTagLabelChange?.(null);
                  onSlashPresetIdChange?.(null);
                }}
                aria-label={t("ops.removeTag", { name: tag })}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      {/*
        外层 w-0 min-w-full：让 PromptEditor 不参与父 Card 的 max-content 计算（width:0 在 intrinsic
        sizing 贡献 0，min-w 百分比同样视为 0），事后再以父宽度的 100% 渲染。
        效果：Card 宽度由配置行撑开，输入框只能在已确定的 Card 宽度内换行，长 prompt 不会横向把 Card 撑爆。
        expanded：flex-col + flex-1 + overflow-hidden 裁掉溢出，避免盖住底部工具栏；
        中间层必须 min-h-0，否则会随正文撑高，height:100% 的编辑器拿不到确定高度 → 只裁切不能滚。
      */}
      <div
        className={
          expanded
            ? "flex min-h-0 flex-1 flex-col overflow-hidden"
            : "w-0 min-w-full"
        }
      >
        <div
          className={cn(
            "relative box-border flex w-full min-h-0 min-w-0 max-w-none flex-col nodrag overflow-hidden",
            expanded && "h-full flex-1",
          )}
          style={
            expanded
              ? undefined
              : { height: promptEditorHeightPx, minHeight: promptResizeMinPx }
          }
        >
          <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
            <PromptEditor
              ref={promptEditorRef}
              value={prompt}
              externalSyncToken={
                librarySyncToken === undefined
                  ? promptSyncToken
                  : `lib-${librarySyncToken}-${promptSyncToken ?? ""}`
              }
              maxLength={promptMaxLength}
              onChange={(newVal) => {
                if (promptLocked) return;
                onPromptChange(newVal);
              }}
              readOnly={promptLocked}
              enableSlashMenu={enableSlashMenu && !promptLocked}
              onSlashOpen={(replaceTrigger) => {
                removeTriggerRef.current = replaceTrigger;
                setSlashQuery("");
                setSlashMenuOpen(true);
              }}
              onSlashUpdate={setSlashQuery}
              onSlashClose={() => {
                removeTriggerRef.current = null;
                setSlashMenuOpen(false);
              }}
              onSlashArrowDown={() => slashMenuRef.current?.move(1)}
              onSlashArrowUp={() => slashMenuRef.current?.move(-1)}
              onSlashEnter={() => slashMenuRef.current?.selectCurrent()}
              slashMenuOpen={slashMenuOpen}
              enableAtMenu={enableAtMenu && !promptLocked}
              mentionSources={deferredMentionSources}
              onAtOpen={(insertTrigger, clientRectGetter) => {
                atRemoveTriggerRef.current = insertTrigger;
                atClientRectGetterRef.current = clientRectGetter ?? null;
                setAtMenuRect(clientRectGetter?.() ?? null);
                // 某些情况下 onStart 时 caret rect 尚未稳定，下一帧再测一次，保证贴近 @ 光标
                requestAnimationFrame(() => {
                  refreshAtMenuRect();
                });
                setAtQuery("");
                setAtMenuOpen(true);
                setAtSelectedIndex(0);
              }}
              onAtUpdate={(query) => {
                setAtQuery(query);
                setAtSelectedIndex(0);
                refreshAtMenuRect();
              }}
              onAtClose={() => {
                atRemoveTriggerRef.current = null;
                atClientRectGetterRef.current = null;
                setAtMenuOpen(false);
                setAtSelectedIndex(0);
                setAtQuery("");
              }}
              onAtArrowDown={() =>
                setAtSelectedIndex((i) =>
                  i < filteredAtMenuSources.length - 1 ? i + 1 : 0,
                )
              }
              onAtArrowUp={() =>
                setAtSelectedIndex((i) =>
                  i > 0 ? i - 1 : filteredAtMenuSources.length - 1,
                )
              }
              onAtEnter={() => {
                const src = filteredAtMenuSources[atSelectedIndex];
                if (!src) {
                  // 无匹配项时先关闭菜单，避免 Enter 被“吞掉”造成体感失效
                  setAtMenuOpen(false);
                  setAtSelectedIndex(0);
                  setAtQuery("");
                  return;
                }
                // 原子性删除 @ 并插入 chip（Suggestion command 内已 focus，勿再 focus("end")）
                atRemoveTriggerRef.current?.(src);
                atRemoveTriggerRef.current = null;
                setAtMenuOpen(false);
                setAtSelectedIndex(0);
                setAtQuery("");
              }}
              atMenuOpen={atMenuOpen}
              placeholder={effectivePlaceholder}
              onBlur={(val) => {
                if (!promptLocked) onPromptBlur?.(val);
              }}
              className="min-h-0 flex-1 border-none p-2"
              style={{
                height: "100%",
                maxHeight: "100%",
                // flex 子项必须允许缩到定高容器内，否则只会被祖先 overflow 裁切、自身滚不动
                minHeight: 0,
              }}
            />
            {promptMaxLength != null && (
              <div className="shrink-0 pb-2 flex items-center justify-between gap-2">
                <span className="text-xs text-destructive">
                  {prefixAloneTooLong
                    ? t("ops.prefixTooLong", {
                        count: audioPromptPrefixChars,
                        max: promptMaxLength,
                      })
                    : promptTooLong
                      ? t("ops.combinedTooLong", {
                          count: combinedAudioChars,
                          max: promptMaxLength,
                        })
                      : ""}
                </span>
                <span
                  className={cn(
                    "text-xs whitespace-nowrap",
                    promptTooLong
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  {combinedAudioChars}/{promptMaxLength}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 下拉选择与生成：单行 flex；卡片 w-max 随内容变宽，此处不再横向滚动 */}
      <div
        ref={toolbarRef}
        className={cn(
          "flex flex-nowrap items-center justify-between gap-2",
          expanded && "shrink-0",
          isReadOnly && "pointer-events-none opacity-60",
        )}
      >
        <div className="inline-flex min-h-0 shrink-0 flex-nowrap items-center gap-2">
          {isDraftFinal && onVideoOutputFormatChange ? (
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {t("ops.outputFormat")}
              </span>
              <Tabs
                value={videoOutputFormat === "mov" ? "mov" : "mp4"}
                onValueChange={(value) =>
                  onVideoOutputFormatChange(value, { source: "user" })
                }
              >
                <TabsList className="h-8 gap-1 rounded-lg bg-muted/45 p-1">
                  {DRAFT_FINAL_OUTPUT_FORMATS.map((format) => (
                    <TabsTrigger
                      key={format}
                      value={format}
                      className="rounded-md px-2 py-1 text-xs uppercase text-muted-foreground data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                    >
                      {format}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          ) : null}
          {/* 提供商选择 */}
          {!hideProviderSelect && !isDraftFinal && (
            <DropdownMenu
              open={!isReadOnly && openMenu === "provider"}
              onOpenChange={(open) => {
                if (isReadOnly) return;
                setOpenMenu(open ? "provider" : null);
                if (open) setSettingsPopoverOpen(false);
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 shrink-0 justify-between gap-2 p-2! text-left text-xs"
                  disabled={isReadOnly}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {currentProvider?.icon && (
                      <Image
                        src={currentProvider.icon}
                        alt={currentProvider.name}
                        width={16}
                        height={16}
                        className="h-4 w-4 shrink-0"
                        unoptimized
                      />
                    )}
                    <span className="min-w-0 truncate font-medium">
                      {currentProvider?.name || t("ops.pickProvider")}
                    </span>
                    {selectedDiscountBadge ? (
                      <ProviderDiscountBadge
                        label={selectedDiscountBadge.label}
                      />
                    ) : null}
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-72 max-h-96 overflow-x-hidden overflow-y-auto"
              >
                {providers.map((p) =>
                  (() => {
                    const incompatibleMode =
                      isVideoContext &&
                      (() => {
                        const modes = p.supportedVideoModes || [];
                        return !modes.some((m) =>
                          isVideoModeCompatible(m, connectedVideoInputCounts),
                        );
                      })();
                    const paymentUnlockBlocked =
                      isPaymentUnlockGatedProviderBlocked(
                        p.id,
                        paymentUnlock?.unlockedByPayment,
                      );
                    const disabledIncompatible = incompatibleMode;
                    const discountBadge = getProviderDiscountBadge(p.id);
                    return (
                      <DropdownMenuItem
                        key={p.id}
                        disabled={isReadOnly || disabledIncompatible}
                        className={cn(
                          // px-0：去掉 Item 默认 px-2，否则蒙层 inset-0 无法铺满整行
                          "group/item relative h-13 w-full min-w-0 overflow-hidden rounded-xl px-0 py-0 hover:bg-accent/50 focus:bg-accent/50 data-highlighted:bg-accent/50",
                          displayProvider === p.id &&
                            "bg-accent/50 is-selected",
                          paymentUnlockBlocked && "cursor-default",
                        )}
                        onSelect={(e) => {
                          if (isReadOnly) {
                            e.preventDefault();
                            return;
                          }
                          if (disabledIncompatible) return;
                          if (paymentUnlockBlocked) {
                            e.preventDefault();
                            return;
                          }
                          onProviderChange(p.id, { source: "user" });
                        }}
                      >
                        <div className="relative flex min-h-13 w-full min-w-0 flex-1 items-stretch">
                          <div className="flex w-full min-w-0 flex-1 items-center gap-2 px-2 py-2">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent">
                              {p.icon ? (
                                <Image
                                  src={p.icon}
                                  alt={p.name}
                                  width={16}
                                  height={16}
                                  className="h-4 w-4"
                                  unoptimized
                                />
                              ) : (
                                <div className="h-4 w-4" />
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col justify-center">
                              <div className="truncate text-sm font-medium">
                                {p.name}
                              </div>
                              {p.description ? (
                                <div className="max-h-0 overflow-hidden truncate text-xs leading-tight text-muted-foreground opacity-0 transition-all duration-200 ease-out group-hover/item:max-h-8 group-hover/item:opacity-100 group-[.is-selected]:max-h-8 group-[.is-selected]:opacity-100">
                                  {p.description}
                                </div>
                              ) : null}
                            </div>
                            {discountBadge ? (
                              <ProviderDiscountBadge
                                label={discountBadge.label}
                                className="self-center"
                              />
                            ) : null}
                          </div>
                          {paymentUnlockBlocked ? (
                            <div
                              role="button"
                              tabIndex={0}
                              className="absolute inset-0 z-1 flex cursor-pointer items-center justify-center rounded-xl bg-black/50 opacity-100 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 group-focus-visible/item:opacity-100"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openSettings("credits");
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openSettings("credits");
                                }
                              }}
                            >
                              <span className="inline-flex items-center gap-1.5 text-primary">
                                <Lock
                                  className="h-3.5 w-3.5 shrink-0"
                                  strokeWidth={2}
                                  aria-hidden
                                />
                                <span className="text-xs font-medium">
                                  {tTools("toast.paymentUnlock")}
                                </span>
                              </span>
                            </div>
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    );
                  })(),
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* 图片：宽高比 + 分辨率 → 单个设置 Popover */}
          {showImageGenSettingsPopover && currentProvider && (
            <Popover
              open={settingsPopoverOpen}
              onOpenChange={(open) => {
                setSettingsPopoverOpen(open);
                if (open) setOpenMenu(null);
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 shrink-0 justify-between gap-1 p-2! text-xs sm:min-w-25"
                  title={(() => {
                    const parts: string[] = [];
                    if (
                      imageAspectRatiosForResolution.length > 0 &&
                      onAspectRatioChange
                    ) {
                      parts.push(
                        imageAspectRatiosForResolution.find(
                          (ar) => ar.value === aspectRatio,
                        )?.label || t("ops.aspect"),
                      );
                    }
                    if (
                      currentProvider.supportedImageResolutions?.length &&
                      onResolutionChange
                    ) {
                      parts.push(resolution || t("ops.resolution"));
                    }
                    if (
                      supportsYouchuanNative2kToggle(currentProvider) &&
                      onResolutionChange &&
                      youchuanNative2kEnabledFromResolution(resolution)
                    ) {
                      parts.push(t("ops.native2k"));
                    }
                    if (
                      currentProvider.supportedImageQualities?.length &&
                      onQualityChange
                    ) {
                      parts.push(
                        currentProvider.supportedImageQualities.find(
                          (q) => q.value === quality,
                        )?.label || t("ops.quality"),
                      );
                    }
                    if (
                      currentProvider.supportedImageBackgrounds?.length &&
                      onBackgroundChange
                    ) {
                      parts.push(
                        currentProvider.supportedImageBackgrounds.find(
                          (item) => item.value === background,
                        )?.label || t("ops.background"),
                      );
                    }
                    return parts.join(" · ");
                  })()}
                >
                  <span className="flex flex-nowrap items-center gap-1.5 text-left">
                    <Settings2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    {imageAspectRatiosForResolution.length > 0 &&
                      onAspectRatioChange && (
                        <span className="flex shrink-0 items-center gap-1">
                          {aspectRatio ? (
                            <AspectRatioIcon value={aspectRatio} />
                          ) : null}
                          <span className="whitespace-nowrap">
                            {imageAspectRatiosForResolution.find(
                              (ar) => ar.value === aspectRatio,
                            )?.label || t("ops.aspect")}
                          </span>
                        </span>
                      )}
                    {currentProvider.supportedImageResolutions?.length &&
                      onResolutionChange && (
                        <>
                          {imageAspectRatiosForResolution.length > 0 &&
                          onAspectRatioChange ? (
                            <span className="shrink-0 text-muted-foreground">
                              ·
                            </span>
                          ) : null}
                          <span className="whitespace-nowrap">
                            {resolution || t("ops.resolution")}
                          </span>
                        </>
                      )}
                    {supportsYouchuanNative2kToggle(currentProvider) &&
                      onResolutionChange &&
                      youchuanNative2kEnabledFromResolution(resolution) && (
                        <>
                          {((imageAspectRatiosForResolution.length > 0 &&
                            !!onAspectRatioChange) ||
                            (!!currentProvider.supportedImageResolutions
                              ?.length &&
                              !!onResolutionChange)) && (
                            <span className="shrink-0 text-muted-foreground">
                              ·
                            </span>
                          )}
                          <span className="whitespace-nowrap">
                            {t("ops.native2k")}
                          </span>
                        </>
                      )}
                    {currentProvider.supportedImageQualities?.length &&
                      onQualityChange && (
                        <>
                          {((imageAspectRatiosForResolution.length > 0 &&
                            !!onAspectRatioChange) ||
                            (!!currentProvider.supportedImageResolutions
                              ?.length &&
                              !!onResolutionChange) ||
                            (supportsYouchuanNative2kToggle(currentProvider) &&
                              !!onResolutionChange &&
                              youchuanNative2kEnabledFromResolution(
                                resolution,
                              ))) && (
                            <span className="shrink-0 text-muted-foreground">
                              ·
                            </span>
                          )}
                          <span className="whitespace-nowrap">
                            {currentProvider.supportedImageQualities.find(
                              (q) => q.value === quality,
                            )?.label || t("ops.quality")}
                          </span>
                        </>
                      )}
                    {currentProvider.supportedImageBackgrounds?.length &&
                      onBackgroundChange && (
                        <>
                          {((imageAspectRatiosForResolution.length > 0 &&
                            !!onAspectRatioChange) ||
                            (!!currentProvider.supportedImageResolutions
                              ?.length &&
                              !!onResolutionChange) ||
                            (supportsYouchuanNative2kToggle(currentProvider) &&
                              !!onResolutionChange &&
                              youchuanNative2kEnabledFromResolution(
                                resolution,
                              )) ||
                            (!!currentProvider.supportedImageQualities
                              ?.length &&
                              !!onQualityChange)) && (
                            <span className="shrink-0 text-muted-foreground">
                              ·
                            </span>
                          )}
                          <span className="whitespace-nowrap">
                            {currentProvider.supportedImageBackgrounds.find(
                              (item) => item.value === background,
                            )?.label || t("ops.background")}
                          </span>
                        </>
                      )}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                container={expanded ? undefined : portalContainer}
                align="center"
                side="top"
                sideOffset={8}
                onWheel={handleExpandedFloatingWheel}
                className="w-80 max-h-[min(24rem,calc(100vh-6rem))] overflow-y-auto overscroll-y-contain rounded-2xl p-4 nodrag nowheel nopan prevent-zoom"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="space-y-4">
                  {imageAspectRatiosForResolution.length > 0 &&
                    onAspectRatioChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.aspect")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.min(
                                imageAspectRatiosForResolution.length,
                                4,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {imageAspectRatiosForResolution.map((ar) => (
                              <button
                                key={ar.value}
                                type="button"
                                className={cn(
                                  "flex w-full flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors",
                                  aspectRatio === ar.value
                                    ? "bg-accent text-accent-foreground"
                                    : "text-muted-foreground hover:bg-muted",
                                )}
                                onClick={() => onAspectRatioChange(ar.value)}
                              >
                                <AspectRatioIcon value={ar.value} />
                                {ar.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  {supportsYouchuanNative2kToggle(currentProvider) &&
                    onResolutionChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.native2kTitle")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <Tabs
                            value={
                              youchuanNative2kEnabledFromResolution(resolution)
                                ? "on"
                                : "off"
                            }
                            onValueChange={(value) =>
                              onResolutionChange(
                                resolutionFromYouchuanNative2k(value === "on"),
                              )
                            }
                          >
                            <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-transparent p-0">
                              <TabsTrigger
                                value="on"
                                className="rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                              >
                                {t("ops.on")}
                              </TabsTrigger>
                              <TabsTrigger
                                value="off"
                                className="rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                              >
                                {t("ops.off")}
                              </TabsTrigger>
                            </TabsList>
                          </Tabs>
                        </div>
                      </div>
                    )}
                  {currentProvider.supportedImageResolutions &&
                    currentProvider.supportedImageResolutions.length > 0 &&
                    onResolutionChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.resolution")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(
                                currentProvider.supportedImageResolutions
                                  .length,
                                1,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {currentProvider.supportedImageResolutions.map(
                              (res) => (
                                <button
                                  key={res}
                                  type="button"
                                  className={cn(
                                    "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                                    resolution === res
                                      ? "bg-accent text-accent-foreground"
                                      : "text-muted-foreground hover:bg-muted",
                                  )}
                                  onClick={() => {
                                    const nextSelection =
                                      resolveImageGenerationSelection(
                                        currentProvider,
                                        { resolution: res, aspectRatio },
                                      );
                                    onResolutionChange(
                                      nextSelection.resolution,
                                    );
                                    if (
                                      onAspectRatioChange &&
                                      nextSelection.aspectRatio !==
                                        (aspectRatio || "")
                                    ) {
                                      onAspectRatioChange(
                                        nextSelection.aspectRatio,
                                      );
                                    }
                                  }}
                                >
                                  {res}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  {currentProvider.supportedImageQualities &&
                    currentProvider.supportedImageQualities.length > 0 &&
                    onQualityChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.quality")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${
                                currentProvider.supportedImageQualities.length >
                                4
                                  ? 3
                                  : Math.max(
                                      currentProvider.supportedImageQualities
                                        .length,
                                      1,
                                    )
                              }, minmax(0, 1fr))`,
                            }}
                          >
                            {currentProvider.supportedImageQualities.map(
                              (q) => (
                                <button
                                  key={q.value}
                                  type="button"
                                  className={cn(
                                    "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                                    quality === q.value
                                      ? "bg-accent text-accent-foreground"
                                      : "text-muted-foreground hover:bg-muted",
                                  )}
                                  onClick={() => onQualityChange(q.value)}
                                >
                                  {q.label}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  {currentProvider.supportedImageBackgrounds &&
                    currentProvider.supportedImageBackgrounds.length > 0 &&
                    onBackgroundChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.background")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(
                                currentProvider.supportedImageBackgrounds
                                  .length,
                                1,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {currentProvider.supportedImageBackgrounds.map(
                              (item) => (
                                <button
                                  key={item.value}
                                  type="button"
                                  className={cn(
                                    "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                                    background === item.value
                                      ? "bg-accent text-accent-foreground"
                                      : "text-muted-foreground hover:bg-muted",
                                  )}
                                  onClick={() => onBackgroundChange(item.value)}
                                >
                                  {item.label}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                </div>
              </PopoverContent>
            </Popover>
          )}

          {currentProvider?.supportedImageCounts && onImageCountChange && (
            <DropdownMenu
              open={openMenu === "imageCount"}
              onOpenChange={(open) => {
                setOpenMenu(open ? "imageCount" : null);
                if (open) setSettingsPopoverOpen(false);
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 shrink-0 justify-between min-w-20 p-2! text-xs"
                >
                  <span className="whitespace-nowrap">
                    {currentProvider.supportedImageCounts.find(
                      (c) => c.value === imageCount,
                    )?.label || t("ops.count")}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-2" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-25">
                {currentProvider.supportedImageCounts.map((count) => (
                  <DropdownMenuItem
                    key={count.value}
                    onClick={() => onImageCountChange(count.value)}
                    className={imageCount === count.value ? "bg-accent" : ""}
                  >
                    {count.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {/* 视频：模式 + 比例 + 分辨率 + 时长 → 单个设置 Popover */}
          {showVideoGenSettingsPopover && currentProvider && (
            <Popover
              open={settingsPopoverOpen}
              onOpenChange={(open) => {
                setSettingsPopoverOpen(open);
                if (open) setOpenMenu(null);
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 shrink-0 justify-between gap-1 p-2! text-xs sm:min-w-30"
                  title={(() => {
                    const parts: string[] = [];
                    if (
                      currentProvider.supportedVideoModes &&
                      onVideoModeChange
                    ) {
                      parts.push(
                        currentProvider.supportedVideoModes.find(
                          (m) => m.value === videoMode,
                        )?.label || t("ops.mode"),
                      );
                    }
                    if (
                      selectableVideoAspectRatios?.length &&
                      onVideoAspectRatioChange
                    ) {
                      parts.push(
                        ratioFollowsVideo
                          ? t("ops.followVideo")
                          : selectableVideoAspectRatios.find(
                              (ar) => ar.value === videoAspectRatio,
                            )?.label || t("ops.aspect"),
                      );
                    }
                    if (activeVideoSpec?.billing) {
                      parts.push(billingLabels[activeVideoSpec.billing]);
                      const estimate = estimateVideoCost(
                        activeVideoSpec.limits,
                        videoDuration ?? 0,
                      );
                      if (estimate) parts.push(estimate);
                    }
                    if (
                      selectableVideoResolutions?.length &&
                      onVideoResolutionChange
                    ) {
                      parts.push(
                        selectableVideoResolutions.find(
                          (r) => r.value === videoResolution,
                        )?.label || t("ops.resolution"),
                      );
                    }
                    if (
                      currentProvider.supportedVideoDurations?.length &&
                      onVideoDurationChange
                    ) {
                      parts.push(
                        videoEditMode
                          ? t("ops.followVideo")
                          : videoExtendMode && videoDuration === -1
                            ? t("ops.smartDuration")
                            : currentProvider.supportedVideoDurations.find(
                                (d) => d.value === videoDuration,
                              )?.label || t("ops.duration"),
                      );
                    } else if (
                      (currentProvider as { omitDuration?: boolean })
                        ?.omitDuration ||
                      activeVideoSpec?.omitDuration
                    ) {
                      parts.push("按次");
                    }
                    if (
                      currentProvider.supportsVideoSoundToggle &&
                      onVideoHasSoundChange
                    ) {
                      parts.push(
                        videoHasSound ? t("ops.soundOn") : t("ops.soundOff"),
                      );
                    }
                    return parts.join(" · ");
                  })()}
                >
                  <span className="flex flex-nowrap items-center gap-1 text-left">
                    <Settings2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    {currentProvider.supportedVideoModes &&
                      onVideoModeChange && (
                        <span className="shrink-0 whitespace-nowrap">
                          {currentProvider.supportedVideoModes.find(
                            (m) => m.value === videoMode,
                          )?.label || t("ops.mode")}
                        </span>
                      )}
                    {selectableVideoAspectRatios?.length &&
                      onVideoAspectRatioChange && (
                        <>
                          {currentProvider.supportedVideoModes &&
                          onVideoModeChange ? (
                            <span className="shrink-0 text-muted-foreground">
                              ·
                            </span>
                          ) : null}
                          <span className="flex shrink-0 items-center gap-0.5">
                            {videoAspectRatio &&
                            shouldShowVideoAspectRatioIcon(
                              videoMode,
                              videoAspectRatio,
                            ) ? (
                              <AspectRatioIcon value={videoAspectRatio} />
                            ) : null}
                            <span className="whitespace-nowrap">
                              {ratioFollowsVideo
                                ? t("ops.followVideo")
                                : selectableVideoAspectRatios.find(
                                    (ar) => ar.value === videoAspectRatio,
                                  )?.label || t("ops.aspect")}
                            </span>
                          </span>
                        </>
                      )}
                    {selectableVideoResolutions?.length &&
                      onVideoResolutionChange && (
                        <>
                          <span className="shrink-0 text-muted-foreground">
                            ·
                          </span>
                          <span className="whitespace-nowrap">
                            {selectableVideoResolutions.find(
                              (r) => r.value === videoResolution,
                            )?.label || t("ops.resolution")}
                          </span>
                        </>
                      )}
                    {currentProvider.supportedVideoDurations?.length &&
                    onVideoDurationChange ? (
                      <>
                        <span className="shrink-0 text-muted-foreground">
                          ·
                        </span>
                        <span className="whitespace-nowrap">
                          {videoEditMode
                            ? t("ops.followVideo")
                            : videoExtendMode && videoDuration === -1
                              ? t("ops.smartDuration")
                              : currentProvider.supportedVideoDurations.find(
                                  (d) => d.value === videoDuration,
                                )?.label || t("ops.duration")}
                        </span>
                      </>
                    ) : (currentProvider as { omitDuration?: boolean })
                        ?.omitDuration || activeVideoSpec?.omitDuration ? (
                      <>
                        <span className="shrink-0 text-muted-foreground">
                          ·
                        </span>
                        <span className="whitespace-nowrap">按次一口价</span>
                      </>
                    ) : null}
                    {currentProvider.supportedVideoOutputFormats?.length &&
                      onVideoOutputFormatChange && (
                        <>
                          <span className="shrink-0 text-muted-foreground">
                            ·
                          </span>
                          <span className="whitespace-nowrap">
                            {currentProvider.supportedVideoOutputFormats.find(
                              (item) => item.value === videoOutputFormat,
                            )?.label || t("ops.format")}
                          </span>
                        </>
                      )}
                    {currentProvider.supportsVideoSoundToggle &&
                      onVideoHasSoundChange && (
                        <>
                          <span className="shrink-0 text-muted-foreground">
                            ·
                          </span>
                          <VideoSoundIcon
                            muted={videoHasSound !== true}
                            size={14}
                            className="h-3.5 w-3.5 shrink-0 text-white"
                          />
                          <span className="whitespace-nowrap">
                            {videoHasSound
                              ? t("ops.soundOn")
                              : t("ops.soundOff")}
                          </span>
                        </>
                      )}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                container={expanded ? undefined : portalContainer}
                align="center"
                side="top"
                sideOffset={8}
                onWheel={handleExpandedFloatingWheel}
                className="w-80 overflow-visible rounded-2xl p-4 nodrag nowheel nopan prevent-zoom"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="space-y-4">
                  {currentProvider.supportedVideoModes && onVideoModeChange && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-muted-foreground">
                        {t("ops.mode")}
                      </div>
                      {videoModeSelectorLayout === "scroll" ? (
                        <HorizontalChipScroller activeKey={videoMode}>
                          {currentProvider.supportedVideoModes.map((m) => {
                            const compatible = isVideoContext
                              ? isVideoModeCompatible(
                                  m,
                                  connectedVideoInputCounts,
                                )
                              : true;
                            return (
                              <button
                                key={m.value}
                                type="button"
                                data-chip-key={m.value}
                                disabled={!compatible}
                                aria-pressed={videoMode === m.value}
                                className={cn(
                                  horizontalChipClassName,
                                  videoMode === m.value
                                    ? "bg-accent text-accent-foreground"
                                    : "text-muted-foreground hover:bg-muted",
                                )}
                                onClick={() =>
                                  onVideoModeChange(m.value, {
                                    source: "user",
                                  })
                                }
                              >
                                <span>{m.label}</span>
                              </button>
                            );
                          })}
                        </HorizontalChipScroller>
                      ) : (
                        <div className="relative overflow-hidden rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(
                                currentProvider.supportedVideoModes.length,
                                1,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {currentProvider.supportedVideoModes.map((m) => {
                              const compatible = isVideoContext
                                ? isVideoModeCompatible(
                                    m,
                                    connectedVideoInputCounts,
                                  )
                                : true;
                              return (
                                <button
                                  key={m.value}
                                  type="button"
                                  disabled={!compatible}
                                  aria-pressed={videoMode === m.value}
                                  className={cn(
                                    "w-full min-w-0 rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                    videoMode === m.value
                                      ? "bg-accent text-accent-foreground"
                                      : "text-muted-foreground hover:bg-muted",
                                  )}
                                  onClick={() =>
                                    onVideoModeChange(m.value, {
                                      source: "user",
                                    })
                                  }
                                >
                                  <span>{m.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {videoExtendMode ? (
                    <p className="rounded-xl bg-muted/45 px-3 py-2 text-xs text-muted-foreground">
                      {t("ops.extendHint")}
                    </p>
                  ) : null}
                  {ratioFollowsVideo ? (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-muted-foreground">
                        {t("ops.aspect")}
                      </div>
                      <p className="rounded-xl bg-muted/45 px-3 py-2 text-center text-xs font-medium text-muted-foreground">
                        {t("ops.followVideo")}
                      </p>
                    </div>
                  ) : (
                    selectableVideoAspectRatios?.length &&
                    onVideoAspectRatioChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.aspect")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.min(
                                selectableVideoAspectRatios.length,
                                3,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {selectableVideoAspectRatios.map((ar) => (
                              <button
                                key={ar.value}
                                type="button"
                                className={cn(
                                  "flex w-full flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors disabled:opacity-50",
                                  videoAspectRatio === ar.value
                                    ? "bg-accent text-accent-foreground"
                                    : "text-muted-foreground hover:bg-muted",
                                )}
                                onClick={() =>
                                  onVideoAspectRatioChange(ar.value, {
                                    source: "user",
                                  })
                                }
                              >
                                <AspectRatioIcon value={ar.value} />
                                {ar.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )
                  )}
                  {draftModeAvailable && onVideoDraftModeChange ? (
                    <div className="flex items-start justify-between gap-3 rounded-xl bg-muted/45 px-3 py-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-semibold">
                          {t("seedanceDraft.toggle")}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {t("seedanceDraft.toggleHint")}
                        </p>
                      </div>
                      <Switch
                        checked={draftModeOn}
                        disabled={isReadOnly}
                        aria-label={t("seedanceDraft.toggle")}
                        onCheckedChange={(checked) =>
                          onVideoDraftModeChange(checked, { source: "user" })
                        }
                      />
                    </div>
                  ) : null}
                  {selectableVideoResolutions?.length &&
                    onVideoResolutionChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.resolution")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(
                                selectableVideoResolutions.length,
                                1,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {selectableVideoResolutions.map((r) => {
                              const lockedByDraft =
                                draftModeOn &&
                                r.value !== SEEDANCE_DRAFT_RESOLUTION;
                              return (
                                <button
                                  key={r.value}
                                  type="button"
                                  disabled={lockedByDraft}
                                  title={
                                    lockedByDraft
                                      ? t("seedanceDraft.lockedResolution")
                                      : undefined
                                  }
                                  className={cn(
                                    "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                    videoResolution === r.value
                                      ? "bg-accent text-accent-foreground"
                                      : "text-muted-foreground hover:bg-muted",
                                  )}
                                  onClick={() =>
                                    onVideoResolutionChange(r.value, {
                                      source: "user",
                                    })
                                  }
                                >
                                  {r.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  {videoEditMode ? (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-muted-foreground">
                        {t("ops.duration")}
                      </div>
                      <p className="rounded-xl bg-muted/45 px-3 py-2 text-center text-xs font-medium text-muted-foreground">
                        {t("ops.followVideo")}
                      </p>
                    </div>
                  ) : currentProvider.supportedVideoDurations?.length &&
                    onVideoDurationChange ? (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-muted-foreground">
                        {t("ops.duration")}
                      </div>
                      {videoExtendMode ? (
                        <button
                          type="button"
                          aria-pressed={videoDuration === -1}
                          className={cn(
                            "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                            videoDuration === -1
                              ? "bg-accent text-accent-foreground"
                              : "bg-muted/45 text-muted-foreground hover:bg-muted",
                          )}
                          onClick={() =>
                            onVideoDurationChange(-1, { source: "user" })
                          }
                        >
                          {t("ops.smartDuration")}
                        </button>
                      ) : null}
                      {videoDurationSelectorLayout === "scroll" ? (
                        <HorizontalChipScroller
                          activeKey={
                            videoDuration != null
                              ? String(videoDuration)
                              : undefined
                          }
                        >
                          {currentProvider.supportedVideoDurations.map((d) => {
                            const disabled =
                              isWan30VideoProvider(provider) &&
                              (predecessorVideosDuration ?? 0) > 0 &&
                              isWan30OutputDurationDisabled(
                                d.value,
                                predecessorVideosDuration ?? 0,
                              );
                            return (
                              <button
                                key={d.value}
                                type="button"
                                data-chip-key={String(d.value)}
                                disabled={disabled}
                                aria-pressed={videoDuration === d.value}
                                className={cn(
                                  horizontalChipClassName,
                                  videoDuration === d.value
                                    ? "bg-accent text-accent-foreground"
                                    : "text-muted-foreground hover:bg-muted",
                                  disabled && "cursor-not-allowed opacity-50",
                                )}
                                onClick={
                                  disabled
                                    ? undefined
                                    : () =>
                                        onVideoDurationChange(d.value, {
                                          source: "user",
                                        })
                                }
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </HorizontalChipScroller>
                      ) : (
                        <div className="relative overflow-hidden rounded-xl bg-muted/45 p-1">
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(
                                currentProvider.supportedVideoDurations.length,
                                1,
                              )}, minmax(0, 1fr))`,
                            }}
                          >
                            {currentProvider.supportedVideoDurations.map(
                              (d) => {
                                const disabled =
                                  isWan30VideoProvider(provider) &&
                                  (predecessorVideosDuration ?? 0) > 0 &&
                                  isWan30OutputDurationDisabled(
                                    d.value,
                                    predecessorVideosDuration ?? 0,
                                  );
                                return (
                                  <button
                                    key={d.value}
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={videoDuration === d.value}
                                    className={cn(
                                      "w-full min-w-0 rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                                      videoDuration === d.value
                                        ? "bg-accent text-accent-foreground"
                                        : "text-muted-foreground hover:bg-muted",
                                      disabled &&
                                        "cursor-not-allowed opacity-50",
                                    )}
                                    onClick={
                                      disabled
                                        ? undefined
                                        : () =>
                                            onVideoDurationChange(d.value, {
                                              source: "user",
                                            })
                                    }
                                  >
                                    {d.label}
                                  </button>
                                );
                              },
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (currentProvider as { omitDuration?: boolean })
                      ?.omitDuration || activeVideoSpec?.omitDuration ? (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-muted-foreground">
                        {t("ops.duration")}
                      </div>
                      <div className="rounded-lg border border-border/40 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                        按次一口价（固定规格，无需指定时长）
                      </div>
                    </div>
                  ) : null}
                  {currentProvider.supportedVideoOutputFormats?.length &&
                    onVideoOutputFormatChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.outputFormat")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <Tabs
                            value={
                              videoOutputFormat ||
                              resolveDefaultVideoOutputFormat(
                                currentProvider,
                              ) ||
                              currentProvider.supportedVideoOutputFormats[0]
                                .value
                            }
                            onValueChange={(value) =>
                              onVideoOutputFormatChange(value, {
                                source: "user",
                              })
                            }
                          >
                            <TabsList
                              className="grid h-auto w-full gap-1 bg-transparent p-0"
                              style={{
                                gridTemplateColumns: `repeat(${Math.max(
                                  currentProvider.supportedVideoOutputFormats
                                    .length,
                                  1,
                                )}, minmax(0, 1fr))`,
                              }}
                            >
                              {currentProvider.supportedVideoOutputFormats.map(
                                (item) => (
                                  <TabsTrigger
                                    key={item.value}
                                    value={item.value}
                                    className="rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                                  >
                                    {item.label}
                                  </TabsTrigger>
                                ),
                              )}
                            </TabsList>
                          </Tabs>
                        </div>
                      </div>
                    )}
                  {currentProvider.supportsVideoSoundToggle &&
                    onVideoHasSoundChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.generateAudio")}
                        </div>
                        <div className="rounded-xl bg-muted/45 p-1">
                          <Tabs
                            value={videoHasSound ? "on" : "off"}
                            onValueChange={(value) =>
                              onVideoHasSoundChange(value === "on")
                            }
                          >
                            <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-transparent p-0">
                              <TabsTrigger
                                value="on"
                                className="rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                              >
                                {t("ops.on")}
                              </TabsTrigger>
                              <TabsTrigger
                                value="off"
                                className="rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-muted data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
                              >
                                {t("ops.off")}
                              </TabsTrigger>
                            </TabsList>
                          </Tabs>
                        </div>
                      </div>
                    )}
                </div>
              </PopoverContent>
            </Popover>
          )}

          {/* 音频：语气（与视频设置区同款 Popover） */}
          {showAudioGenreSettingsPopover && currentProvider && (
            <Popover
              open={settingsPopoverOpen}
              onOpenChange={(open) => {
                setSettingsPopoverOpen(open);
                if (open) setOpenMenu(null);
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 shrink-0 justify-between gap-1 p-2! text-xs sm:min-w-28"
                  title={
                    currentProvider.supportedAudioGenres?.find(
                      (g) => g.value === audioGenre,
                    )?.label || t("ops.tone")
                  }
                >
                  <span className="flex flex-nowrap items-center gap-1 text-left">
                    <Settings2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    <span className="shrink-0 whitespace-nowrap">
                      {t("ops.tone")}
                    </span>
                    <span className="shrink-0 text-muted-foreground">·</span>
                    <span className="shrink-0 whitespace-nowrap">
                      {currentProvider.supportedAudioGenres?.find(
                        (g) => g.value === audioGenre,
                      )?.label || t("ops.choose")}
                    </span>
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                container={expanded ? undefined : portalContainer}
                align="center"
                side="top"
                sideOffset={8}
                onWheel={handleExpandedFloatingWheel}
                className="w-96 max-h-[min(32rem,calc(100vh-6rem))] overflow-y-auto overscroll-y-contain rounded-2xl p-4 nodrag nowheel nopan prevent-zoom"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-muted-foreground">
                      {t("ops.tone")}
                    </div>
                    <div className="rounded-xl bg-muted/45 p-1">
                      <div
                        className="grid gap-1"
                        style={{
                          gridTemplateColumns: `repeat(${Math.max(
                            currentProvider.supportedAudioGenres?.length ?? 1,
                            1,
                          )}, minmax(0, 1fr))`,
                        }}
                      >
                        {currentProvider.supportedAudioGenres?.map((g) => (
                          <button
                            key={g.value}
                            type="button"
                            title={g.description}
                            className={cn(
                              "w-full rounded-lg px-2 py-2 text-center text-xs font-medium transition-colors",
                              audioGenre === g.value
                                ? "bg-accent text-accent-foreground"
                                : "text-muted-foreground hover:bg-muted",
                            )}
                            onClick={() => onAudioGenreChange?.(g.value)}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  {audioGenre === "1" &&
                    audioEmotionExt &&
                    onAudioEmotionExtChange && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-semibold text-muted-foreground">
                          {t("ops.toneStrength")}
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                          {LIP_VOICE_EMOTION_SLIDERS.map(({ key }) => {
                            const v01 = Math.min(
                              1,
                              Math.max(0, audioEmotionExt[key]),
                            );
                            const stepSnap = Math.round(v01 * 10) / 10;
                            return (
                              <div key={key} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-foreground">
                                    {t(`ops.emotion.${key}`)}
                                  </span>
                                  <span className="shrink-0 tabular-nums text-white">
                                    {stepSnap.toFixed(1)}
                                  </span>
                                </div>
                                <Slider
                                  min={0}
                                  max={1}
                                  step={0.1}
                                  value={[stepSnap]}
                                  onValueChange={(arr) => {
                                    const n = arr[0] ?? 0;
                                    const snapped =
                                      Math.round(
                                        Math.min(1, Math.max(0, n)) * 10,
                                      ) / 10;
                                    onAudioEmotionExtChange({
                                      ...audioEmotionExt,
                                      [key]: snapped,
                                    });
                                  }}
                                  className="w-full"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </div>
              </PopoverContent>
            </Popover>
          )}

          {/* 音色选择：文生音频；indextts2.4 声音克隆；百度对口型 P 无参考音频时用口播+TTS 音色 */}
          {currentProvider?.supportedVoices &&
            onVoiceChange &&
            (audioMode === "text-to-audio" ||
              provider === "indextts2.4" ||
              (provider === "baidu-lipsync-p" &&
                videoMode === "video-to-video" &&
                (predecessorMedia?.audios?.length ?? 0) === 0)) && (
              <DropdownMenu
                open={openMenu === "voice"}
                onOpenChange={(open) => {
                  setOpenMenu(open ? "voice" : null);
                  if (open) setSettingsPopoverOpen(false);
                }}
              >
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="h-8 justify-between min-w-25 p-2! text-xs"
                  >
                    <span className="truncate">
                      {currentProvider.supportedVoices.find(
                        (v) => v.value === voice,
                      )?.label || t("ops.voice")}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-2" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="min-w-52 w-max max-w-80 max-h-96 overflow-x-hidden overflow-y-auto"
                >
                  {currentProvider.supportedVoices.map((v) => (
                    <DropdownMenuItem
                      key={v.value}
                      onClick={() => onVoiceChange(v.value)}
                      className={`whitespace-nowrap ${voice === v.value ? "bg-accent" : ""}`}
                    >
                      {v.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          {toolbarCaption ? (
            <span className="min-w-0 flex-1 text-left text-xs font-medium text-muted-foreground truncate pr-1">
              {toolbarCaption}
            </span>
          ) : null}
        </div>
        <FlowSubmitPill
          loading={loading}
          disabled={!canSubmitForm || generateDisabled}
          onSubmit={handleSubmitGenerate}
          submitTitle={
            isDraftFinal
              ? t("ops.send")
              : promptOptimize?.loading
                ? t("ops.optimizing")
                : predecessorInfo && predecessorInfo.hasUnfinished
                  ? t("ops.predecessorBusy")
                  : t("ops.send")
          }
        />
      </div>

      {/* 前置节点状态提示 */}
      {!isDraftFinal && predecessorInfo?.hasUnfinished && (
        <div className="text-xs flex items-center gap-2">
          <span className="text-yellow-600">⚠️ {t("ops.predecessorBusy")}</span>
        </div>
      )}
    </div>
  );

  useEffect(() => {
    if (!atMenuOpen) return;
    const handler = () => refreshAtMenuRect();
    window.addEventListener("resize", handler);
    // capture=true 可捕捉任意滚动容器，保证菜单紧跟光标
    window.addEventListener("scroll", handler, true);
    return () => {
      window.removeEventListener("resize", handler);
      window.removeEventListener("scroll", handler, true);
    };
  }, [atMenuOpen, refreshAtMenuRect]);

  useEffect(() => {
    if (!atMenuOpen) return;
    let rafId = 0;
    let cancelled = false;

    // 画布平移/缩放通常通过 transform 实现，不会触发 scroll/resize；
    // 菜单打开期间按帧刷新 caret rect，保证 portal 浮层持续贴住 @ 光标。
    const tick = () => {
      if (cancelled) return;
      refreshAtMenuRect();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [atMenuOpen, refreshAtMenuRect]);

  const atMenuPosition = useMemo(() => {
    const rect = atMenuRect;
    if (!rect) return null;
    const menuWidth = AT_MENTION_MENU_WIDTH;
    const margin = 8;
    const headerReserved = 44;
    const minListHeight = 120;
    const maxListHeight = 260;
    const gap = 4;

    if (typeof window === "undefined") {
      return {
        top: rect.bottom + gap,
        left: rect.left,
        cssPosition: "fixed" as const,
        transform: undefined as string | undefined,
        listMaxHeight: maxListHeight,
      };
    }

    // @ 弹窗统一使用 viewport 坐标（fixed + body portal）：
    // 避免画布 transform(scale/translate) 造成容器坐标系偏移。
    const boundsW = window.innerWidth;
    const boundsH = window.innerHeight;
    const baseLeft = rect.left;
    const baseTop = rect.top;
    const baseBottom = rect.bottom;

    const left = Math.min(
      Math.max(baseLeft, margin),
      Math.max(margin, boundsW - menuWidth - margin),
    );

    const belowTop = baseBottom + gap;
    const spaceBelow = boundsH - belowTop - margin;
    const spaceAbove = baseTop - gap - margin;

    // 下方空间不足时才上翻；并且上方空间需要更充足
    const showAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
    const available = showAbove ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.max(
      minListHeight,
      Math.min(maxListHeight, Math.floor(available - headerReserved)),
    );

    if (showAbove) {
      return {
        top: Math.max(margin, baseTop - gap),
        left,
        cssPosition: "fixed" as const,
        transform: "translateY(-100%)",
        listMaxHeight,
      };
    }

    return {
      top: belowTop,
      left,
      cssPosition: "fixed" as const,
      transform: undefined as string | undefined,
      listMaxHeight,
    };
  }, [atMenuRect]);

  // @ 提及菜单：固定定位 portal，贴着光标位置弹出
  const atMenuPopup =
    enableAtMenu && atMenuOpen && atMenuPosition
      ? createPortal(
          <div
            data-at-menu-popup
            style={{
              position: atMenuPosition.cssPosition,
              top: atMenuPosition.top,
              left: atMenuPosition.left,
              transform: atMenuPosition.transform,
              zIndex: 9999,
              width: AT_MENTION_MENU_WIDTH,
              // Radix 模态 Dialog 会把 body 的 pointer-events 设为 none；
              // @ 菜单直接 portal 到 body，需显式恢复，否则可见但不可点击。
              pointerEvents: "auto",
            }}
            className="bg-popover border border-border rounded-lg shadow-lg p-1 nowheel nopan prevent-zoom"
            onMouseDown={(e) => e.preventDefault()} // 防止编辑器失焦
          >
            <p className="text-xs text-muted-foreground px-2 py-1.5 font-medium">
              {t("ops.connectedNodes")}
              {atQuery ? t("ops.querySuffix", { query: atQuery }) : ""}
            </p>
            {filteredAtMenuSources.length === 0 ? (
              <p className="text-xs text-muted-foreground px-2 py-2">
                {atMenuSources.length === 0
                  ? t("ops.noNodes")
                  : t("ops.noMatch")}
              </p>
            ) : (
              <div
                // expanded Dialog 的 react-remove-scroll 会拦掉 body portal 上的原生 wheel，
                // 需与 Slash/属性浮层一样手动转发到本列表 scrollTop。
                className="space-y-0.5 overflow-y-auto overscroll-y-contain nowheel nopan"
                style={{ maxHeight: atMenuPosition.listMaxHeight }}
                onWheel={handleExpandedFloatingWheel}
              >
                {filteredAtMenuSources.map((src, i) => (
                  <button
                    key={`${src.url}-${i}`}
                    type="button"
                    className={`flex w-full items-center gap-2.5 text-left px-2 py-2 rounded-sm ${
                      i === atSelectedIndex ? "bg-accent" : "hover:bg-muted/60"
                    }`}
                    onMouseEnter={() => setAtSelectedIndex(i)}
                    onClick={() => {
                      // 原子性删除 @ 并插入 chip（Suggestion command 内已 focus）
                      atRemoveTriggerRef.current?.(src);
                      atRemoveTriggerRef.current = null;
                      setAtMenuOpen(false);
                      setAtSelectedIndex(0);
                      setAtQuery("");
                    }}
                  >
                    {/* 缩略图 */}
                    {src.type === "image" && src.url && (
                      <img
                        src={src.url}
                        alt=""
                        className="h-8 w-8 rounded object-cover shrink-0"
                      />
                    )}
                    {src.type === "video" && src.url && (
                      <video
                        src={src.url}
                        className="h-8 w-8 rounded object-cover shrink-0"
                        muted
                        playsInline
                        preload="metadata"
                      />
                    )}
                    {src.type === "audio" && <AudioWaveformThumb size={32} />}
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {src.displayLabel || src.label}
                    </span>
                    <span className="ml-2 flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <span>{atMentionSerialLabel(src.label)}</span>
                      {src.type === "image" ? (
                        <ImageIcon className="h-3.5 w-3.5" />
                      ) : null}
                      {src.type === "video" ? (
                        <Video className="h-3.5 w-3.5" />
                      ) : null}
                      {src.type === "audio" ? (
                        <Music2 className="h-3.5 w-3.5" />
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  // Slash 菜单 PopoverContent：inline 与 expanded 共用同一份提示词库列表。
  // zIndex 1210 高于 inline Card(1200) 与 Dialog 默认层(50)，两种模式下都可见可点。
  // - inline：container=Card，写死 absolute/bottom:100% 配合 data-popover-strategy-absolute，菜单在 Card 上方。
  // - expanded：不传 container（默认 portal 到 body + fixed popper），用 Radix 默认碰撞处理，
  //   side="bottom" 向下展开避开弹窗顶部，避免写死的 absolute 与 fixed wrapper 叠加导致定位到视口外。
  const slashMenuContent = enableSlashMenu ? (
    <PopoverContent
      container={expanded ? undefined : portalContainer}
      side={expanded ? "bottom" : "top"}
      align={expanded ? "center" : "start"}
      sideOffset={8}
      className={
        expanded
          ? "flex w-max min-h-0 flex-col overflow-hidden p-0 nowheel nopan prevent-zoom"
          : "slash-menu-popover-content flex w-max min-h-0 flex-col overflow-hidden p-0 nowheel nopan prevent-zoom"
      }
      style={
        expanded
          ? {
              zIndex: 1210,
              maxHeight:
                "min(24rem, var(--radix-popover-content-available-height, 70vh))",
            }
          : {
              position: "absolute",
              bottom: "100%",
              left: "50%",
              marginBottom: 8,
              transform: "translateX(-50%)",
              zIndex: 1210,
              maxHeight:
                "min(24rem, var(--radix-popover-content-available-height, 70vh))",
            }
      }
      onOpenAutoFocus={(e) => e.preventDefault()}
    >
      <PromptLibrarySlashMenu
        ref={slashMenuRef}
        query={slashQuery}
        onSelect={insertSlashPrompt}
        onBrowseAll={browseLibraryFromSlash}
        onListWheel={handleExpandedFloatingWheel}
      />
    </PopoverContent>
  ) : null;

  // ── Expanded 模态外壳 ────────────────────────────────────────────────
  // 任意时刻只渲染 inline 或 expanded 之一，保证单实例 PromptEditor 与内部状态。
  if (expanded) {
    return (
      <>
        <Dialog
          open={expanded}
          onOpenChange={(o) => {
            // 关闭请求（遮罩点击 / Dialog 自身 dismiss）统一走 switchPresentationMode。
            // ESC 路径由 onEscapeKeyDown 拦截处理（有浮层时 preventDefault + 主动关浮层），
            // 无浮层时放行 ESC，Radix Dialog 触发 onOpenChange(false) 关闭。
            if (!o) switchPresentationMode(false);
          }}
        >
          <DialogContent
            ref={dialogContentRef}
            hideCloseButton
            onInteractOutside={handleDialogInteractOutside}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            className={cn(
              "flex max-h-[90vh] w-[95vw] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:w-[90vw]",
              // 展开模式下禁用 transition：基础 DialogContent 带有 duration-200 且未指定 transition-property，
              // 故默认为 `transition: all 200ms`。首次拖拽时 dialogSize 从 null→有值，computed width 由
              // w-[95vw](~1759px) 切换到显式 px，max-width 同步 snap 到 none 解除封顶，width 在 200ms 内
              // 从 ~1759 过渡到目标值，视觉上“先变宽再收缩”。关闭 transition 让尺寸即时跟随鼠标；
              // 弹窗开/关使用 CSS animation（animate-in/out），不受 transition-none 影响。
              expanded && "transition-none",
            )}
            style={
              expanded
                ? dialogSize
                  ? {
                      width: dialogSize.width,
                      height: dialogSize.height,
                      // 宽度取消类里 max-w 封顶；高度仍受 90vh 上限约束。
                      maxWidth: "none",
                      maxHeight: `${DIALOG_MAX_H_VH_RATIO * 100}vh`,
                      // 最小宽度兜底：未拖拽时也保证工具栏完整展示（min-width 优先于 max-width）。
                      minWidth: dialogMinW,
                    }
                  : {
                      // 默认（未拖拽）：用 minWidth 撑开到工具栏自然宽度，覆盖 max-w-4xl 收窄。
                      minWidth: dialogMinW,
                      // 固定默认高度（与内容无关）：空文本也保持该高度；长文在编辑器内滚动。
                      // 兜底用 getDialogDefaultHeightPx，避免 ready 前首帧仍按内容塌缩。
                      height:
                        dialogDefaultHReady && dialogDefaultH != null
                          ? dialogDefaultH
                          : getDialogDefaultHeightPx(),
                      maxHeight: `${DIALOG_MAX_H_VH_RATIO * 100}vh`,
                    }
                : undefined
            }
          >
            <DialogTitle className="sr-only">{t("ops.panelTitle")}</DialogTitle>
            <DialogDescription className="sr-only">
              {t("ops.panelDescription")}
            </DialogDescription>
            <Popover
              open={slashMenuOpen}
              onOpenChange={(open) => {
                setSlashMenuOpen(open);
                if (!open) removeTriggerRef.current = null;
              }}
            >
              <PopoverAnchor asChild>
                <div
                  ref={cardContainerRef}
                  className="relative flex flex-1 min-h-0 flex-col overflow-y-auto p-3 nodrag nopan"
                  style={
                    dialogSize ? { maxHeight: "none" } : { maxHeight: "90vh" }
                  }
                >
                  {cardContent}
                </div>
              </PopoverAnchor>
              {slashMenuContent}
            </Popover>
            {/* 右下角拖拽改宽高手柄：仅 expanded 弹窗内可见 */}
            <div
              aria-label={t("ops.resize")}
              tabIndex={0}
              onPointerDown={handleDialogResizePointerDown}
              onPointerMove={handleDialogResizePointerMove}
              onPointerUp={handleDialogResizePointerUp}
              onKeyDown={handleDialogResizeKeyDown}
              className="absolute bottom-0 right-0 z-30 flex size-4 cursor-nwse-resize items-center justify-center nodrag nopan nowheel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ touchAction: "none" }}
            >
              <ResizeHandleIcon
                aria-hidden
                className="text-muted-foreground/60"
              />
            </div>
          </DialogContent>
        </Dialog>
        {atMenuPopup}
      </>
    );
  }

  // ── Inline 外壳：enableSlashMenu 时用 Popover 包裹 Card 作为 slash 菜单 anchor
  if (enableSlashMenu) {
    return (
      <>
        <div className={cardPositionClassName} style={cardPositionStyle}>
          <Popover
            open={slashMenuOpen}
            onOpenChange={(open) => {
              setSlashMenuOpen(open);
              if (!open) removeTriggerRef.current = null;
            }}
          >
            <PopoverAnchor asChild>
              <Card
                ref={cardContainerRef}
                data-popover-strategy-absolute
                className={cardClassName}
              >
                {cardContent}
              </Card>
            </PopoverAnchor>
            {slashMenuContent}
          </Popover>
        </div>
        {atMenuPopup}
      </>
    );
  }

  return (
    <>
      <div className={cardPositionClassName} style={cardPositionStyle}>
        <Card ref={cardContainerRef} className={cardClassName}>
          {cardContent}
        </Card>
      </div>
      {atMenuPopup}
    </>
  );
}
