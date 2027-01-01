import { usePromptDraft } from "@canvas/hooks/flow/usePromptDraft";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useMemo, useEffect, useLayoutEffect, useState, useRef, memo, useCallback } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import {
  NodeOperationPanel,
  type NodeOperationGenerateParams,
  type NodeConfigChangeMeta,
} from "@canvas/components/flow/NodeOperationPanel";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { parseSelection } from "@/lib/model-catalog";
import { specForVideoModel, rulesFor, modesFor, videoConstraintError } from "@/lib/video-models";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateVideo } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { resolveSlashImagePresetIdFromLabel } from "@canvas/lib/flow/slash-image-presets";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useRegisterGroupRunDraft } from "@canvas/hooks/flow/useRegisterGroupRunDraft";
import { outcomeFromGenerateError } from "@canvas/lib/flow/groupRunLiveDraft";
import { estimateNodeFromSnapshot } from "@canvas/lib/flow/groupRunSubmit";
import { requireFlushBeforeBind } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { dispatchGenerationTaskBind } from "@canvas/lib/flow/toCanvasCommands";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { GENERATION_RESULT_LIMIT, isGenerationResultLimitReached } from "@canvas/lib/flow/generationResultLimit";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import {
  expandedMediaIdentity,
  loadDetachedResultPrompt,
  withoutExpandedMediaObject,
} from "@canvas/lib/flow/detachedResultPrompt";
import { getNodePrimaryMediaKind } from "@canvas/lib/flow/nodeCapabilities";
import { videoNodeToolbarLayout } from "@canvas/lib/flow/videoNodeToolbar";
import { videoModeReferenceCaps } from "@canvas/lib/flow/referencePick";
import { useVideoReferenceCapsStore } from "@canvas/stores/videoReferenceCapsStore";
import {
  buildPredecessorNodeOrderData,
  processPredecessorData,
} from "@canvas/lib/predecessor.utils";
import {
  applyProviderMediaUris,
  type SeedanceAssetUriMaps,
} from "@canvas/lib/flow/seedanceChannel";
import { formatPromptForAI } from "@canvas/lib/utils";
import { isWan30VideoProvider } from "@canvas/lib/flow/wan30VideoLimits";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeResultCountBadge } from "@canvas/components/flow/NodeResultCountBadge";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { useExpandedMediaPresence } from "@canvas/hooks/flow/useExpandedMediaPresence";
import {
  expandedBottomClearanceStyle,
  getExpandedResultFrameStyle,
} from "@canvas/lib/flow/expandedResultLayout";
import { usePersistNodeOperationDraft, useNodeOperationDraftOmitKeys } from "@canvas/hooks/flow/node/usePersistNodeOperationDraft";
import { useCommonNodeTools } from "@canvas/hooks/useCommonNodeTools";
import { useFillMissingVideoDurations } from "@canvas/hooks/flow/node/useFillMissingVideoDurations";
import { usePreviewTools } from "@canvas/hooks/usePreviewTools";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { toast } from "sonner";
import {
  NODE_DEFAULT_WIDTH,
  NODE_DEFAULT_HEIGHT,
  WHITECLOUD_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_20_FAST_PROVIDER_ID,
  JIMENG_SEEDANCE_20_MINI_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_20_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  isSeedance25Provider,
  getNodeTypeDefaultName,
} from "@canvas/lib/flow/constants";
import { isPaymentUnlockGatedProviderBlocked } from "@canvas/lib/flow/paymentUnlockGate";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import {
  calculateNodeDimensionsByAspectRatio,
  failedGenerationNodePatch,
} from "@canvas/lib/flow/node-utils";
import { filterVideoAspectRatiosForProvider } from "@canvas/lib/videoAspectRatioFilters";
import {
  isVideoEditMode,
  isVideoExtendMode,
  isVideoModeCompatible,
  pickCompatibleVideoMode,
  videoExtendPromptHasDirection,
  resolveConnectedVideoInputCounts,
  resolveVideoInputCounts,
  resolveVideoRequestSettings,
} from "@canvas/lib/videoModeBehavior";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { ViewportMediaGate } from "@canvas/components/flow/ViewportMediaGate";
import { ArrowUpRight, Check, SquarePlay } from "lucide-react";
import { NodeEmptyIcon } from "@canvas/components/flow/NodeEmptyIcon";
import { useNodeGenerationState } from "@canvas/hooks/flow/node/useNodeGenerationState";
import { useNodeGenerateLoading } from "@canvas/hooks/flow/node/useNodeGenerateLoading";
import {
  getLastNodeConfig,
  pickInheritedProviderId,
  resolveDefaultVideoDuration,
  resolveDefaultVideoResolution,
  resolveDefaultVideoOutputFormat,
  resolveSelectedVideoOutputFormat,
  resolveInheritedVideoConfig,
  saveLastNodeConfig,
  type VideoNodeConfig,
} from "@canvas/lib/flow/nodeConfigDefaults";
import { useFlowAddNodeFromContext, withToolCause, withToolCauseEdge } from "@canvas/hooks/flow/useFlowAddNode";
import { createUpdateSingleNode } from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useAvSeparateTools } from "@canvas/hooks/flow/node/useAvSeparateTools";
import { useVideoFrameCapture } from "@canvas/hooks/flow/node/useVideoFrameCapture";
import { useSubtitleEraseTools } from "@canvas/hooks/flow/node/useSubtitleEraseTools";
import { useVideoClipTools } from "@canvas/hooks/flow/node/useVideoClipTools";
import { useVideoEnhanceTools } from "@canvas/hooks/flow/node/useVideoEnhanceTools";
import { useVideoInterpolationTools } from "@canvas/hooks/flow/node/useVideoInterpolationTools";
import { useSeedancePromptOptimize } from "@canvas/hooks/flow/node/useSeedancePromptOptimize";
import { buildSeedancePromptOptimizeMentionLabels } from "@canvas/lib/flow/seedance25PromptOptimize";
import { SubtitleEraseOverlay } from "@canvas/components/flow/SubtitleEraseOverlay";
import { SubtitleEraseToolbar } from "@canvas/components/flow/SubtitleEraseToolbar";
import { VideoClipPanel } from "@canvas/components/flow/VideoClipPanel";
import { useColorLutTools } from "@canvas/hooks/flow/node/useColorLutTools";
import { ColorLutToolPanel } from "@canvas/components/flow/color-lut/ColorLutToolPanel";
import { ColorLutPreviewOverlay } from "@canvas/components/flow/color-lut/ColorLutPreviewOverlay";
import { VideoClipPreviewControls } from "@canvas/components/flow/VideoClipPreviewControls";
import { VideoEnhancePanel } from "@canvas/components/flow/VideoEnhancePanel";
import { VideoInterpolationPanel } from "@canvas/components/flow/VideoInterpolationPanel";
import {
  resolveSubtitleEraseNodeChrome,
  shouldExitSubtitleEraseOnEscape,
} from "@canvas/lib/flow/subtitleErase";
import {
  isVideoClipRangeValid,
  isVideoClipWebCodecsSupported,
  resolveVideoClipNodeChrome,
} from "@canvas/lib/flow/videoClip";
import { VideoFrameCaptureMenu } from "@canvas/components/flow/VideoFrameCaptureMenu";
import { usePaymentUnlock } from "@canvas/hooks/api/useCredits";
import {
  SEEDANCE_DRAFT_RESOLUTION,
  isDraftModeAvailable,
  pickDraftActionMedia,
  readSeedanceDraftFinalData,
  resolveDraftFinalAction,
  resolveDraftModeResolution,
} from "@canvas/lib/flow/seedanceDraft";
import { SeedanceDraftBadge } from "@canvas/components/flow/SeedanceDraftBadge";
import { DraftFinalConfirmDialog } from "@canvas/components/flow/DraftFinalConfirmDialog";
import { useSeedanceDraftFinal } from "@canvas/hooks/flow/node/useSeedanceDraftFinal";

/** MiniMax H3 / Seedance 2.0 / 2.5：官方参考音视频单段下限 / 总时长上限（秒），与后端一致 */
const REF_MEDIA_CLIP_MIN_SECONDS = 2;
const VIDEO_EDIT_CLIP_MIN_SECONDS = 4;
const REF_MEDIA_TOTAL_MAX_SECONDS: Record<string, number> = {
  "minimax-h3": 15,
  [JIMENG_SEEDANCE_20_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_20_FAST_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_20_MINI_PROVIDER_ID]: 15,
  [DAWNLOAD_SEEDANCE_20_PROVIDER_ID]: 15,
  [DAWNLOAD_SEEDANCE_25_PROVIDER_ID]: 30,
  [DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID]: 30,
  [WHITECLOUD_SEEDANCE_20_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_25_PROVIDER_ID]: 30,
  [JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID]: 30,
};

export const VideoNode = memo(function VideoNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const {
    updateNode,
    projectId,
    isReadOnly,
    dispatchCommand,
    flushCommands,
    groupRuns,
  } = useFlowContext();
  const slashPresetId =
    typeof data?.slashPresetId === "string" ? data.slashPresetId : "";
  const slashTagLabel =
    typeof data?.slashTagLabel === "string" ? data.slashTagLabel : "";

  useEffect(() => {
    if (slashPresetId.trim() !== "") return;
    const resolved = resolveSlashImagePresetIdFromLabel(slashTagLabel);
    if (!resolved) return;
    updateNode(id, { slashPresetId: resolved }, { skipHistory: true });
  }, [id, slashPresetId, slashTagLabel, updateNode]);
  const {
    getEdges,
    getNodes,
    setNodes,
    setEdges,
    deleteElements,
    getInternalNode,
    getZoom,
    setCenter,
  } = useReactFlow();
  const seedanceDraftFinal = useMemo(() => readSeedanceDraftFinalData(data), [data]);
  /** 正片节点的模型、模式沿用样片，不参与按前置 / 付费门控的自动切换 */
  const isDraftFinalNode = seedanceDraftFinal != null;
  const { providers: availableProviders } = useProvidersByType("video");

  // 节点加载时懒迁移：补全老数据中缺少 duration 的视频条目
  useFillMissingVideoDurations(
    data?.result as string | undefined,
    id,
    updateNode,
  );
  const generateVideoMutation = useCanvasGenerateVideo();
  const { addNode, addNodeAfter, addNodeWithEdge } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const toolAddNodeWithEdge = withToolCauseEdge(addNodeWithEdge);
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);
  const detachedNodeGap = 220;

  // ✅ 使用本地状态存储编辑中的数据（不自动保存）
  const [localPrompt, setLocalPrompt, promptRevision] = usePromptDraft(data?.prompt);
  const [promptSyncToken, setPromptSyncToken] = useState<number | undefined>(
    undefined,
  );
  const { optimize: optimizePrompt, isOptimizing } =
    useSeedancePromptOptimize({
      onApply: (nextPrompt) => {
        setLocalPrompt(nextPrompt);
        setPromptSyncToken((token) => (token ?? 0) + 1);
        updateNode(id, { prompt: nextPrompt });
      },
    });
  const [localProvider, setLocalProvider] = useState(
    (data?.provider as string) || "",
  );
  const [localVideoAspectRatio, setLocalVideoAspectRatio] = useState(
    (data?.videoAspectRatio as string) || "",
  );
  const [localVideoDuration, setLocalVideoDuration] = useState(
    (data?.videoDuration as number) || 0,
  );
  const [localVideoResolution, setLocalVideoResolution] = useState(
    (data?.videoResolution as string) || "",
  );
  const providers = useMemo(() => availableProviders.map(item=>{
    if(item.id!==localProvider) return item;
    const selected=parseSelection(item.id);
    if(!selected) return item;
    const spec=specForVideoModel(selected.modelId,selected.channelId);
    const rule=rulesFor(spec,localVideoResolution);
    return {
      ...item,
      omitDuration: spec.omitDuration,
      isResolutionLocked: spec.isResolutionLocked,
      supportedVideoModes: modesFor(spec,localVideoResolution),
      supportedVideoDurations: spec.omitDuration
        ? []
        : rule.durations.map(value=>({value,label:value+" 秒"})),
      defaultVideoDuration: rule.durations.includes(spec.defaultDuration)?spec.defaultDuration:rule.durations[0],
      supportsVideoSoundToggle: rule.sound,
    };
  }),[availableProviders,localProvider,localVideoResolution]);
  const [localVideoMode, setLocalVideoMode] = useState(
    (data?.videoMode as string) || "",
  );
  const [localVideoHasSound, setLocalVideoHasSound] = useState(
    (data?.hasSound as boolean) === true,
  );
  const [localOutputFormat, setLocalOutputFormat] = useState(
    typeof data?.outputFormat === "string" ? data.outputFormat : "",
  );
  /** Seedance 2.5 样片开关；旧节点无该字段视为关闭 */
  const [localVideoDraftMode, setLocalVideoDraftMode] = useState(
    data?.videoDraftMode === true,
  );
  const [localVideoResolutionBeforeDraft, setLocalVideoResolutionBeforeDraft] =
    useState<string | null>(
      typeof data?.videoResolutionBeforeDraft === "string"
        ? data.videoResolutionBeforeDraft
        : null,
    );
  /** 百度对口型 P：无参考音频时用口播文案 + 音色；与请求体 lipSyncVoiceId 一致 */
  const [localLipSyncVoiceId, setLocalLipSyncVoiceId] = useState(() => {
    const raw = data?.lipSyncVoiceId;
    return typeof raw === "string" && raw.trim() ? raw.trim() : "Auto";
  });

  // 「上一次有效配置」候选（仅对新建空节点生效；providers 加载后再按 provider 校验应用）
  const [inheritedConfig] = useState(() => getLastNodeConfig("videoNode"));
  const [isFreshNode] = useState(
    () =>
      data?.inheritLastNodeConfig === true &&
      !data?.provider &&
      !data?.result &&
      (((data?.status as string) ?? "idle") === "idle"),
  );
  /** provider 无关字段（lipSyncVoiceId）只在首次种入一次 */
  const inheritedAppliedRef = useRef(false);
  const { omitKeys, markAuto, markUser } = useNodeOperationDraftOmitKeys();

  const lipSyncVoiceSyncKey = useMemo(
    () => String(data?.lipSyncVoiceId ?? ""),
    [data?.lipSyncVoiceId],
  );

  useEffect(() => {
    queueMicrotask(() => {
      const raw = data?.lipSyncVoiceId;
      setLocalLipSyncVoiceId(
        typeof raw === "string" && raw.trim() ? raw.trim() : "Auto",
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lipSyncVoiceSyncKey 已序列化 data.lipSyncVoiceId
  }, [id, lipSyncVoiceSyncKey]);

  // 当前模式配置（用于控制 UI 能力和前置媒体收集，需在 useNodeGenerationState 之前计算）
  const currentVideoModeConfig = useMemo(() => {
    const currentProvider = providers.find((p) => p.id === localProvider);
    return currentProvider?.supportedVideoModes?.find(
      (m) => m.value === localVideoMode,
    );
  }, [providers, localProvider, localVideoMode]);

  const referenceCaps = useMemo(
    () => videoModeReferenceCaps(currentVideoModeConfig),
    [currentVideoModeConfig],
  );

  useLayoutEffect(() => {
    useVideoReferenceCapsStore.getState().publish(id, referenceCaps);
  }, [id, referenceCaps]);

  const generationState = useNodeGenerationState({
    kind: "video",
    nodeId: id,
    prompt: localPrompt,
    videoMode: localVideoMode,
    data,
    getNodes,
    providerId: localProvider,
    supportsVideoReference: referenceCaps.video,
    supportsAudioReference: referenceCaps.audio,
  });

  const allInputs = generationState.allInputs;
  const completedInputs = generationState.completedInputs;
  const hasInputs = generationState.hasInputs;
  const hasUnfinishedInputs = generationState.hasUnfinished;
  const predecessorMedia = useMemo(() => {
    const media = processPredecessorData(completedInputs, {
      collectImages: true,
      collectVideos: true,
      collectAudios: true,
      getNodes,
      imageOrder: data?.predecessorImageOrder as string[] | undefined,
      videoOrder: data?.predecessorVideoOrder as string[] | undefined,
      audioOrder: data?.predecessorAudioOrder as string[] | undefined,
      imageNodeOrder: data?.predecessorImageNodeOrder as string[] | undefined,
      videoNodeOrder: data?.predecessorVideoNodeOrder as string[] | undefined,
      audioNodeOrder: data?.predecessorAudioNodeOrder as string[] | undefined,
    });
    return {
      images: media.images,
      videos: media.videos,
      audios: media.audios,
      imageNodeIds: media.imageNodeIds,
      videoNodeIds: media.videoNodeIds,
      audioNodeIds: media.audioNodeIds,
      videoDurations: media.videoDurations,
      audioDurations: media.audioDurations,
    };
  }, [
    completedInputs,
    data?.predecessorAudioOrder,
    data?.predecessorAudioNodeOrder,
    data?.predecessorImageOrder,
    data?.predecessorImageNodeOrder,
    data?.predecessorVideoOrder,
    data?.predecessorVideoNodeOrder,
    getNodes,
  ]);
  const completedVideoInputCounts = useMemo(
    () => resolveVideoInputCounts(predecessorMedia),
    [predecessorMedia],
  );
  const connectedVideoInputCounts = useMemo(() => {
    const nodesById = new Map(getNodes().map((node) => [node.id, node]));
    return resolveConnectedVideoInputCounts(allInputs, (nodeId) => {
      const node = nodesById.get(nodeId);
      return node ? getNodePrimaryMediaKind(node) : null;
    });
  }, [allInputs, getNodes]);
  const connectedImageCount = connectedVideoInputCounts.imageCount;
  const connectedVideoCount = connectedVideoInputCounts.videoCount;
  const canGenerate =
    isVideoEditMode(localVideoMode) || isVideoExtendMode(localVideoMode)
      ? predecessorMedia.videos.length > 0 &&
        currentVideoModeConfig !== undefined &&
        isVideoModeCompatible(currentVideoModeConfig, completedVideoInputCounts)
      : generationState.canGenerate;
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;

  const { data: paymentUnlock } = usePaymentUnlock();

  const lastAutoSelectionRef = useRef<string>("");
  /** 用户亲手选过、或新建时继承的模式。连线暂时不兼容时先藏起来，兼容后再恢复。 */
  const preferredVideoModeRef = useRef((data?.videoMode as string) || "");

  useEffect(() => {
    if (providers.length === 0 || isDraftFinalNode) return;

    const connectedAudioCount = connectedVideoInputCounts.audioCount;

    const currentProvider =
      providers.find((p) => p.id === localProvider) || providers[0];
    const preferredMode = preferredVideoModeRef.current;
    const preferredModeConfig = preferredMode
      ? currentProvider.supportedVideoModes?.find((m) => m.value === preferredMode)
      : undefined;
    if (
      preferredModeConfig &&
      isVideoModeCompatible(preferredModeConfig, connectedVideoInputCounts)
    ) {
      if (preferredMode !== localVideoMode) {
        queueMicrotask(() => {
          markAuto("videoMode");
          setLocalVideoMode(preferredMode);
        });
      }
      return;
    }

    const currentModeConfig = currentProvider.supportedVideoModes?.find(
      (m) => m.value === localVideoMode,
    );

    const isCurrentOk = currentModeConfig
      ? isVideoModeCompatible(currentModeConfig, connectedVideoInputCounts)
      : false;

    if (isCurrentOk) return;

    const findProviderForMode = (mode: string) =>
      providers.find((p) => {
        if (
          isPaymentUnlockGatedProviderBlocked(
            p.id,
            paymentUnlock?.unlockedByPayment,
          )
        ) {
          return false;
        }
        const config = p.supportedVideoModes?.find((m) => m.value === mode);
        return config
          ? isVideoModeCompatible(config, connectedVideoInputCounts)
          : false;
      });

    const targetMode = pickCompatibleVideoMode(
      currentProvider.supportedVideoModes ?? [],
      connectedVideoInputCounts,
    );

    if (targetMode) {
      const key = `${connectedImageCount}|${connectedVideoCount}|${connectedAudioCount}|${targetMode}|${localProvider}`;
      if (lastAutoSelectionRef.current !== key) {
        lastAutoSelectionRef.current = key;
      }
      queueMicrotask(() => {
        markAuto("videoMode");
        setLocalVideoMode(targetMode);
      });
      return;
    }

    // Never switch an explicitly chosen channel because a new reference is incompatible.
    if (localProvider) return;
    const providerForSameMode = findProviderForMode(localVideoMode);
    if (providerForSameMode && providerForSameMode.id !== localProvider) {
      const key = `${connectedImageCount}|${connectedVideoCount}|${connectedAudioCount}|${localVideoMode}|${providerForSameMode.id}`;
      if (lastAutoSelectionRef.current !== key) {
        lastAutoSelectionRef.current = key;
      }
      queueMicrotask(() => {
        markAuto("provider");
        setLocalProvider(providerForSameMode.id);
      });
      return;
    }

    // 有音频时优先候选支持音频的模式；否则按原有逻辑
    const modeCandidates =
      connectedVideoCount > 0
        ? (["video-to-video"] as const)
        : connectedAudioCount > 0
          ? (["multi-image-reference", "video-to-video"] as const)
          : connectedImageCount === 0
            ? (["text-to-video"] as const)
            : ([
                "image-to-video",
                "multi-image-reference",
                "text-to-video",
              ] as const);

    for (const mode of modeCandidates) {
      const provider = findProviderForMode(mode);
      if (!provider) continue;

      const key = `${connectedImageCount}|${connectedVideoCount}|${connectedAudioCount}|${mode}|${provider.id}`;
      if (lastAutoSelectionRef.current !== key) {
        lastAutoSelectionRef.current = key;
      }

      if (provider.id !== localProvider) {
        queueMicrotask(() => {
          markAuto("provider");
          setLocalProvider(provider.id);
        });
      }
      if (mode !== localVideoMode) {
        queueMicrotask(() => {
          markAuto("videoMode");
          setLocalVideoMode(mode);
        });
      }
      return;
    }
  }, [
    providers,
    connectedImageCount,
    connectedVideoCount,
    connectedVideoInputCounts,
    localProvider,
    localVideoMode,
    paymentUnlock?.unlockedByPayment,
    markAuto,
    isDraftFinalNode,
  ]);

  // ✅ localName: 优先使用 data.name（从数据库加载），如果用户正在编辑则使用本地状态
  const [localName, setLocalName] = useState((data?.name as string) || getNodeTypeDefaultName("videoNode"));
  const [isEditingName, setIsEditingName] = useState(false);

  // 当数据从数据库加载时，如果用户没有正在编辑，则更新 localName
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  // ✅ 从 data 读取生成相关的状态（这些由后端更新）
  const status = (data?.status as string) || "idle";
  const isGenerateLoading = useNodeGenerateLoading(
    generateVideoMutation.isPending,
    status,
  );
  const result = data?.result as string | undefined;

  // ✅ 从 result 解析视频对象数组（支持资产ID）
  const videoObjects = useMemo(() => parseMediaObjects(result), [result]);

  const videoUrls = useMemo(
    () => videoObjects.map((obj) => obj.url),
    [videoObjects],
  );
  const videoUrl = videoUrls.length > 0 ? videoUrls[0] : undefined;
  const videoCount = videoObjects.length;

  /** 样片有效期与正片按钮状态按分钟刷新；没有样片 / 正片结果时不起定时器 */
  const hasSeedanceDraftResults = videoObjects.some((obj) => obj.seedanceDraft);
  const [draftClockNow, setDraftClockNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasSeedanceDraftResults) return;
    const timer = window.setInterval(() => setDraftClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [hasSeedanceDraftResults]);
  const draftActionMedia = pickDraftActionMedia(videoObjects);
  const draftFinalAction = draftActionMedia
    ? resolveDraftFinalAction(draftActionMedia, draftClockNow, isReadOnly)
    : "hidden";

  // ✅ 展开状态：默认收起，只显示第一个视频
  const isExpanded =
    data?.isExpanded !== undefined ? (data.isExpanded as boolean) : false;
  const { mounted: extrasMounted, placed: extrasPlaced } =
    useExpandedMediaPresence(isExpanded);

  const subtitleEraseVideoRef = useRef<HTMLVideoElement | null>(null);
  const subtitleEraseContainerRef = useRef<HTMLDivElement | null>(null);
  const getSourceMediaSize = useCallback(() => {
    const video = subtitleEraseVideoRef.current;
    if (!video) return null;
    return { width: video.videoWidth, height: video.videoHeight };
  }, []);
  const subtitleErase = useSubtitleEraseTools({
    nodeId: id,
    nodeName: displayName,
    projectId,
    videoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
    getSourceMediaSize,
  });
  const videoEnhance = useVideoEnhanceTools({
    nodeId: id,
    nodeName: displayName,
    projectId,
    videoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
    getSourceMediaSize,
  });
  const videoInterpolation = useVideoInterpolationTools({
    nodeId: id,
    nodeName: displayName,
    projectId,
    videoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
    getSourceMediaSize,
  });
  const videoClip = useVideoClipTools({
    nodeId: id,
    nodeName: displayName,
    projectId,
    videoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });
  const colorLut = useColorLutTools({
    nodeId: id,
    kind: "video",
    selected: Boolean(selected),
    projectId,
    mediaObjects: videoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
    getSourceMediaSize,
  });
  const draftFinal = useSeedanceDraftFinal({
    nodeId: id,
    nodeName: displayName,
    projectId,
    prompt: localPrompt,
    providers,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });

  /** 正片节点：居中并选中来源样片节点 */
  const locateDraftSource = useCallback(() => {
    const sourceNodeId = seedanceDraftFinal?.sourceNodeId;
    const internal = sourceNodeId ? getInternalNode(sourceNodeId) : undefined;
    if (!sourceNodeId || !internal) {
      toast.error(t("seedanceDraft.final.sourceDeleted"));
      return;
    }
    const { x, y } = internal.internals.positionAbsolute;
    const width = internal.measured.width ?? NODE_DEFAULT_WIDTH;
    const height = internal.measured.height ?? 0;
    void setCenter(x + width / 2, y + height / 2, { zoom: getZoom(), duration: 300 });
    setNodes((nodes) =>
      nodes.map((node) => {
        const shouldSelect = node.id === sourceNodeId;
        return node.selected === shouldSelect ? node : { ...node, selected: shouldSelect };
      }),
    );
  }, [getInternalNode, getZoom, seedanceDraftFinal?.sourceNodeId, setCenter, setNodes, t]);
  const {
    isVideoClipMode,
    isSubmitting: isVideoClipSubmitting,
    isBusy: isVideoClipBusy,
    range: videoClipRange,
    playhead: videoClipPlayhead,
    isPlaying: isVideoClipPlaying,
    close: closeVideoClip,
    setPlayhead: setVideoClipPlayhead,
  } = videoClip;
  const avSeparate = useAvSeparateTools({
    nodeId: id,
    result,
    displayName,
    projectId,
    isReadOnly,
    selectedSingle: showSingle,
    addNodeWithEdge: toolAddNodeWithEdge,
    getNodes,
    getEdges,
    setNodes,
    setEdges,
  });
  const videoFrameCapture = useVideoFrameCapture({
    nodeId: id,
    videoUrl,
    sourceAssetIds: videoObjects
      .map((obj) => obj.assetId)
      .filter((assetId): assetId is string => !!assetId),
    projectId,
    videoRef: subtitleEraseVideoRef,
    addNodeAfter: toolAddNodeAfter,
  });
  const { isSubtitleEraseMode, close: closeSubtitleErase } = subtitleErase;
  const { isVideoEnhanceMode, close: closeVideoEnhance } = videoEnhance;
  const { isVideoInterpolationMode, close: closeVideoInterpolation } = videoInterpolation;
  const isToolMode = isSubtitleEraseMode || isVideoEnhanceMode || isVideoInterpolationMode;
  const isMediaToolMode = isToolMode || colorLut.isColorLutMode;
  const nodeChrome = isVideoClipMode
    ? resolveVideoClipNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo: videoObjects.length > 0,
        isVideoClipMode: true,
      })
    : resolveSubtitleEraseNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo: videoObjects.length > 0,
        isSubtitleEraseMode: isMediaToolMode,
      });

  // 与画笔/裁剪一致：取消选中即退出擦除/增强/插帧/剪辑面板（提交中只关面板，不断后台锁）
  useEffect(() => {
    if (selected) return;
    if (isSubtitleEraseMode) closeSubtitleErase();
    if (isVideoEnhanceMode) closeVideoEnhance();
    if (isVideoInterpolationMode) closeVideoInterpolation();
    if (isVideoClipMode) closeVideoClip();
  }, [
    closeSubtitleErase,
    closeVideoClip,
    closeVideoEnhance,
    closeVideoInterpolation,
    isSubtitleEraseMode,
    isVideoClipMode,
    isVideoEnhanceMode,
    isVideoInterpolationMode,
    selected,
  ]);

  // Esc：Popover 开着时先关浮层，全部关闭后再退出工具模式；剪辑提交中不退出
  // 调色的 Esc 由 useColorLutTools 处理；不能并入这里，否则末尾分支会 preventDefault 吞掉调色弹窗的 Esc
  useEffect(() => {
    if (!isToolMode && !isVideoClipMode) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      const isTextEntry =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      const hasOpenOverlay = Boolean(
        document.querySelector("[data-radix-popper-content-wrapper]"),
      );
      if (isVideoClipMode) {
        if (isVideoClipSubmitting) return;
        event.preventDefault();
        event.stopPropagation();
        closeVideoClip();
        return;
      }
      if (isSubtitleEraseMode) {
        if (
          !shouldExitSubtitleEraseOnEscape({
            isMode: true,
            isSubmitting: subtitleErase.isSubmitting,
            isTextEntry,
            hasOpenOverlay,
          })
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeSubtitleErase();
        return;
      }
      if (isVideoEnhanceMode) {
        if (
          !shouldExitSubtitleEraseOnEscape({
            isMode: true,
            isSubmitting: videoEnhance.isSubmitting,
            isTextEntry,
            hasOpenOverlay,
          })
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeVideoEnhance();
        return;
      }
      if (
        !shouldExitSubtitleEraseOnEscape({
          isMode: true,
          isSubmitting: videoInterpolation.isSubmitting,
          isTextEntry,
          hasOpenOverlay,
        })
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeVideoInterpolation();
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [
    closeSubtitleErase,
    closeVideoClip,
    closeVideoEnhance,
    closeVideoInterpolation,
    isSubtitleEraseMode,
    isToolMode,
    isVideoClipMode,
    isVideoClipSubmitting,
    isVideoEnhanceMode,
    isVideoInterpolationMode,
    subtitleErase.isSubmitting,
    videoEnhance.isSubmitting,
    videoInterpolation.isSubmitting,
  ]);

  // 工具模式 / 剪辑模式禁用节点拖动，避免框选与画布拖拽冲突；退出或卸载后恢复
  const isNodeDragLocked = isToolMode || colorLut.isColorLutMode || isVideoClipMode;
  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === id ? { ...node, draggable: !isNodeDragLocked } : node,
      ),
    );
    return () => {
      setNodes((nds) =>
        nds.map((node) => (node.id === id ? { ...node, draggable: true } : node)),
      );
    };
  }, [id, isNodeDragLocked, setNodes]);

  // 剪辑模式：节点内视频在 [range.start, range.end) 循环；播放头变化时 seek
  useEffect(() => {
    if (!isVideoClipMode) return;
    const video = subtitleEraseVideoRef.current;
    if (!video) return;

    const start = videoClipRange.start;
    const end = videoClipRange.end;

    const onTimeUpdate = () => {
      if (isVideoClipPlaying) {
        if (video.currentTime >= end || video.currentTime < start) {
          video.currentTime = start;
          setVideoClipPlayhead(start);
          return;
        }
      }
      setVideoClipPlayhead(video.currentTime);
    };
    const onPause = () => {
      if (!isVideoClipPlaying) return;
      void video.play().catch(() => {});
    };

    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("pause", onPause);

    if (isVideoClipPlaying) {
      const t = video.currentTime;
      if (t < start || t >= end) {
        video.currentTime = start;
        setVideoClipPlayhead(start);
      }
      void video.play().catch(() => {});
    } else {
      video.pause();
    }

    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("pause", onPause);
    };
  }, [
    isVideoClipMode,
    isVideoClipPlaying,
    setVideoClipPlayhead,
    videoClipRange.end,
    videoClipRange.start,
  ]);

  useEffect(() => {
    if (!isVideoClipMode) return;
    if (isVideoClipPlaying) return;
    const video = subtitleEraseVideoRef.current;
    if (!video) return;
    if (Math.abs(video.currentTime - videoClipPlayhead) < 1e-3) return;
    video.currentTime = videoClipPlayhead;
  }, [isVideoClipMode, isVideoClipPlaying, videoClipPlayhead]);

  // ✅ 使用通用工具 Hook（下载功能）
  const { handleDownload: handleDownloadTool, isDownloading: isDownloadLoading } =
    useCommonNodeTools({
      urls: videoUrls,
      fileType: "video",
      nodeName: displayName,
    });

  // ✅ 使用预览工具 Hook（全屏预览功能）
  const {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreen: handleFullscreenTool,
  } = usePreviewTools({
    urls: videoUrls,
    type: "video",
  });

  const handleLightboxClose = useCallback(() => {
    setIsLightboxOpen(false);
  }, [setIsLightboxOpen]);

  // ✅ 根据生成结果的实际尺寸调整节点大小（使用默认宽度作为基准，按视频宽高比计算高度）
  useEffect(() => {
    if (!videoUrl) return;

    // 检查是否已经根据此视频调整过尺寸（避免重复调整）
    const lastResizedVideoUrl = data?.lastResizedVideoUrl as string | undefined;
    if (lastResizedVideoUrl === videoUrl) return;
    let cancelled = false;

    const tryLoadVideo = (
      src: string,
    ): Promise<{ w: number; h: number } | null> =>
      new Promise((resolve) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () => {
          const w = video.videoWidth;
          const h = video.videoHeight;
          video.src = "";
          video.load();
          resolve(w > 0 && h > 0 ? { w, h } : null);
        };
        video.onerror = () => {
          video.src = "";
          video.load();
          resolve(null);
        };
        video.src = src;
      });

    void (async () => {
      const direct = await tryLoadVideo(videoUrl);
      let size = direct;
      if (!size) {
        const accessibleUrl = await getOssAccessibleUrl(videoUrl).catch(
          () => videoUrl,
        );
        size = await tryLoadVideo(accessibleUrl || videoUrl);
      }

      if (cancelled || !size) {
        return;
      }

      const aspectRatio = size.w / size.h;
      const { width, height } = calculateNodeDimensionsByAspectRatio(
        aspectRatio,
        NODE_DEFAULT_HEIGHT,
      );

      updateNode(id, {
        width,
        height,
        lastResizedVideoUrl: videoUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [videoUrl, id, updateNode, data?.lastResizedVideoUrl]);

  // ✅ 初始化本地状态：仅在 providers 变化时设置默认值
  // 使用函数式更新确保不会产生级联渲染
  useEffect(() => {
    if (providers.length === 0) return;

    // 解析本次落地的 provider：已保存值优先，其次校验通过且未付费锁定的缓存值，最后回退默认。
    // 已下架或未解锁的 provider 一律忽略，绝不进入 local state / data。
    const dataProvider = data?.provider as string | undefined;
    const inheritedProviderId = isFreshNode
      ? pickInheritedProviderId(
          inheritedConfig?.provider,
          providers,
          (p) =>
            !isPaymentUnlockGatedProviderBlocked(
              p.id,
              paymentUnlock?.unlockedByPayment,
            ),
        )
      : undefined;
    const resolvedProviderId =
      dataProvider && providers.some((p) => p.id === dataProvider)
        ? dataProvider
        : (inheritedProviderId ?? providers[0].id);
    const resolvedProvider =
      providers.find((p) => p.id === resolvedProviderId) ?? providers[0];

    // 仅保留被最终 provider 支持的缓存设置字段；videoMode 的前置兼容性交给下方自动选择逻辑
    const inherited: VideoNodeConfig = isFreshNode
      ? resolveInheritedVideoConfig(inheritedConfig, resolvedProvider)
      : {};
    const applyInherited = isFreshNode && !inheritedAppliedRef.current;
    if (isFreshNode) inheritedAppliedRef.current = true;

    queueMicrotask(() => {
      setLocalProvider((current) =>
        current && providers.some((p) => p.id === current)
          ? current
          : resolvedProviderId,
      );

      setLocalVideoAspectRatio((current) => {
        if (current) return current;
        const modeForRatio =
          inherited.videoMode ||
          resolvedProvider.supportedVideoModes?.[0]?.value;
        const ratios = filterVideoAspectRatiosForProvider(
          resolvedProvider.supportedVideoAspectRatios,
          resolvedProvider.id,
          modeForRatio,
        );
        if (
          inherited.videoAspectRatio &&
          ratios?.some((r) => r.value === inherited.videoAspectRatio)
        ) {
          return inherited.videoAspectRatio;
        }
        if (!ratios?.length) return current;
        return ratios[0].value;
      });

      setLocalVideoDuration((current) => {
        if (current) return current;
        if (inherited.videoDuration) return inherited.videoDuration;
        if (!resolvedProvider.supportedVideoDurations?.length) return current;
        return (
          resolveDefaultVideoDuration(resolvedProvider) ??
          resolvedProvider.supportedVideoDurations[0].value
        );
      });

      setLocalVideoResolution((current) => {
        if (current) return current;
        if (inherited.videoResolution) return inherited.videoResolution;
        if (!resolvedProvider.supportedVideoResolutions?.length) return current;
        return (
          resolveDefaultVideoResolution(resolvedProvider) ??
          resolvedProvider.supportedVideoResolutions[0].value
        );
      });

      setLocalVideoMode((current) => {
        if (current) return current;
        if (inherited.videoMode) {
          preferredVideoModeRef.current = inherited.videoMode;
          return inherited.videoMode;
        }
        if (!resolvedProvider.supportedVideoModes?.length) return current;
        return resolvedProvider.supportedVideoModes[0].value;
      });

      setLocalVideoHasSound((current) => {
        if (typeof data?.hasSound === "boolean") return data.hasSound === true;
        if (current) return current;
        if (isFreshNode && typeof inherited.hasSound === "boolean") {
          return inherited.hasSound;
        }
        if (resolvedProvider.supportsVideoSoundToggle) {
          return resolvedProvider.defaultHasSound === true;
        }
        return false;
      });

      setLocalOutputFormat((current) => {
        const formats = resolvedProvider.supportedVideoOutputFormats;
        if (!formats?.length) return "";
        const fromData =
          typeof data?.outputFormat === "string" ? data.outputFormat : "";
        if (fromData && formats.some((item) => item.value === fromData)) {
          return fromData;
        }
        if (current && formats.some((item) => item.value === current)) {
          return current;
        }
        if (
          inherited.outputFormat &&
          formats.some((item) => item.value === inherited.outputFormat)
        ) {
          return inherited.outputFormat;
        }
        return (
          resolveDefaultVideoOutputFormat(resolvedProvider) ?? formats[0].value
        );
      });

      // lipSyncVoiceId 与 provider 无关，仅首次种入一次
      if (applyInherited && inherited.lipSyncVoiceId) {
        setLocalLipSyncVoiceId(inherited.lipSyncVoiceId);
      }
    });
  }, [
    providers,
    data?.hasSound,
    data?.outputFormat,
    data?.provider,
    isFreshNode,
    inheritedConfig,
    paymentUnlock?.unlockedByPayment,
  ]);

  // 一次性继承标记：首次种入后清除内存标记，避免虚拟化重挂载时按最新缓存重复种入。
  // 缓存只在节点创建时继承一次；标记由 sanitizeNodeData 剥离，清除不会产生额外落库。
  const inheritFlagClearedRef = useRef(false);
  useEffect(() => {
    if (!isFreshNode || inheritFlagClearedRef.current || providers.length === 0) {
      return;
    }
    inheritFlagClearedRef.current = true;
    updateNode(id, { inheritLastNodeConfig: false });
  }, [isFreshNode, providers.length, id, updateNode]);

  // 未付费解锁时，受控 Seedance 不可用：已选中则自动切到第一个未被门控的提供商
  useEffect(() => {
    if (providers.length === 0 || isDraftFinalNode) return;
    if (
      !isPaymentUnlockGatedProviderBlocked(
        localProvider,
        paymentUnlock?.unlockedByPayment,
      )
    ) {
      return;
    }

    const fallback = providers.find(
      (p) =>
        !isPaymentUnlockGatedProviderBlocked(
          p.id,
          paymentUnlock?.unlockedByPayment,
        ),
    );
    if (!fallback) return;

    queueMicrotask(() => {
      setLocalProvider(fallback.id);
      updateNode(id, { provider: fallback.id });
    });
  }, [
    providers,
    localProvider,
    paymentUnlock?.unlockedByPayment,
    id,
    updateNode,
    isDraftFinalNode,
  ]);

  // 用户主动修改底部配置时，立即记忆当前完整有效配置（仅生成相关字段）。
  // 关键：前置节点驱动的自动切换走 setLocalProvider / setLocalVideoMode，不经过这些
  // handler，因此不会把「临时自动降级」写进缓存，避免污染长期偏好。
  const saveVideoConfig = useCallback(
    (overrides: Partial<VideoNodeConfig>) => {
      saveLastNodeConfig("videoNode", {
        provider: localProvider,
        videoMode: localVideoMode,
        videoAspectRatio: localVideoAspectRatio,
        videoDuration: localVideoDuration,
        // 样片锁定的 480p 不是用户偏好，新节点不开样片，应继承打开样片前的分辨率
        videoResolution:
          localVideoDraftMode && localVideoResolutionBeforeDraft
            ? localVideoResolutionBeforeDraft
            : localVideoResolution,
        hasSound: localVideoHasSound,
        outputFormat: localOutputFormat,
        ...(localProvider === "baidu-lipsync-p"
          ? { lipSyncVoiceId: localLipSyncVoiceId }
          : {}),
        ...overrides,
      });
    },
    [
      localProvider,
      localVideoMode,
      localVideoAspectRatio,
      localVideoDuration,
      localVideoResolution,
      localVideoDraftMode,
      localVideoResolutionBeforeDraft,
      localVideoHasSound,
      localOutputFormat,
      localLipSyncVoiceId,
    ],
  );

  // meta.source === "auto" 表示 NodeOperationPanel 因 provider/前置不兼容自动修正，
  // 此时只改 local state、不写缓存，避免临时自动降级污染用户长期偏好。
  const handleProviderChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("provider");
      else markUser("provider");
      setLocalProvider(value);
      if (meta?.source !== "auto") saveVideoConfig({ provider: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  /** 用户在底部主动选择视频模式（区别于前置依赖驱动的自动切换） */
  const handleVideoModeChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("videoMode");
      else {
        markUser("videoMode");
        preferredVideoModeRef.current = value;
      }
      setLocalVideoMode(value);
      if (meta?.source !== "auto") saveVideoConfig({ videoMode: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  const handleVideoAspectRatioChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("videoAspectRatio");
      else markUser("videoAspectRatio");
      setLocalVideoAspectRatio(value);
      if (meta?.source !== "auto") saveVideoConfig({ videoAspectRatio: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  const handleVideoDurationChange = useCallback(
    (value: number, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("videoDuration");
      else markUser("videoDuration");
      setLocalVideoDuration(value);
      if (meta?.source !== "auto") saveVideoConfig({ videoDuration: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  const handleVideoResolutionChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("videoResolution");
      else markUser("videoResolution");
      setLocalVideoResolution(value);
      if (meta?.source !== "auto") saveVideoConfig({ videoResolution: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  /**
   * NodeOperationPanel 会在 provider 变化时无条件回填一次 hasSound，
   * 这里用相等判断跳过「同值回填」，确保只有真正改变（用户切换）才写缓存。
   */
  const handleVideoHasSoundChange = useCallback(
    (value: boolean, meta?: NodeConfigChangeMeta) => {
      if (value === localVideoHasSound) return;
      if (meta?.source === "auto") {
        markAuto("hasSound");
        setLocalVideoHasSound(value);
        return;
      }
      markUser("hasSound");
      setLocalVideoHasSound(value);
      saveVideoConfig({ hasSound: value });
    },
    [localVideoHasSound, markAuto, markUser, saveVideoConfig],
  );
  const handleVideoOutputFormatChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("outputFormat");
      else markUser("outputFormat");
      setLocalOutputFormat(value);
      if (meta?.source !== "auto") saveVideoConfig({ outputFormat: value });
    },
    [markAuto, markUser, saveVideoConfig],
  );
  /**
   * 样片开关：打开锁 480p 并记住原分辨率，关闭（含切到不支持的模型/模式时自动关闭）恢复原值。
   * 两种来源都写回 node.data，开关状态随节点保存；不写「上一次有效配置」缓存。
   */
  const handleVideoDraftModeChange = useCallback(
    (value: boolean) => {
      if (value === localVideoDraftMode) return;
      markUser("videoDraftMode", "videoResolution", "videoResolutionBeforeDraft");
      const next = resolveDraftModeResolution(
        {
          resolution: localVideoResolution,
          resolutionBeforeDraft: localVideoResolutionBeforeDraft,
        },
        value,
      );
      setLocalVideoDraftMode(value);
      setLocalVideoResolution(next.resolution);
      setLocalVideoResolutionBeforeDraft(next.resolutionBeforeDraft);
    },
    [localVideoDraftMode, localVideoResolution, localVideoResolutionBeforeDraft, markUser],
  );
  const currentVideoProviderInfo = useMemo(
    () => providers.find((p) => p.id === localProvider),
    [localProvider, providers],
  );
  const draftModeAvailable = isDraftModeAvailable(currentVideoProviderInfo, localVideoMode);
  const draftModeActive = localVideoDraftMode && draftModeAvailable;

  // 自动选出的 videoMode 不写回 data，重挂载时先是空串；等模型与模式都落定再判断，否则刷新会误关开关
  useEffect(() => {
    if (!localVideoDraftMode || draftModeAvailable) return;
    if (providers.length === 0 || !localProvider || !localVideoMode) return;
    queueMicrotask(() => handleVideoDraftModeChange(false));
  }, [
    draftModeAvailable,
    handleVideoDraftModeChange,
    localProvider,
    localVideoDraftMode,
    localVideoMode,
    providers.length,
  ]);

  // 写回 node.data：虚拟化卸载后重挂载才能还原用户选择，而不是再跑一遍默认值/自动修正
  usePersistNodeOperationDraft(
    id,
    updateNode,
    data,
    {
      provider: localProvider,
      prompt: localPrompt,
      config: {
        videoMode: localVideoMode,
        videoAspectRatio: localVideoAspectRatio,
        videoDuration: localVideoDuration,
        videoResolution: localVideoResolution,
        hasSound: localVideoHasSound,
        outputFormat: localOutputFormat,
        lipSyncVoiceId: localLipSyncVoiceId,
        videoDraftMode: localVideoDraftMode,
        videoResolutionBeforeDraft: localVideoResolutionBeforeDraft,
      },
      omitKeys,
    },
    !isReadOnly,
  );

  const groupSkipHistoryRef = useRef(false);
  const handleGenerate = async (
    params?: NodeOperationGenerateParams,
  ): Promise<import("@canvas/lib/flow/groupRunLiveDraft").GroupRunSubmitOutcome> => {
    const skipHistory = groupSkipHistoryRef.current;
    groupSkipHistoryRef.current = false;
    const writeNode: typeof updateNode = (nodeId, patch, options) =>
      updateNode(nodeId, patch, skipHistory ? { skipHistory: true } : options);
    const orderedPredecessorImages = params?.predecessorImages;
    const orderedPredecessorVideos = params?.predecessorVideos;
    if (isReadOnly) {
      return { status: "skipped" };
    }
    if (!localProvider) {
      toast.error(tTools("toast.needModel"));
      return { status: "skipped" };
    }
    if (isOptimizing) {
      toast.error(t("videoNode.optimizing"));
      return { status: "skipped" };
    }
    if (
      !seedanceDraftFinal &&
      (!currentVideoModeConfig ||
        !isVideoModeCompatible(currentVideoModeConfig, completedVideoInputCounts))
    ) {
      toast.error(
        isVideoEditMode(localVideoMode) &&
        completedVideoInputCounts.videoCount === 0
          ? t("videoNode.needVideo")
          : isVideoExtendMode(localVideoMode) &&
              completedVideoInputCounts.videoCount === 0
            ? t("videoNode.needExtendVideo")
            : t("videoNode.incompatible"),
      );
      return { status: "skipped" };
    }
    if (!seedanceDraftFinal && !canGenerate) {
      return { status: "skipped" };
    }

    if (
      isPaymentUnlockGatedProviderBlocked(
        localProvider,
        paymentUnlock?.unlockedByPayment,
      )
    ) {
      toast.error(tTools("toast.paymentUnlock"));
      return { status: "skipped" };
    }

    if (generateVideoMutation.isPending) {
      return { status: "skipped" };
    }

    if (isGenerationResultLimitReached(videoObjects.length)) {
      toast.warning(t("maxResultsFixed", { count: GENERATION_RESULT_LIMIT }));
      return { status: "skipped" };
    }

    if (seedanceDraftFinal) {
      const outputFormat = localOutputFormat === "mov" ? "mov" : "mp4";
      try {
        const taskId = `local-${crypto.randomUUID()}`;
        writeNode(id, { outputFormat, status: "pending", task_id: taskId, error: undefined });
        const flushed = await requireFlushBeforeBind(flushCommands);
        if (!flushed) {
          throw new Error(t("textNode.saveFailed"));
        }
        const result = await generateVideoMutation.mutateAsync({
          provider: seedanceDraftFinal.providerId,
          draftSourceTaskId: seedanceDraftFinal.sourceTaskId,
          outputFormat,
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: id,
          taskId,
          prompt: seedanceDraftFinal.prompt,
        });
        dispatchGenerationTaskBind(dispatchCommand, projectId, id, result.taskId);
        return { status: "submitted" };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : t("textNode.generateFailed");
        const currentResult = getNodes().find((node) => node.id === id)?.data?.result;
        writeNode(id, failedGenerationNodePatch(currentResult, errorMessage));
        return outcomeFromGenerateError(err);
      }
    }

    try {
      /** 发送瞬间从编辑器读取，避免 React state 尚未跟上 Tiptap 导致丢字 */
      const userPromptLine = (params?.userPromptLine ?? localPrompt).trim();

      // ✅ 统一从 processPredecessorData 获取数据
      const {
        texts,
        images,
        videos,
        audios,
        inputAssetIds,
        whiteCloudAssetUriMap,
        arkAssetUriMap,
        dawnloadAssetUriMap,
      } = processPredecessorData(completedInputs, {
        collectImages: true,
        // 三类素材都先收齐，再按当前模式能力校验；不支持时给出提示而不是静默丢弃。
        collectVideos: true,
        collectAudios: true,
        getNodes,
        imageOrder: orderedPredecessorImages,
        videoOrder: orderedPredecessorVideos,
        imageNodeOrder: params?.predecessorImageNodeIds,
        videoNodeOrder: params?.predecessorVideoNodeIds,
        audioNodeOrder: params?.predecessorAudioNodeIds,
      });

      const selected = parseSelection(localProvider);
      if(selected && !seedanceDraftFinal){
        const spec = specForVideoModel(selected.modelId,selected.channelId);
        const reason=videoConstraintError(spec,{
          resolution:localVideoResolution||undefined,duration:localVideoDuration||undefined,
          imageCount:images.length,videoCount:videos.length,audioCount:audios.length,
          hasSound:localVideoHasSound,mode:localVideoMode||undefined,
        });
        if(reason){toast.error(reason);return {status:"skipped"}}
      }
      let finalImages = images;
      let finalVideos = videos;
      let finalAudios = audios;
      const uriMaps: SeedanceAssetUriMaps = {
        whiteCloudAssetUriMap,
        arkAssetUriMap,
        dawnloadAssetUriMap,
      };
      finalImages = applyProviderMediaUris(localProvider, images, uriMaps);
      finalVideos = applyProviderMediaUris(localProvider, videos, uriMaps);
      finalAudios = applyProviderMediaUris(localProvider, audios, uriMaps);

      // 📝 拼接所有前置文本节点的结果 + 当前节点输入（用换行符连接）
      const textParts = [...texts];
      if (userPromptLine) {
        textParts.push(userPromptLine);
      }

      const finalPrompt = textParts.join("\n");

      if (!slashPresetId && !finalPrompt.trim()) {
        toast.error(tTools("toast.promptRequired"));
        return { status: "skipped" };
      }
      if (hasUnfilledPromptArgument(finalPrompt)) {
        toast.error(tTools("toast.unfilledArgument"));
        return { status: "skipped" };
      }

      if (
        isVideoExtendMode(localVideoMode) &&
        !videoExtendPromptHasDirection(finalPrompt)
      ) {
        toast.error(t("videoNode.extendPrompt"));
        return { status: "skipped" };
      }

      if (userPromptLine !== localPrompt.trim()) {
        setLocalPrompt(userPromptLine);
      }

      const resolvedOutputFormat = resolveSelectedVideoOutputFormat(
        providers.find((p) => p.id === localProvider),
        localOutputFormat,
      );

      const requestResolution = draftModeActive
        ? SEEDANCE_DRAFT_RESOLUTION
        : localVideoResolution;

      // ✅ 生成开始时：保存用户的编辑数据
      writeNode(id, {
        prompt: userPromptLine,
        provider: localProvider,
        videoAspectRatio: localVideoAspectRatio,
        videoDuration: localVideoDuration,
        videoResolution: requestResolution,
        videoMode: localVideoMode,
        hasSound: localVideoHasSound,
        videoDraftMode: draftModeActive,
        videoResolutionBeforeDraft: draftModeActive ? localVideoResolutionBeforeDraft : null,
        ...(resolvedOutputFormat ? { outputFormat: resolvedOutputFormat } : {}),
        ...(localProvider === "baidu-lipsync-p"
          ? { lipSyncVoiceId: localLipSyncVoiceId }
          : {}),
        ...buildPredecessorNodeOrderData({
          imageNodeIds: params?.predecessorImageNodeIds,
          videoNodeIds: params?.predecessorVideoNodeIds,
          audioNodeIds: params?.predecessorAudioNodeIds,
        }),
      });

      // 注意：videoMode / provider 可能因前置节点不满足被自动降级，故不在生成时统一写缓存，
      // 避免把临时自动降级覆盖用户长期偏好；偏好仅在用户主动修改底部配置时由 handler 记忆。

      // 时长 map 的 key 始终是原始 OSS URL；勿用 ark/whitecloud 替换后的 asset:// 查表
      const collectClipDurations = (
        urls: string[],
        durMap: Record<string, number> | undefined,
      ): number[] | undefined => {
        if (urls.length === 0) return undefined;
        const clips: number[] = [];
        for (const url of urls) {
          const d = durMap?.[url];
          if (!(typeof d === "number" && d > 0)) return undefined;
          clips.push(d);
        }
        return clips;
      };

      const refMediaTotalMax = REF_MEDIA_TOTAL_MAX_SECONDS[localProvider];
      const isWan30 = isWan30VideoProvider(localProvider);

      // 视频输入模式：从已存储的 videoDurations map 同步计算输入视频时长
      let inputVideoDuration: number | undefined;
      let inputVideoDurations: number[] | undefined;
      const isVideoInputMode =
        localVideoMode === "video-to-video" ||
        isVideoEditMode(localVideoMode) ||
        isVideoExtendMode(localVideoMode);
      if (isVideoInputMode && videos.length > 0) {
        inputVideoDurations = collectClipDurations(
          videos,
          predecessorMedia.videoDurations,
        );
        if (inputVideoDurations == null) {
          toast.error(
            isWan30
              ? tTools("toast.wanVideoPending")
              : t("videoNode.videoDuration"),
          );
          return { status: "skipped" };
        }
        if (isWan30) {
          if (inputVideoDurations.some((d) => d < 1 || d > 15)) {
            toast.error(tTools("toast.wanVideoClip"));
            return { status: "skipped" };
          }
          inputVideoDuration = inputVideoDurations.reduce((a, b) => a + b, 0);
          if (inputVideoDuration > 15) {
            toast.error(tTools("toast.wanVideoTotal"));
            return { status: "skipped" };
          }
        } else if (localProvider === "kling-v4-video") {
          const total = inputVideoDurations.reduce((sum, clip) => sum + clip, 0);
          if (
            inputVideoDurations.some((clip) => clip < 3 || clip > 30) ||
            total > 30
          ) {
            toast.error(t("videoNode.klingClip"));
            return { status: "skipped" };
          }
          inputVideoDuration = total;
        } else {
          const clipMinimum = isVideoEditMode(localVideoMode)
            ? VIDEO_EDIT_CLIP_MIN_SECONDS
            : REF_MEDIA_CLIP_MIN_SECONDS;
          if (
            (isVideoEditMode(localVideoMode) || refMediaTotalMax != null) &&
            inputVideoDurations.some((d) => d < clipMinimum)
          ) {
            toast.error(
              t(isVideoEditMode(localVideoMode) ? "videoNode.editClipMin" : "videoNode.refClipMin", { min: clipMinimum }),
            );
            return { status: "skipped" };
          }
          inputVideoDuration = inputVideoDurations.reduce((a, b) => a + b, 0);
          if (refMediaTotalMax != null && inputVideoDuration > refMediaTotalMax) {
            toast.error(t("videoNode.refTotal", { max: refMediaTotalMax }));
            return { status: "skipped" };
          }
        }
      }

      // 有参考音频时汇总时长（MiniMax H3 / Seedance 2.5 官方上下限校验）
      let inputAudioDuration: number | undefined;
      let inputAudioDurations: number[] | undefined;
      if (audios.length > 0) {
        inputAudioDurations = collectClipDurations(
          audios,
          predecessorMedia.audioDurations,
        );
        if (inputAudioDurations == null) {
          toast.error(
            isWan30
              ? tTools("toast.wanAudioPending")
              : t("videoNode.audioDuration"),
          );
          return { status: "skipped" };
        }
        if (isWan30) {
          if (inputAudioDurations.some((d) => d < 1 || d > 15)) {
            toast.error(tTools("toast.wanAudioClip"));
            return { status: "skipped" };
          }
          inputAudioDuration = inputAudioDurations.reduce((a, b) => a + b, 0);
          if (inputAudioDuration > 15) {
            toast.error(tTools("toast.wanAudioTotal"));
            return { status: "skipped" };
          }
        } else {
          if (
            refMediaTotalMax != null &&
            inputAudioDurations.some((d) => d < REF_MEDIA_CLIP_MIN_SECONDS)
          ) {
            toast.error(
              t("videoNode.audioClipMin", { min: REF_MEDIA_CLIP_MIN_SECONDS }),
            );
            return { status: "skipped" };
          }
          inputAudioDuration = inputAudioDurations.reduce((a, b) => a + b, 0);
          if (refMediaTotalMax != null && inputAudioDuration > refMediaTotalMax) {
            toast.error(t("videoNode.audioTotal", { max: refMediaTotalMax }));
            return { status: "skipped" };
          }
        }
      }

      if (
        isWan30 &&
        (inputVideoDuration ?? 0) > 0 &&
        localVideoDuration + Math.ceil(inputVideoDuration ?? 0) > 30
      ) {
        toast.error(tTools("toast.wanInOut"));
        return { status: "skipped" };
      }

      if (
        isWan30 &&
        localVideoMode === "image-to-video" &&
        (videos.length > 0 || audios.length > 0)
      ) {
        toast.error(tTools("toast.wanMix"));
        return { status: "skipped" };
      }

      // 提交前用能力表兜底：当前模式不吃这类参考时明确提示，避免连线了却被静默忽略。
      if (videos.length > 0 && !referenceCaps.video) {
        toast.error(tTools("toast.modeVideoRefUnsupported"));
        return { status: "skipped" };
      }
      if (audios.length > 0 && !referenceCaps.audio) {
        toast.error(tTools("toast.modeAudioRefUnsupported"));
        return { status: "skipped" };
      }

      const requestDuration =
        localProvider === "baidu-lipsync-p" ? 30 : localVideoDuration;
      const requestSettings = resolveVideoRequestSettings(
        localVideoMode,
        localVideoAspectRatio,
        requestDuration,
      );

      const slashPresetIdResolved =
        (params?.slashPresetId?.trim() ||
          (typeof data?.slashPresetId === "string" && data.slashPresetId.trim()) ||
          resolveSlashImagePresetIdFromLabel(data?.slashTagLabel as string)) ||
        undefined;

      const taskId = `local-${crypto.randomUUID()}`;
      writeNode(id, { status: "pending", task_id: taskId, error: undefined });

      const promptForRequest =
        isWan30 && localVideoMode === "video-to-video"
          ? formatPromptForAI(finalPrompt)
          : formatPromptForAI(finalPrompt);

      // 调用生成 API（传递拼接后的数据）
      const flushed = await requireFlushBeforeBind(flushCommands);
      if (!flushed) {
        throw new Error(t("textNode.saveFailed"));
      }
      const result = await generateVideoMutation.mutateAsync({
        provider: localProvider,
        prompt: promptForRequest,
        mode:
          (localVideoMode as
            | "text-to-video"
            | "image-to-video"
            | "multi-image-reference"
            | "video-to-video"
            | "video-edit"
            | "video-extend") || undefined,
        duration: requestSettings.duration,
        resolution: requestResolution || undefined,
        aspectRatio: requestSettings.aspectRatio,
        inputImages:
          localVideoMode === "text-to-video"
            ? undefined
            : finalImages.length > 0
              ? finalImages
              : undefined,
        inputVideos: referenceCaps.video
          ? finalVideos.length > 0
            ? finalVideos
            : undefined
          : undefined,
        inputAudios: referenceCaps.audio
          ? finalAudios.length > 0
            ? finalAudios
            : undefined
          : undefined,
        inputAssetIds: inputAssetIds.length > 0 ? inputAssetIds : undefined,
        hasSound: localVideoHasSound,
        ...(resolvedOutputFormat ? { outputFormat: resolvedOutputFormat } : {}),
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: id,
        taskId,
        inputVideoDuration,
        inputAudioDuration,
        // Wan 3.0 单段也上报，便于后端核对单段上限；其他模型仍仅多段时上报
        inputVideoDurations:
          inputVideoDurations && (isWan30 || inputVideoDurations.length > 1)
            ? inputVideoDurations
            : undefined,
        inputAudioDurations:
          inputAudioDurations && (isWan30 || inputAudioDurations.length > 1)
            ? inputAudioDurations
            : undefined,
        ...(localProvider === "baidu-lipsync-p" && finalAudios.length === 0
          ? { lipSyncVoiceId: localLipSyncVoiceId || "Auto" }
          : {}),
        ...(draftModeActive ? { draft: true } : {}),
        ...(slashPresetIdResolved
          ? {
              slashPresetId: slashPresetIdResolved,
              assetPromptPlain: userPromptLine,
            }
          : {}),
      });

      dispatchGenerationTaskBind(dispatchCommand, projectId, id, result.taskId);
      return { status: "submitted" };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t("textNode.generateFailed");
      const currentResult = getNodes().find((node) => node.id === id)?.data?.result;
      writeNode(id, failedGenerationNodePatch(currentResult, errorMessage));
      return outcomeFromGenerateError(err);
    }
  };

  const { data: videoPricingRules } = usePricing();
  const groupRunLocked = Boolean(groupRuns?.some((run) => run.blockedNodeIds.includes(id)));
  useRegisterGroupRunDraft(id, {
    toolBusy: isMediaToolMode || isVideoClipMode,
    canSubmit: !isReadOnly && (isDraftFinalNode || canGenerate) && !isOptimizing,
    estimate: estimateNodeFromSnapshot(
      {
        type: "videoNode",
        data: {
          ...(seedanceDraftFinal ? { seedanceDraftFinal } : {}),
          provider: localProvider,
          prompt: localPrompt,
          videoMode: localVideoMode,
          videoDuration: localVideoDuration,
          videoResolution: localVideoResolution,
          videoDraftMode: draftModeActive,
          videoAspectRatio: localVideoAspectRatio,
          hasSound: localVideoHasSound,
          inputVideoDuration: (predecessorMedia.videos ?? []).reduce((sum, url) => {
            const duration = predecessorMedia.videoDurations?.[url];
            return typeof duration === "number" && Number.isFinite(duration) ? sum + duration : sum;
          }, 0),
          inputVideoDurations: (predecessorMedia.videos ?? [])
            .map((url) => predecessorMedia.videoDurations?.[url])
            .filter(
              (duration): duration is number =>
                typeof duration === "number" && Number.isFinite(duration),
            ),
          inputVideoCount: predecessorMedia.videos?.length ?? 0,
        },
      },
      videoPricingRules,
      providers,
    ),
    submit: () => {
      groupSkipHistoryRef.current = true;
      return handleGenerate({
        predecessorImages: predecessorMedia.images,
        predecessorVideos: predecessorMedia.videos,
        predecessorImageNodeIds: predecessorMedia.imageNodeIds,
        predecessorVideoNodeIds: predecessorMedia.videoNodeIds,
        predecessorAudioNodeIds: predecessorMedia.audioNodeIds,
      });
    },
  });

  const detachingExpandedResultRef = useRef(new Set<string>());
  const handleCreateExpandedVideoAsNewNode = useCallback(
    (expandedIndex: number) => {
      const targetIndex = expandedIndex + 1;
      const targetObject = videoObjects[targetIndex];
      if (!targetObject) return;
      const detachKey = expandedMediaIdentity(targetObject);
      if (detachingExpandedResultRef.current.has(detachKey)) return;
      detachingExpandedResultRef.current.add(detachKey);

      void (async () => {
        try {
          const generatedPrompt = await loadDetachedResultPrompt(
            targetObject.assetId,
            "video",
            { duration: targetObject.duration },
          );
          const nodes = getNodes();
          const currentNode = nodes.find((node) => node.id === id);
          if (!currentNode) return;
          const currentObjects = parseMediaObjects(
            typeof currentNode.data?.result === "string"
              ? currentNode.data.result
              : undefined,
          );
          const nextObjects = withoutExpandedMediaObject(
            currentObjects,
            targetObject,
          );
          if (!nextObjects) return;

          const nodeMap = new Map(nodes.map((node) => [node.id, node]));
          const visitedParents = new Set<string>();
          let absoluteX = currentNode.position.x;
          let absoluteY = currentNode.position.y;
          let parentId = currentNode.parentId;
          while (parentId && !visitedParents.has(parentId)) {
            visitedParents.add(parentId);
            const parentNode = nodeMap.get(parentId);
            if (!parentNode) break;
            absoluteX += parentNode.position.x;
            absoluteY += parentNode.position.y;
            parentId = parentNode.parentId;
          }
          const currentWidth =
            typeof currentNode.width === "number"
              ? currentNode.width
              : NODE_DEFAULT_WIDTH;
          const newPosition = {
            x: absoluteX + currentWidth + detachedNodeGap,
            y: absoluteY,
          };

          addNode("videoNode", newPosition, {
            data: {
              result: serializeMediaResult([targetObject]),
              status: "completed",
              ...generatedPrompt,
            },
          });

          updateNode(id, {
            result:
              nextObjects.length > 0
                ? serializeMediaResult(nextObjects)
                : undefined,
            isExpanded:
              nextObjects.length > 1
                ? currentNode.data?.isExpanded === true
                : false,
          });
        } finally {
          detachingExpandedResultRef.current.delete(detachKey);
        }
      })();
    },
    [addNode, detachedNodeGap, getNodes, id, updateNode, videoObjects],
  );

  const handleUseExpandedVideo = useCallback(
    (expandedIndex: number) => {
      const targetObject = videoObjects[expandedIndex + 1];
      if (!targetObject) return;
      const reorderedObjects = [
        targetObject,
        ...videoObjects.filter((item) => item.url !== targetObject.url),
      ];
      updateNode(id, {
        result: serializeMediaResult(reorderedObjects),
        isExpanded: false,
      });
    },
    [id, updateNode, videoObjects],
  );

  return (
    <div
      className={`relative flex flex-col gap-3 overflow-visible ${
        !selected || isMediaToolMode || isVideoClipMode ? "nopan" : ""
      }`}
      style={{
        width: width || NODE_DEFAULT_WIDTH,
        minWidth: width || NODE_DEFAULT_WIDTH,
        height: height || NODE_DEFAULT_HEIGHT,
        minHeight: height || NODE_DEFAULT_HEIGHT,
        transition: "width 0.3s ease, height 0.3s ease",
        ...expandedBottomClearanceStyle(
          videoObjects.length,
          height || NODE_DEFAULT_HEIGHT,
          extrasMounted,
        ),
      }}
    >
      {/* NodeResizer - 仅在选中时显示，有视频时保持比例；擦除模式隐藏避免与框选冲突 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={nodeChrome.showResizer}
        lineClassName="border-2"
        keepAspectRatio={!!videoUrl}
      />

      {/* 节点工具栏 */}
      {nodeChrome.showNodeToolbar && (
        <NodeToolbar
          selected={showSingle}
          items={
            videoNodeToolbarLayout({
              showEntry: nodeChrome.showEntry,
              canSeparate: avSeparate.canSeparate || avSeparate.isSeparating,
              draftFinal: draftFinalAction !== "hidden",
            }).items
          }
          loadingItems={[
            ...(isDownloadLoading ? ["download"] : []),
            ...(avSeparate.isSeparating ? ["avSeparate"] : []),
            ...(videoFrameCapture.isCapturing ? ["videoFrameCapture"] : []),
            ...(isVideoClipBusy ? ["videoClip"] : []),
            ...(draftFinal.submitting ? ["draftFinal"] : []),
            ...(colorLut.isBusy ? ["colorLut"] : []),
          ]}
          disabledItems={[
            ...(avSeparate.isDisabled ? ["avSeparate"] : []),
            ...(draftFinalAction === "expired" || draftFinalAction === "notUpgradable"
              ? ["draftFinal"]
              : []),
            ...(colorLut.unsupportedHint ? ["colorLut"] : []),
          ]}
          labelOverrides={{
            ...(avSeparate.isSeparating ? { avSeparate: t("processed.separating") } : {}),
            ...(draftFinal.submitting
              ? { draftFinal: t("seedanceDraft.dialog.submitting") }
              : {}),
          }}
          itemHints={{
            ...(avSeparate.disableHint ? { avSeparate: avSeparate.disableHint } : {}),
            ...(draftFinalAction === "expired" || draftFinalAction === "notUpgradable"
              ? { draftFinal: t(`seedanceDraft.disabled.${draftFinalAction}`) }
              : {}),
            ...(colorLut.unsupportedHint ? { colorLut: colorLut.unsupportedHint } : {}),
          }}
          renderToolItem={(toolId) => {
            if (toolId === "videoFrameCapture") {
              return (
                <VideoFrameCaptureMenu
                  isCapturing={videoFrameCapture.isCapturing}
                  onSelect={(mode) => {
                    void videoFrameCapture.capture(mode);
                  }}
                />
              );
            }
            return undefined;
          }}
          onItemClick={(itemId) => {
            switch (itemId) {
              case "videoClip":
                if (subtitleErase.isSubmitting || videoEnhance.isSubmitting || videoInterpolation.isSubmitting || isVideoClipBusy || colorLut.isBusy) break;
                videoEnhance.close();
                videoInterpolation.close();
                closeSubtitleErase();
                colorLut.close();
                if (!isVideoClipWebCodecsSupported()) {
                  toast.error(t("videoNode.noClip"));
                }
                videoClip.open();
                break;
              case "subtitleErase":
                if (videoEnhance.isSubmitting || videoInterpolation.isSubmitting || isVideoClipBusy) break;
                videoClip.close();
                videoEnhance.close();
                colorLut.close();
                videoInterpolation.close();
                subtitleErase.open();
                break;
              case "videoEnhance":
                if (subtitleErase.isSubmitting || videoInterpolation.isSubmitting || isVideoClipBusy) break;
                videoClip.close();
                closeSubtitleErase();
                colorLut.close();
                videoInterpolation.close();
                videoEnhance.open();
                break;
              case "videoInterpolation":
                if (subtitleErase.isSubmitting || videoEnhance.isSubmitting || isVideoClipBusy) break;
                videoClip.close();
                closeSubtitleErase();
                videoEnhance.close();
                colorLut.close();
                videoInterpolation.open();
                break;
              case "colorLut":
                if (subtitleErase.isSubmitting || videoEnhance.isSubmitting || videoInterpolation.isSubmitting || isVideoClipBusy || colorLut.isBusy) break;
                videoClip.close();
                closeSubtitleErase();
                videoEnhance.close();
                videoInterpolation.close();
                colorLut.open();
                break;
              case "draftFinal":
                if (draftFinalAction !== "enabled" || !draftActionMedia) break;
                draftFinal.open(draftActionMedia);
                break;
              case "avSeparate":
                void avSeparate.separate();
                break;
              case "download":
                handleDownloadTool();
                break;
              case "fullscreen":
                handleFullscreenTool();
                break;
            }
          }}
        />
      )}

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("videoNode")}
        status={status as NodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      {/* 节点主体区域（连接点在此） - 占据剩余空间 */}
      <div className="relative flex-1 min-h-0">
        <Card
          className={`node-surface h-full flex flex-col border-2 transition-shadow overflow-hidden p-0 relative z-1 ${
            selected ? "shadow-lg border-white/40" : "border-white/20"
          }`}
        >
          {/* 内容区域 */}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            <NodeTopProgressLine
              status={
                status as "pending" | "processing" | "completed" | "failed"
              }
            />
            {/* 视频结果展示 */}
            {videoUrl && (
              <div
                ref={subtitleEraseContainerRef}
                className="relative w-full h-full bg-background"
              >
                <CanvasMedia
                  nodeId={id}
                  type="video"
                  src={videoUrl}
                  alt={t("imageNode.resultAlt")}
                  selected={selected}
                  // 擦除模式下需按真实画面比例映射框选坐标
                  className={
                    isSubtitleEraseMode
                      ? "w-full h-full object-contain"
                      : "w-full h-full object-cover"
                  }
                  mediaRef={subtitleEraseVideoRef}
                  eager={isMediaToolMode || isVideoClipMode}
                  onVideoDoubleClick={handleFullscreenTool}
                />
                {isVideoClipMode && (
                  <VideoClipPreviewControls
                    playhead={videoClipPlayhead}
                    duration={videoClip.duration}
                    isPlaying={isVideoClipPlaying}
                    onTogglePlay={videoClip.togglePlay}
                  />
                )}
                {isSubtitleEraseMode && (
                  <SubtitleEraseOverlay
                    videoRef={subtitleEraseVideoRef}
                    containerRef={subtitleEraseContainerRef}
                    regions={subtitleErase.draft.eraseRatioLocations}
                    selectedRegionIndex={subtitleErase.selectedRegionIndex}
                    disabled={subtitleErase.isSubmitting}
                    onRegionsChange={subtitleErase.setRegions}
                    onSelectedRegionIndexChange={subtitleErase.setSelectedRegionIndex}
                  />
                )}
                {colorLut.isColorLutMode && (
                  <ColorLutPreviewOverlay
                    kind="video"
                    videoRef={subtitleEraseVideoRef}
                    lut={colorLut.previewLut}
                    grade={colorLut.previewGrade}
                    hidden={colorLut.isComparing}
                    compareMode={colorLut.compareMode}
                    afterLabel={colorLut.previewPresetName}
                    hovering={colorLut.isHoverPreview}
                    resetEpoch={colorLut.previewResetEpoch}
                    onVideoDoubleClick={handleFullscreenTool}
                  />
                )}
                {!isMediaToolMode && !isVideoClipMode && videoObjects[0]?.seedanceDraft && (
                  <SeedanceDraftBadge
                    meta={videoObjects[0].seedanceDraft}
                    now={draftClockNow}
                    onLocateSource={seedanceDraftFinal ? locateDraftSource : undefined}
                  />
                )}
                {/* 如果有多个结果，显示展开/收起按钮 */}
                {!isMediaToolMode && !isVideoClipMode && videoCount > 1 && videoObjects.length > 0 && (
                  <NodeResultCountBadge
                    count={videoCount}
                    expanded={isExpanded}
                    onToggleExpanded={() =>
                      updateNode(id, { isExpanded: !isExpanded })
                    }
                  />
                )}
              </div>
            )}

            {/* 等待结果时显示占位动画 */}
            {!videoUrl && (status === "pending" || status === "processing") && (
              <GenerationPlaceholder type="video" />
            )}

            {!videoUrl &&
              status !== "pending" &&
              status !== "processing" && <NodeEmptyIcon icon={SquarePlay} />}
          </div>
        </Card>

        {/* 收起后卸载其余视频；展开时先挂在原点再移到目标位置，保留动画 */}
        {extrasMounted && videoObjects.length > 1 && (
          <ViewportMediaGate nodeId={id} selected={selected}>
            {videoObjects.slice(1).map((obj, index) => {
              const nodeWidth = width || NODE_DEFAULT_WIDTH;
              const nodeHeight = height || NODE_DEFAULT_HEIGHT;
              const resultNumber = index + 2;

              return (
                <div
                  key={`expanded-video-${index}`}
                  className="absolute pointer-events-auto"
                  style={{
                    width: `${nodeWidth}px`,
                    height: `${nodeHeight}px`,
                    ...getExpandedResultFrameStyle(resultNumber, extrasPlaced),
                  }}
                >
                  <Card className="group relative h-full w-full overflow-hidden rounded-lg border-2 shadow-lg transition-all hover:border-white/40">
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      title={t("videoNode.useResult")}
                      aria-label={t("videoNode.useResult")}
                      className="nodrag nopan pointer-events-none absolute top-2 right-11 z-30 h-7 w-7 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        handleUseExpandedVideo(index);
                      }}
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      title={t("imageNode.newNode")}
                      aria-label={t("imageNode.newNode")}
                      className="nodrag nopan pointer-events-none absolute top-2 right-2 z-30 h-7 w-7 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        handleCreateExpandedVideoAsNewNode(index);
                      }}
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </Button>
                    <div
                      className="nodrag nopan absolute inset-0 z-10"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <CanvasMedia
                        nodeId={id}
                        type="video"
                        src={obj.url}
                        alt={t("imageNode.resultN", { index: resultNumber })}
                        selected={false}
                        className="w-full h-full object-cover rounded-lg"
                      />
                      <div className="pointer-events-none absolute inset-0 z-20 rounded-lg bg-black/0 transition-colors group-hover:bg-black/10" />
                    </div>
                    {obj.seedanceDraft ? (
                      <SeedanceDraftBadge
                        meta={obj.seedanceDraft}
                        now={draftClockNow}
                        expiryPlacement="bottom-left"
                      />
                    ) : null}
                    <div className="pointer-events-none absolute bottom-1 right-1 z-20 rounded bg-background/80 px-1.5 py-0.5 text-[10px]">
                      {resultNumber}
                    </div>
                  </Card>
                </div>
              );
            })}
          </ViewportMediaGate>
        )}

        {/* 输出 Handle - 右侧连接点 */}
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("videoNode", "source")}
        />
        {/* 输入 Handle - 左侧连接点 */}
        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("videoNode", "target")}
        />
      </div>

      {/* 字幕擦除工具栏：与 HD 增强相同，挂在节点底部用 CSS 跟随 */}
      {isSubtitleEraseMode && (
        <SubtitleEraseToolbar
          nodeName={subtitleErase.nodeName}
          draft={subtitleErase.draft}
          duration={subtitleErase.sourceDuration}
          selectedRegionIndex={subtitleErase.selectedRegionIndex}
          estimatedCreditsCents={subtitleErase.estimatedCreditsCents}
          pricingPending={subtitleErase.pricingPending}
          pricingError={subtitleErase.pricingError}
          isSubmitting={subtitleErase.isSubmitting}
          onDraftChange={subtitleErase.setDraft}
          onAddRegion={subtitleErase.addRegion}
          onDeleteSelectedRegion={subtitleErase.deleteSelectedRegion}
          onClearRegions={subtitleErase.clearRegions}
          onSubmit={() => subtitleErase.submit()}
          onClose={subtitleErase.close}
        />
      )}

      {isVideoEnhanceMode && (
        <VideoEnhancePanel
          open
          draft={videoEnhance.draft}
          sourceWidth={videoEnhance.sourceWidth}
          sourceHeight={videoEnhance.sourceHeight}
          sourceDuration={videoEnhance.sourceDuration}
          sourceFps={videoEnhance.sourceFps}
          fpsProbeStatus={videoEnhance.fpsProbeStatus}
          estimatedCreditsCents={videoEnhance.estimatedCreditsCents}
          pricingPending={videoEnhance.pricingPending}
          pricingError={videoEnhance.pricingError}
          loading={videoEnhance.isSubmitting}
          onDraftChange={videoEnhance.setDraft}
          onSubmit={() => videoEnhance.submit()}
          onClose={videoEnhance.close}
        />
      )}

      {isVideoInterpolationMode && (
        <VideoInterpolationPanel
          open
          draft={videoInterpolation.draft}
          sourceWidth={videoInterpolation.sourceWidth}
          sourceHeight={videoInterpolation.sourceHeight}
          sourceDuration={videoInterpolation.sourceDuration}
          sourceFps={videoInterpolation.sourceFps}
          fpsProbeStatus={videoInterpolation.fpsProbeStatus}
          estimatedCreditsCents={videoInterpolation.estimatedCreditsCents}
          pricingPending={videoInterpolation.pricingPending}
          pricingError={videoInterpolation.pricingError}
          loading={videoInterpolation.isSubmitting}
          onDraftChange={videoInterpolation.setDraft}
          onSubmit={() => videoInterpolation.submit()}
          onClose={videoInterpolation.close}
        />
      )}

      {videoClip.isVideoClipMode && (
        <VideoClipPanel
          open
          duration={videoClip.duration}
          range={videoClip.range}
          playhead={videoClip.playhead}
          isSubmitting={videoClip.isSubmitting}
          confirmDisabled={!isVideoClipRangeValid(videoClip.duration, videoClip.range)
            || !isVideoClipWebCodecsSupported()}
          filmstrip={videoClip.filmstrip}
          onRangeChange={(start, end) => videoClip.setRange(start, end)}
          onPlayheadChange={videoClip.scrubTo}
          onTogglePlay={videoClip.togglePlay}
          onSubmit={() => void videoClip.submit()}
          onClose={videoClip.close}
        />
      )}

      {showSingle && !isReadOnly && colorLut.isColorLutMode && (
        <ColorLutToolPanel tool={colorLut} videoRef={subtitleEraseVideoRef} />
      )}

      {/* 输入/操作区：擦除模式隐藏 */}
      {nodeChrome.showOperationPanel && (
        <NodeOperationPanel
          selected={showSingle}
          prompt={localPrompt}
          onPromptChange={setLocalPrompt}
          onPromptBlur={(value) => {
            const trimmed = value.trim();
            setLocalPrompt(trimmed);
            updateNode(id, { prompt: trimmed });
          }}
          promptSyncToken={`${promptRevision}-${promptSyncToken ?? ""}`}
          promptOptimize={{
            visible: isSeedance25Provider(localProvider),
            loading: isOptimizing,
            onOptimize: (prompt) => {
              void optimizePrompt(prompt, {
                videoMode: localVideoMode || undefined,
                aspectRatio: localVideoAspectRatio || undefined,
                duration: localVideoDuration || undefined,
                resolution: localVideoResolution || undefined,
                hasSound: localVideoHasSound,
                outputFormat: localOutputFormat || undefined,
                mentionLabels: buildSeedancePromptOptimizeMentionLabels({
                  images: predecessorMedia.images,
                  videos: predecessorMedia.videos,
                  audios:
                    currentVideoModeConfig?.supportsAudioReference === true
                      ? predecessorMedia.audios
                      : undefined,
                }),
                projectId: projectId !== "new" ? projectId : undefined,
                sourceNodeId: id,
              });
            },
          }}
          provider={localProvider}
          onProviderChange={handleProviderChange}
          providers={providers}
          loading={isGenerateLoading}
          error={(data?.error as string) || null}
          generateDisabled={groupRunLocked}
          status={status}
          onGenerate={(params) => {
            void handleGenerate(params);
          }}
          placeholder={
            localProvider === "baidu-lipsync-p" &&
            localVideoMode === "video-to-video" &&
            (predecessorMedia.audios?.length ?? 0) === 0
              ? t("videoNode.talking")
              : t("videoNode.prompt")
          }
          enableSlashMenu
          slashScene="video"
          slashTagLabel={(data?.slashTagLabel as string) ?? null}
          slashPresetId={(data?.slashPresetId as string) ?? null}
          onSlashTagLabelChange={(label, options) =>
            updateNode(
              id,
              { slashTagLabel: label ?? undefined },
              options?.skipHistory ? { skipHistory: true } : undefined,
            )
          }
          onSlashPresetIdChange={(presetId) =>
            updateNode(id, { slashPresetId: presetId ?? undefined })
          }
          videoAspectRatio={localVideoAspectRatio}
          onVideoAspectRatioChange={handleVideoAspectRatioChange}
          videoDuration={localVideoDuration}
          onVideoDurationChange={handleVideoDurationChange}
          videoResolution={localVideoResolution}
          onVideoResolutionChange={handleVideoResolutionChange}
          videoMode={localVideoMode}
          onVideoModeChange={handleVideoModeChange}
          videoHasSound={localVideoHasSound}
          onVideoHasSoundChange={handleVideoHasSoundChange}
          videoOutputFormat={localOutputFormat}
          onVideoOutputFormatChange={handleVideoOutputFormatChange}
          videoDraftMode={localVideoDraftMode}
          onVideoDraftModeChange={isDraftFinalNode ? undefined : handleVideoDraftModeChange}
          draftFinal={
            isDraftFinalNode
              ? { onBackToDraft: locateDraftSource }
              : undefined
          }
          voice={
            localProvider === "baidu-lipsync-p"
              ? localLipSyncVoiceId
              : undefined
          }
          onVoiceChange={
            localProvider === "baidu-lipsync-p"
              ? (value) => {
                  setLocalLipSyncVoiceId(value);
                  updateNode(id, { lipSyncVoiceId: value });
                  saveVideoConfig({ lipSyncVoiceId: value });
                }
              : undefined
          }
          videoConnectedImageCount={connectedImageCount}
          videoConnectedVideoCount={connectedVideoCount}
          videoConnectedAudioCount={connectedVideoInputCounts.audioCount}
          predecessorInfo={
            hasInputs
              ? {
                  total: allInputs.length,
                  completed: completedInputs.length,
                  hasUnfinished: hasUnfinishedInputs,
                }
              : undefined
          }
          canGenerate={canGenerate}
          predecessorMedia={predecessorMedia}
          enableAtMenu
          showVideoPredecessors={referenceCaps.video}
          showAudioPredecessors={referenceCaps.audio}
          onPredecessorMediaOrderChange={(mediaOrder) =>
            updateNode(id, buildPredecessorNodeOrderData(mediaOrder))
          }
          onDeletePredecessorUrl={
            isReadOnly
              ? undefined
              : (url) => {
                  const sourceInput = completedInputs.find((inp) => {
                    const items = parseMediaObjects(inp.result as string);
                    return items.some((obj) => obj.url === url);
                  });
                  if (!sourceInput) return;
                  requestDeleteIncomingEdges({
                    deleteElements,
                    edges: getEdges(),
                    sourceNodeId: sourceInput.nodeId,
                    targetNodeId: id,
                  });
                }
          }
        />
      )}

      {/* 视频预览 Lightbox */}
      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type="video"
        urls={videoUrls}
        nodeName={displayName}
      />

      {draftFinal.dialogMeta ? (
        <DraftFinalConfirmDialog
          channel={draftFinal.dialogMeta.channel}
          alreadyGenerated={draftFinal.alreadyGenerated}
          submitting={draftFinal.submitting}
          defaultOutputFormat={localOutputFormat === "mov" ? "mov" : "mp4"}
          onCancel={draftFinal.close}
          onConfirm={(format) => void draftFinal.submit(format)}
        />
      ) : null}
    </div>
  );
});
