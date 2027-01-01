import { usePromptDraft } from "@canvas/hooks/flow/usePromptDraft";
import { useMemo, useEffect, useState, memo, useCallback, useRef } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import {
  NodeOperationPanel,
  type NodeConfigChangeMeta,
  type NodeOperationGenerateParams,
} from "@canvas/components/flow/NodeOperationPanel";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateImage } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useRegisterGroupRunDraft } from "@canvas/hooks/flow/useRegisterGroupRunDraft";
import { outcomeFromGenerateError } from "@canvas/lib/flow/groupRunLiveDraft";
import { estimateNodeFromSnapshot } from "@canvas/lib/flow/groupRunSubmit";
import { requireFlushBeforeBind } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { dispatchGenerationTaskBind } from "@canvas/lib/flow/toCanvasCommands";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import { useUpdateFlowProject } from "@canvas/hooks/api/useFlow";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { GENERATION_RESULT_LIMIT, isGenerationResultLimitReached } from "@canvas/lib/flow/generationResultLimit";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import {
  expandedMediaIdentity,
  loadDetachedResultPrompt,
  withoutExpandedMediaObject,
} from "@canvas/lib/flow/detachedResultPrompt";
import { buildPredecessorNodeOrderData, processPredecessorData } from "@canvas/lib/predecessor.utils";
import { Image as ImageIcon, ArrowUpRight } from "lucide-react";
import { NodeEmptyIcon } from "@canvas/components/flow/NodeEmptyIcon";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeResultCountBadge } from "@canvas/components/flow/NodeResultCountBadge";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import {
  calculateNodeDimensionsByAspectRatio,
  failedGenerationNodePatch,
} from "@canvas/lib/flow/node-utils";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { formatPromptForAI } from "@canvas/lib/utils";
import { resolveSlashImagePresetIdFromLabel } from "@canvas/lib/flow/slash-image-presets";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { useExpandedMediaPresence } from "@canvas/hooks/flow/useExpandedMediaPresence";
import {
  expandedBottomClearanceStyle,
  getExpandedResultFrameStyle,
} from "@canvas/lib/flow/expandedResultLayout";
import { usePersistNodeOperationDraft, useNodeOperationDraftOmitKeys } from "@canvas/hooks/flow/node/usePersistNodeOperationDraft";
import {
  NodeDrawingCanvas,
  type DrawingTool,
} from "@canvas/components/flow/NodeDrawingCanvas";
import { DrawingToolbar } from "@canvas/components/flow/DrawingToolbar";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { ImageCropper } from "@canvas/components/flow/ImageCropper";
import { CropToolbar } from "@canvas/components/flow/CropToolbar";
import { GridCropToolbar } from "@canvas/components/flow/GridCropToolbar";
import { GridCropper } from "@canvas/components/flow/GridCropper";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { ViewportMediaGate } from "@canvas/components/flow/ViewportMediaGate";
import { AssetMetaDialog } from "@canvas/components/flow/AssetMetaDialog";
import { useFlowAddNodeFromContext, withToolCause } from "@canvas/hooks/flow/useFlowAddNode";
import {
  useMediaNodeActions,
  createUpdateSingleNode,
} from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useDrawingTools } from "@canvas/hooks/flow/node/useDrawingTools";
import { useCropTools } from "@canvas/hooks/flow/node/useCropTools";
import { useHdEnhanceTools } from "@canvas/hooks/flow/node/useHdEnhanceTools";
import { useExpandTools } from "@canvas/hooks/flow/node/useExpandTools";
import { useMultiAngleTools } from "@canvas/hooks/flow/node/useMultiAngleTools";
import { useExpandImageLayout } from "@canvas/hooks/flow/node/useExpandImageLayout";
import { useReversePromptTools } from "@canvas/hooks/flow/node/useReversePromptTools";
import { imageNodeToolbarLayout } from "@canvas/lib/flow/imageNodeToolbar";
import { useImageNodeContextAction } from "@canvas/hooks/flow/node/useImageNodeContextAction";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import {
  NODE_DEFAULT_WIDTH,
  NODE_DEFAULT_HEIGHT,
  getNodeTypeDefaultName,
} from "@canvas/lib/flow/constants";
import { resolveImageReferenceMax } from "@canvas/lib/flow/imageReferenceLimit";
import { isPaymentUnlockGatedProviderBlocked } from "@canvas/lib/flow/paymentUnlockGate";
import { useNodeGenerationState } from "@canvas/hooks/flow/node/useNodeGenerationState";
import { useNodeGenerateLoading } from "@canvas/hooks/flow/node/useNodeGenerateLoading";
import { usePaymentUnlock } from "@canvas/hooks/api/useCredits";
import {
  getLastNodeConfig,
  pickInheritedProviderId,
  resolveInheritedImageConfig,
  saveLastNodeConfig,
  type ImageNodeConfig,
} from "@canvas/lib/flow/nodeConfigDefaults";
import type { ImageResolution } from "@canvas/constants/generation.constants";
import { supportsYouchuanNative2kToggle } from "@canvas/lib/generation/youchuanNative2k";
import { HdEnhancePanel } from "@canvas/components/flow/HdEnhancePanel";
import { ReversePromptPanel } from "@canvas/components/flow/ReversePromptPanel";
import { useColorLutTools } from "@canvas/hooks/flow/node/useColorLutTools";
import { ColorLutToolPanel } from "@canvas/components/flow/color-lut/ColorLutToolPanel";
import { ColorLutPreviewOverlay } from "@canvas/components/flow/color-lut/ColorLutPreviewOverlay";
import { ExpandToolbar } from "@canvas/components/flow/ExpandToolbar";
import { ExpandFrame } from "@canvas/components/flow/ExpandFrame";
import { MultiAnglePanel } from "@canvas/components/flow/MultiAnglePanel";
import type {
  HdEnhanceModel,
  HdEnhanceResolution,
} from "@canvas/hooks/flow/node/useHdEnhanceTools";

export const ImageNode = memo(function ImageNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const {
    updateNode,
    projectId,
    isReadOnly,
    dispatchCommand,
    flushCommands,
    groupRuns,
  } = useFlowContext();
  const { providers } = useProvidersByType("image");
  const generateImageMutation = useCanvasGenerateImage();
  const { setNodes, setEdges, fitView, getEdges, getNodes, deleteElements } = useReactFlow();
  const updateProjectMutation = useUpdateFlowProject();
  const [isAssetMetaDialogOpen, setIsAssetMetaDialogOpen] = useState(false);

  // ✅ 使用本地状态存储编辑中的数据（不自动保存）
  const [localPrompt, setLocalPrompt, promptRevision] = usePromptDraft(data?.prompt);
  const [localProvider, setLocalProvider] = useState(
    (data?.provider as string) || "",
  );
  const [localAspectRatio, setLocalAspectRatio] = useState(
    (data?.aspectRatio as string) || "",
  );
  const [localResolution, setLocalResolution] = useState(
    (data?.resolution as string) || "",
  );
  const [localQuality, setLocalQuality] = useState(
    (data?.quality as string) || "",
  );
  const [localBackground, setLocalBackground] = useState(
    (data?.background as string) || "",
  );

  // 「上一次有效配置」候选（仅对新建空节点生效；providers 加载后再按 provider 校验应用）
  const [inheritedConfig] = useState(() => getLastNodeConfig("imageNode"));
  const [isFreshNode] = useState(
    () =>
      data?.inheritLastNodeConfig === true &&
      !data?.provider &&
      !data?.result &&
      (((data?.status as string) ?? "idle") === "idle"),
  );
  const { omitKeys, markAuto, markUser } = useNodeOperationDraftOmitKeys();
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

  const generationState = useNodeGenerationState({
    kind: "image",
    nodeId: id,
    prompt: localPrompt,
    slashTagLabel: (data?.slashTagLabel as string) ?? null,
    data,
    getNodes,
  });

  const allInputs = generationState.allInputs;
  const completedInputs = generationState.completedInputs;
  const hasInputs = generationState.hasInputs;
  const hasUnfinishedInputs = generationState.hasUnfinished;
  const predecessorMedia = generationState.mediaData;
  const autoImageMode = generationState.autoMode;
  const canGenerate = generationState.canGenerate;
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;

  const { data: paymentUnlock } = usePaymentUnlock();

  // ✅ localName: 优先使用 data.name（从数据库加载），如果用户正在编辑则使用本地状态
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const [localName, setLocalName] = useState((data?.name as string) || getNodeTypeDefaultName("imageNode"));
  const [isEditingName, setIsEditingName] = useState(false);

  // 当数据从数据库加载时，如果用户没有正在编辑，则更新 localName
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  // ✅ 从 data 读取生成相关的状态（这些由后端更新）
  const status = (data?.status as string) || "idle";
  const isGenerateLoading = useNodeGenerateLoading(
    generateImageMutation.isPending,
    status,
  );
  const result = data?.result as string | undefined;

  // ✅ 从 result 解析图片对象数组（直接使用对象格式）
  const imageObjects = useMemo(() => parseMediaObjects(result), [result]);
  useImageNodeContextAction(id, !isReadOnly, (action) => {
    if (action === "createAsset") {
      setIsAssetMetaDialogOpen(true);
      return;
    }
    if (
      imageObjects.length > 0 &&
      imageObjects[0]?.url &&
      projectId !== "new"
    ) {
      updateProjectMutation.mutate(
        {
          projectId,
          cover_url: imageObjects[0]?.url,
        },
        {
          onSuccess: () => {
            toast.success(t("imageNode.coverOk"));
          },
          onError: (error) => {
            toast.error(
              t("imageNode.coverFailed", {
                message:
                  error instanceof Error
                    ? error.message
                    : t("imageNode.unknown"),
              }),
            );
          },
        },
      );
    }
  });

  const imageCount = imageObjects.length;
  const imageUrls = useMemo(
    () => imageObjects.map((obj) => obj.url),
    [imageObjects],
  );

  // ✅ 根据生成结果的实际尺寸调整节点大小（只在首次获取结果时计算一次）
  useEffect(() => {
    if (imageObjects.length === 0) return;

    // 只处理第一张图片的尺寸
    const firstImageUrl = imageObjects[0]?.url;
    if (!firstImageUrl) return;

    // 如果已经计算过尺寸（lastResizedImageUrl 存在），不再重新计算
    // 这样用户手动调整或选择其他图片时，不会覆盖用户的调整
    const lastResizedImageUrl = data?.lastResizedImageUrl as string | undefined;
    if (lastResizedImageUrl) {
      return;
    }

    let cancelled = false;

    const tryLoadImage = (
      src: string,
    ): Promise<{ w: number; h: number } | null> =>
      new Promise((resolve) => {
        const img = new window.Image();
        img.onload = () =>
          resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = src;
      });

    void (async () => {
      const direct = await tryLoadImage(firstImageUrl);
      let size = direct;
      if (!size) {
        const accessibleUrl = await getOssAccessibleUrl(firstImageUrl).catch(
          () => firstImageUrl,
        );
        size = await tryLoadImage(accessibleUrl || firstImageUrl);
      }

      if (cancelled || !size || size.w <= 0 || size.h <= 0) {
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
        lastResizedImageUrl: firstImageUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [imageObjects, id, updateNode, data?.lastResizedImageUrl]);

  // ✅ 展开状态：默认收起，只显示第一张图片
  const isExpanded =
    data?.isExpanded !== undefined ? (data.isExpanded as boolean) : false;
  const { mounted: extrasMounted, placed: extrasPlaced } =
    useExpandedMediaPresence(isExpanded);

  const sourceAssetIds = useMemo(
    () =>
      imageObjects
        .map((obj) => obj.assetId)
        .filter((assetId): assetId is string => !!assetId),
    [imageObjects],
  );
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);

  /** Fabric 底图异步加载完成前禁用保存（须在 useDrawingTools 之上声明以传入 onPenToolOpen） */
  const [drawingBackgroundReady, setDrawingBackgroundReady] = useState(false);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>("pen");
  const [drawingHistory, setDrawingHistory] = useState({
    canUndo: false,
    canRedo: false,
  });
  const { addNode, addNodeAfter } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const nodes = getNodes();

  const actions = useMediaNodeActions({
    urls: imageUrls,
    fileTypeLabel: "image",
    previewType: "image",
    nodeName: displayName,
  });
  const drawing = useDrawingTools({
    nodeId: id,
    projectId,
    sourceAssetIds,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
    onPenToolOpen: () => {
      setDrawingBackgroundReady(false);
      setDrawingTool("pen");
      setDrawingHistory({ canUndo: false, canRedo: false });
    },
  });
  const crop = useCropTools({
    nodeId: id,
    imageUrls,
    sourceAssetIds,
    projectId,
    NODE_DEFAULT_WIDTH,
    fitView,
    nodes,
    addNode,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const hd = useHdEnhanceTools({
    nodeId: id,
    projectId,
    imageObjects,
    fitView,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const expand = useExpandTools({
    nodeId: id,
    projectId,
    imageObjects,
    preferredProvider: localProvider,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const multiAngle = useMultiAngleTools({
    nodeId: id,
    projectId,
    imageObjects,
    imageWidth: 0,
    imageHeight: 0,
    provider: localProvider,
    aspectRatio: localAspectRatio,
    resolution: localResolution,
    quality: localQuality || undefined,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const reversePrompt = useReversePromptTools({
    nodeId: id,
    projectId,
    imageObjects,
    fitView,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const colorLut = useColorLutTools({
    nodeId: id,
    kind: "image",
    selected: Boolean(selected),
    projectId,
    mediaObjects: imageObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });

  const {
    isDrawingMode,
    isSavingDrawing,
    drawingCanvasRef,
    handlePenTool,
    handleCloseDrawing,
    handleSaveDrawing,
  } = drawing;
  const {
    isCropMode,
    cropImageUrl,
    isCropProcessing,
    cropCanvasRef,
    handleCropTool,
    handleCloseCrop,
    handleSaveCrop,
    isGridCropMode,
    gridCropImageUrl,
    gridCropMode,
    confirmGridCropMode,
    gridCropReady,
    gridCropSelected,
    setGridCropSelected,
    isGridCropProcessing,
    handleGridCropTool,
    handleCloseGridCrop,
    handleGridCropSelectAll,
    handleSaveGridCrop,
  } = crop;
  const { isHdLoading, submitHdEnhance } = hd;
  const {
    isExpandMode,
    isExpandBusy,
    expandImageUrl,
    frame: expandFrame,
    aspect: expandAspect,
    resolution: expandResolution,
    imageCount: expandImageCount,
    providerId: expandProviderId,
    setProviderId: setExpandProviderId,
    isExpandSubmitting,
    naturalSize: expandNaturalSize,
    handleExpandTool,
    handleCloseExpand,
    setAspect: setExpandAspect,
    setResolution: setExpandResolution,
    setImageCount: setExpandImageCount,
    setFrame: setExpandFrame,
    submitExpand,
  } = expand;
  const {
    isMultiAngleMode,
    state: multiAngleState,
    generateDisabled: multiAngleGenerateDisabled,
    open: openMultiAngle,
    close: closeMultiAngle,
    setState: setMultiAngleState,
    reset: resetMultiAngle,
    submit: submitMultiAngle,
  } = multiAngle;
  const {
    isReversePromptLoading,
    isReversePromptPanelOpen,
    reversePromptProvider,
    setReversePromptProvider,
    openReversePromptPanel,
    closeReversePromptPanel,
    submitReversePrompt,
  } = reversePrompt;
  const [isHdDialogOpen, setIsHdDialogOpen] = useState(false);
  const [hdModel, setHdModel] = useState<HdEnhanceModel>("Standard V2");
  const [hdResolution, setHdResolution] = useState<HdEnhanceResolution>("2K");
  const expandNodeRootRef = useRef<HTMLDivElement>(null);
  const expandImageAreaRef = useRef<HTMLDivElement>(null);
  const { displaySize: expandDisplaySize, imageOffset: expandImageOffset } =
    useExpandImageLayout(
      isExpandMode,
      expandNaturalSize,
      expandImageAreaRef,
      expandNodeRootRef,
    );
  const {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreenTool,
    handleDownloadTool,
    isDownloadLoading,
  } = actions;

  const handleLightboxClose = useCallback(() => {
    setIsLightboxOpen(false);
  }, [setIsLightboxOpen]);

  // ✅ 画笔相关状态（工具 Hook 不包含这些 UI 状态）
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [strokeColor, setStrokeColor] = useState("#FF0000"); // 默认红色

  // ✅ 裁剪比例状态
  const [cropAspectRatio, setCropAspectRatio] = useState<number | undefined>(
    undefined,
  );
  const detachedNodeGap = 240;

  // 点空白画布会取消选中，画笔随之退出并清掉笔迹，不再确认。
  // 其他模式仍在取消选中时退出。扩图模式不对齐：仅工具栏关闭 / 互斥工具退出。
  useEffect(() => {
    if (!selected) {
      if (isDrawingMode) {
        handleCloseDrawing(true, { confirm: false });
        return;
      }
      if (isCropMode) {
        handleCloseCrop();
      }
      if (isGridCropMode) {
        handleCloseGridCrop();
      }
      if (isMultiAngleMode) {
        closeMultiAngle();
      }
    }
  }, [
    selected,
    isDrawingMode,
    isCropMode,
    isGridCropMode,
    isMultiAngleMode,
    handleCloseDrawing,
    handleCloseCrop,
    handleCloseGridCrop,
    closeMultiAngle,
  ]);

  // ✅ 当绘图模式或裁剪模式改变时，更新节点的可拖拽状态
  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === id) {
          return {
            ...node,
            draggable:
              !isDrawingMode &&
              !isCropMode &&
              !isGridCropMode &&
              !isExpandMode &&
              !colorLut.isColorLutMode,
          };
        }
        return node;
      }),
    );
  }, [isDrawingMode, isCropMode, isGridCropMode, isExpandMode, colorLut.isColorLutMode, id, setNodes]);

  // 对齐竞品：扩图模式仅工具栏关闭退出；Esc / 点画布取消选中不退出

  // ✅ 初始化本地状态：仅在 providers 变化时设置默认值
  // 使用函数式更新确保不会产生级联渲染
  useEffect(() => {
    if (providers.length === 0) return;

    // 解析本次落地的 provider：已保存值优先，其次校验通过的缓存值，最后回退默认。
    // 缓存 provider 已下架/无效时直接忽略，绝不让无效值进入 local state / data。
    const dataProvider = data?.provider as string | undefined;
    const inheritedProviderId = isFreshNode
      ? pickInheritedProviderId(inheritedConfig?.provider, providers)
      : undefined;
    const resolvedProviderId =
      dataProvider && providers.some((p) => p.id === dataProvider)
        ? dataProvider
        : (inheritedProviderId ?? providers[0].id);
    const resolvedProvider =
      providers.find((p) => p.id === resolvedProviderId) ?? providers[0];

    // 仅保留被最终 provider 支持的缓存设置字段
    const inherited: ImageNodeConfig = isFreshNode
      ? resolveInheritedImageConfig(inheritedConfig, resolvedProvider)
      : {};

    queueMicrotask(() => {
      setLocalProvider((current) =>
        current && providers.some((p) => p.id === current)
          ? current
          : resolvedProviderId,
      );

      setLocalAspectRatio((current) => {
        if (current) return current;
        if (inherited.aspectRatio) return inherited.aspectRatio;
        if (!resolvedProvider.supportedImageAspectRatios?.length) return current;
        return resolvedProvider.supportedImageAspectRatios[0].value;
      });

      setLocalResolution((current) => {
        if (supportsYouchuanNative2kToggle(resolvedProvider)) {
          if (current === "hd" || current === "default") return current;
          if (
            inherited.resolution === "hd" ||
            inherited.resolution === "default"
          ) {
            return inherited.resolution;
          }
          return "hd";
        }
        if (current) return current;
        if (inherited.resolution) return inherited.resolution;
        if (!resolvedProvider.supportedImageResolutions?.length) return current;
        const prefer2k = resolvedProvider.supportedImageResolutions.find(
          (r) => r === "2K",
        );
        return prefer2k || resolvedProvider.supportedImageResolutions[0];
      });

      setLocalQuality((current) => {
        if (current) return current;
        return inherited.quality ?? current;
      });

      setLocalBackground((current) => {
        if (current) return current;
        return inherited.background ?? current;
      });
    });
  }, [providers, data?.provider, isFreshNode, inheritedConfig]);

  // 未付费解锁时，受控模型不可用：已选中则自动切到第一个未被门控的提供商
  useEffect(() => {
    if (providers.length === 0) return;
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

  // 用户主动修改底部配置时，立即记忆当前完整有效配置（不必等点击生成）。
  // 仅保存生成相关字段，不含 prompt/result/status 等内容与运行时字段。
  const saveImageConfig = useCallback(
    (overrides: Partial<ImageNodeConfig>) => {
      saveLastNodeConfig("imageNode", {
        provider: localProvider,
        aspectRatio: localAspectRatio,
        resolution: localResolution,
        imageCount: 1,
        quality: localQuality || undefined,
        background: localBackground || undefined,
        ...overrides,
      });
    },
    [
      localProvider,
      localAspectRatio,
      localResolution,
      localQuality,
      localBackground,
    ],
  );

  const handleProviderChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("provider");
      else markUser("provider");
      setLocalProvider(value);
      if (meta?.source !== "auto") saveImageConfig({ provider: value });
    },
    [markAuto, markUser, saveImageConfig],
  );
  const handleAspectRatioChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("aspectRatio");
      else markUser("aspectRatio");
      setLocalAspectRatio(value);
      if (meta?.source !== "auto") saveImageConfig({ aspectRatio: value });
    },
    [markAuto, markUser, saveImageConfig],
  );
  const handleResolutionChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("resolution");
      else markUser("resolution");
      setLocalResolution(value);
      if (meta?.source !== "auto") saveImageConfig({ resolution: value });
    },
    [markAuto, markUser, saveImageConfig],
  );
  const handleQualityChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("quality");
      else markUser("quality");
      setLocalQuality(value);
      if (meta?.source !== "auto") saveImageConfig({ quality: value || undefined });
    },
    [markAuto, markUser, saveImageConfig],
  );
  const handleBackgroundChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("background");
      else markUser("background");
      setLocalBackground(value);
      if (meta?.source !== "auto") {
        saveImageConfig({ background: value || undefined });
      }
    },
    [markAuto, markUser, saveImageConfig],
  );

  // 写回 node.data：虚拟化卸载后重挂载才能还原用户选择，而不是再跑一遍默认值/自动修正
  usePersistNodeOperationDraft(
    id,
    updateNode,
    data,
    {
      provider: localProvider,
      prompt: localPrompt,
      config: {
        aspectRatio: localAspectRatio,
        resolution: localResolution,
        imageCount: 1,
        quality: localQuality,
        background: localBackground,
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
    const effectivePrompt = params?.effectivePrompt;
    const orderedPredecessorImages = params?.predecessorImages;
    if (isReadOnly) {
      return { status: "skipped" };
    }
    if (!localProvider) {
      toast.error(tTools("toast.needModel"));
      return { status: "skipped" };
    }
    if (!canGenerate) {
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

    if (generateImageMutation.isPending) {
      return { status: "skipped" };
    }

    if (isGenerationResultLimitReached(imageObjects.length)) {
      toast.warning(t("maxResultsFixed", { count: GENERATION_RESULT_LIMIT }));
      return { status: "skipped" };
    }

    try {
      writeNode(id, { status: "pending", error: undefined });

      const userPromptLine = (params?.userPromptLine ?? localPrompt).trim();

      const slashPresetIdResolved =
        (params?.slashPresetId?.trim() ||
          (typeof data?.slashPresetId === "string" && data.slashPresetId.trim()) ||
          resolveSlashImagePresetIdFromLabel(data?.slashTagLabel as string)) ||
        undefined;

      // ✅ 统一从 processPredecessorData 获取数据
      const { texts, images, inputAssetIds } = processPredecessorData(
        completedInputs,
        {
          collectImages: true,
          getNodes, // 传入 getNodes 函数以便检查 uploadedFileType
          imageOrder: orderedPredecessorImages,
          imageNodeOrder: params?.predecessorImageNodeIds,
        },
      );

      if (autoImageMode === "image-to-image" && images.length > 0) {
        const maxRefs = resolveImageReferenceMax(
          providers.find((provider) => provider.id === localProvider),
        );
        if (images.length > maxRefs) {
          toast.error(t("imageNode.maxRefs", { count: maxRefs }));
          writeNode(id, {
            status,
            error: typeof data?.error === "string" ? data.error : undefined,
          });
          return { status: "skipped" };
        }
      }

      // 📝 拼接：前置文本 + 当前节点（有 / 指令时只拼用户补充行，模板由服务端拼接）
      const textParts = [...texts];
      const promptInput =
        slashPresetIdResolved != null && slashPresetIdResolved !== ""
          ? userPromptLine
          : effectivePrompt !== undefined && effectivePrompt !== ""
            ? effectivePrompt
            : userPromptLine;
      if (promptInput) {
        textParts.push(promptInput);
      }

      const finalPrompt = textParts.join(", ");

      if (!slashPresetIdResolved && !finalPrompt.trim()) {
        toast.error(tTools("toast.promptRequired"));
        return { status: "skipped" };
      }
      if (hasUnfilledPromptArgument(finalPrompt)) {
        toast.error(tTools("toast.unfilledArgument"));
        return { status: "skipped" };
      }

      if (userPromptLine !== localPrompt.trim()) {
        setLocalPrompt(userPromptLine);
      }

      // ✅ 生成开始时：保存用户的编辑数据
      writeNode(id, {
        prompt: userPromptLine,
        provider: localProvider,
        aspectRatio: localAspectRatio,
        resolution: localResolution,
        imageMode: autoImageMode,
        imageCount: 1,
        quality: localQuality || undefined,
        background: localBackground || undefined,
        ...buildPredecessorNodeOrderData({
          imageNodeIds: params?.predecessorImageNodeIds,
          videoNodeIds: params?.predecessorVideoNodeIds,
        }),
      });

      // 记忆本次有效生成配置，供新建同类型节点继承（仅生成相关字段，不含 prompt/result）
      saveLastNodeConfig("imageNode", {
        provider: localProvider,
        aspectRatio: localAspectRatio,
        resolution: localResolution,
        imageCount: 1,
        quality: localQuality || undefined,
        background: localBackground || undefined,
      });

      // 先把任务号落在节点上再提交。刷新发生在请求返回前，也能对上这条任务。
      const taskId = `local-${crypto.randomUUID()}`;
      writeNode(id, { status: "pending", task_id: taskId, error: undefined });

      // 调用生成 API（/ 指令模板由服务端拼接；prompt 为 flow 侧整段不含模板正文）
      const flushed = await requireFlushBeforeBind(flushCommands);
      if (!flushed) {
        throw new Error(t("textNode.saveFailed"));
      }
      const result = await generateImageMutation.mutateAsync({
        provider: localProvider,
        prompt: formatPromptForAI(finalPrompt),
        aspectRatio: localAspectRatio || undefined,
        resolution: (localResolution as ImageResolution) || undefined,
        mode: autoImageMode,
        imageCount: 1,
        quality:
          localQuality === "low" ||
          localQuality === "medium" ||
          localQuality === "high" ||
          localQuality === "xhigh" ||
          localQuality === "max"
            ? localQuality
            : undefined,
        background:
          localBackground === "auto" ||
          localBackground === "transparent" ||
          localBackground === "opaque"
            ? localBackground
            : undefined,
        inputImages:
          autoImageMode === "image-to-image" && images.length > 0
            ? images
            : undefined,
        inputAssetIds: inputAssetIds.length > 0 ? inputAssetIds : undefined,
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: id,
        taskId,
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
      writeNode(id, failedGenerationNodePatch(currentResult ?? result, errorMessage));
      return outcomeFromGenerateError(err);
    }
  };

  const { data: pricingRules } = usePricing();
  const groupRunLocked = Boolean(groupRuns?.some((run) => run.blockedNodeIds.includes(id)));
  useRegisterGroupRunDraft(id, {
    toolBusy:
      isDrawingMode ||
      isCropMode ||
      isGridCropMode ||
      isExpandMode ||
      isHdDialogOpen ||
      colorLut.isColorLutMode,
    canSubmit: !isReadOnly && canGenerate,
    estimate: estimateNodeFromSnapshot(
      {
        type: "imageNode",
        data: {
          provider: localProvider,
          prompt: localPrompt,
          imageCount: 1,
          resolution: localResolution,
          quality: localQuality,
        },
      },
      pricingRules,
      providers,
    ),
    submit: () => {
      groupSkipHistoryRef.current = true;
      return handleGenerate({
        predecessorImages: predecessorMedia.images,
        predecessorImageNodeIds: predecessorMedia.imageNodeIds,
        predecessorVideoNodeIds: predecessorMedia.videoNodeIds,
      });
    },
  });

  const detachingExpandedResultRef = useRef(new Set<string>());
  const handleCreateExpandedImageAsNewNode = useCallback(
    (expandedIndex: number) => {
      const targetIndex = expandedIndex + 1;
      const targetObject = imageObjects[targetIndex];
      if (!targetObject) return;
      const detachKey = expandedMediaIdentity(targetObject);
      if (detachingExpandedResultRef.current.has(detachKey)) return;
      detachingExpandedResultRef.current.add(detachKey);

      void (async () => {
        try {
          const generatedPrompt = await loadDetachedResultPrompt(
            targetObject.assetId,
            "image",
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

          addNode("imageNode", newPosition, {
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
    [addNode, detachedNodeGap, getNodes, id, imageObjects, updateNode],
  );

  const expandContainSize = useMemo(() => {
    if (
      !expandNaturalSize ||
      expandDisplaySize.width <= 0 ||
      expandDisplaySize.height <= 0
    ) {
      return null;
    }
    const scale = Math.min(
      expandDisplaySize.width / expandNaturalSize.width,
      expandDisplaySize.height / expandNaturalSize.height,
    );
    const displayWidth = expandNaturalSize.width * scale;
    const displayHeight = expandNaturalSize.height * scale;
    return { displayWidth, displayHeight };
  }, [expandDisplaySize, expandNaturalSize]);

  const expandFrameReady = Boolean(
    isExpandMode &&
      expandNaturalSize &&
      expandContainSize &&
      expandImageUrl,
  );

  return (
    <div
      ref={expandNodeRootRef}
      className={`relative flex flex-col gap-3 overflow-visible ${
        !selected ||
        isDrawingMode ||
        isCropMode ||
        isGridCropMode ||
        isExpandMode
          ? "nopan"
          : ""
      }`}
      style={{
        width: width || NODE_DEFAULT_WIDTH,
        minWidth: width || NODE_DEFAULT_WIDTH,
        height: height || NODE_DEFAULT_HEIGHT,
        minHeight: height || NODE_DEFAULT_HEIGHT,
        transition: "width 0.3s ease, height 0.3s ease",
        ...expandedBottomClearanceStyle(
          imageObjects.length,
          height || NODE_DEFAULT_HEIGHT,
          extrasMounted,
        ),
      }}
    >
      {/* NodeResizer - 扩图模式改由 ExpandFrame 手柄控制，隐藏避免冲突 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={selected && !isReadOnly && !isExpandMode && !isGridCropMode}
        keepAspectRatio={imageObjects.length > 0}
      />

      {/* 扩图画布挂在节点根上（节点外），不被 Card overflow 裁切 */}
      {expandFrameReady && expandNaturalSize && expandContainSize && (
          <ExpandFrame
            imageUrl={expandImageUrl}
            imageWidth={expandNaturalSize.width}
            imageHeight={expandNaturalSize.height}
            displayWidth={expandContainSize.displayWidth}
            displayHeight={expandContainSize.displayHeight}
            imageOffset={expandImageOffset}
            frame={expandFrame}
            aspect={expandAspect}
            onFrameChange={setExpandFrame}
          />
        )}

      {isExpandMode && expandImageUrl && (
        <ExpandToolbar
          aspect={expandAspect}
          resolution={expandResolution}
          imageCount={expandImageCount}
          providerId={expandProviderId}
          onProviderChange={setExpandProviderId}
          isSubmitting={isExpandSubmitting}
          disabled={isExpandSubmitting || !expandNaturalSize}
          onAspectChange={setExpandAspect}
          onResolutionChange={setExpandResolution}
          onImageCountChange={setExpandImageCount}
          onGenerate={() => submitExpand()}
          onClose={handleCloseExpand}
        />
      )}

      {/* 节点工具栏 - 绝对定位在节点上方，标题栏上方 */}
      {showSingle &&
        !isReadOnly &&
        !isDrawingMode &&
        !isCropMode &&
        !isGridCropMode &&
        !isExpandBusy &&
        imageCount > 0 && (
          <NodeToolbar
            selected={showSingle}
            activeItems={[
              ...(isMultiAngleMode ? ["multiAngle"] : []),
              ...(colorLut.isColorLutMode ? ["colorLut"] : []),
            ]}
            items={
              imageNodeToolbarLayout({
                hasImages: imageObjects.length > 0,
                canMultiAngle: !isReadOnly && imageObjects.length > 0,
              }).items
            }
            overflowItems={
              imageNodeToolbarLayout({
                hasImages: imageObjects.length > 0,
                canMultiAngle: !isReadOnly && imageObjects.length > 0,
              }).overflowItems
            }
            loadingItems={[
              ...(isHdLoading ? ["hd"] : []),
              ...(isReversePromptLoading ? ["reversePrompt"] : []),
              ...(isDownloadLoading ? ["download"] : []),
              ...(colorLut.isBusy ? ["colorLut"] : []),
            ]}
            disabledItems={[
              ...(colorLut.unsupportedHint ? ["colorLut"] : []),
            ]}
            itemHints={colorLut.unsupportedHint ? { colorLut: colorLut.unsupportedHint } : {}}
            onItemClick={(itemId) => {
              switch (itemId) {
                case "hd":
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  colorLut.close();
                  setIsHdDialogOpen(true);
                  break;
                case "colorLut":
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  setIsHdDialogOpen(false);
                  colorLut.open();
                  break;
                case "expand":
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isMultiAngleMode) closeMultiAngle();
                  setIsHdDialogOpen(false);
                  colorLut.close();
                  void handleExpandTool();
                  break;
                case "multiAngle":
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isExpandMode) handleCloseExpand();
                  setIsHdDialogOpen(false);
                  colorLut.close();
                  openMultiAngle();
                  break;
                case "reversePrompt":
                  openReversePromptPanel();
                  break;
                case "pen":
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  if (isGridCropMode) handleCloseGridCrop();
                  colorLut.close();
                  handlePenTool();
                  break;
                case "crop":
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  colorLut.close();
                  handleCropTool();
                  break;
                case "gridCrop":
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  colorLut.close();
                  handleGridCropTool();
                  break;
                case "download":
                  handleDownloadTool();
                  break;
                case "fullscreen":
                  handleFullscreenTool();
                  break;
                case "setCover":
                  // 设置封面：使用第一张图片
                  if (
                    imageObjects.length > 0 &&
                    imageObjects[0]?.url &&
                    projectId !== "new"
                  ) {
                    updateProjectMutation.mutate(
                      {
                        projectId,
                        cover_url: imageObjects[0]?.url,
                      },
                      {
                        onSuccess: () => {
                          toast.success(t("imageNode.coverOk"));
                        },
                        onError: (error) => {
                          toast.error(
                            t("imageNode.coverFailed", {
                              message:
                                error instanceof Error
                                  ? error.message
                                  : t("imageNode.unknown"),
                            }),
                          );
                        },
                      },
                    );
                  }
                  break;
                case "createAsset":
                  // 打开创建资产弹窗
                  setIsAssetMetaDialogOpen(true);
                  break;
              }
            }}
          />
        )}

      {/* 裁剪工具栏 - 显示在节点工具栏的位置 */}
      {selected && isCropMode && cropImageUrl && (
        <CropToolbar
          onRotate={() => cropCanvasRef.current?.rotate(90)}
          onRotateCounterClockwise={() =>
            cropCanvasRef.current?.rotateCounterClockwise()
          }
          onFlipHorizontal={() => cropCanvasRef.current?.flipHorizontal()}
          onFlipVertical={() => cropCanvasRef.current?.flipVertical()}
          onZoomIn={() => cropCanvasRef.current?.zoomIn()}
          onZoomOut={() => cropCanvasRef.current?.zoomOut()}
          onReset={() => cropCanvasRef.current?.reset()}
          onSave={handleSaveCrop}
          onClose={handleCloseCrop}
          isProcessing={isCropProcessing}
          aspectRatio={cropAspectRatio}
          onAspectRatioChange={setCropAspectRatio}
        />
      )}

      {/* 画笔工具栏 - 显示在节点工具栏的位置 */}
      {selected && isDrawingMode && (
        <DrawingToolbar
          tool={drawingTool}
          onToolChange={setDrawingTool}
          strokeWidth={strokeWidth}
          strokeColor={strokeColor}
          onStrokeWidthChange={setStrokeWidth}
          onStrokeColorChange={setStrokeColor}
          onClear={() => {
            drawingCanvasRef.current?.clear();
          }}
          onUndo={() => {
            drawingCanvasRef.current?.undo();
          }}
          onRedo={() => {
            drawingCanvasRef.current?.redo();
          }}
          onSave={() => handleSaveDrawing(true)}
          onClose={() => {
            // 关闭画笔直接清空并退出，不再二次确认
            handleCloseDrawing(true, { confirm: false });
          }}
          canUndo={drawingHistory.canUndo}
          canRedo={drawingHistory.canRedo}
          saveDisabled={!drawingBackgroundReady}
          saveLoading={isSavingDrawing}
        />
      )}

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("imageNode")}
        status={status as NodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      {/* 节点主体区域（连接点在此） - 占据剩余空间 */}
      <div
        className={`relative flex-1 min-h-0 ${
          extrasMounted && imageObjects.length > 1 ? "overflow-visible" : ""
        }`}
      >
        <Card
          className={`node-surface h-full flex flex-col border-2 transition-shadow overflow-hidden p-0 relative z-1 ${
            selected ? "shadow-lg border-white/40" : "border-white/20"
          }`}
        >
          {/* 内容区域 */}
          <div className="flex-1 min-h-0 overflow-hidden relative">
            <NodeTopProgressLine
              status={
                status as "pending" | "processing" | "completed" | "failed"
              }
            />
            {/* ✅ 图片层 - 始终显示（作为背景） */}
            {imageObjects.length > 0 && (
              <div
                ref={expandImageAreaRef}
                className="absolute inset-0 bg-background z-0"
              >
                <CanvasMedia
                  nodeId={id}
                  type="image"
                  src={imageObjects[0]?.url}
                  alt={t("imageNode.resultAlt")}
                  selected={selected}
                  className={
                    expandFrameReady
                      ? "w-full h-full object-contain opacity-0"
                      : isExpandMode
                        ? "w-full h-full object-contain"
                        : "w-full h-full object-cover"
                  }
                />
                {colorLut.isColorLutMode && (
                  <ColorLutPreviewOverlay
                    kind="image"
                    imageUrl={imageObjects[0]?.url}
                    lut={colorLut.previewLut}
                    grade={colorLut.previewGrade}
                    hidden={colorLut.isComparing}
                    compareMode={colorLut.compareMode}
                    afterLabel={colorLut.previewPresetName}
                    hovering={colorLut.isHoverPreview}
                    resetEpoch={colorLut.previewResetEpoch}
                  />
                )}
              </div>
            )}

            {/* ✅ 绘图画布 - 覆盖在图片上方（绘图模式） */}
            {isDrawingMode && imageObjects.length > 0 && (
              <NodeDrawingCanvas
                ref={drawingCanvasRef}
                enabled={isDrawingMode && !isSavingDrawing}
                tool={drawingTool}
                onToolChange={setDrawingTool}
                strokeWidth={strokeWidth}
                strokeColor={strokeColor}
                backgroundImageUrl={imageObjects[0]?.url}
                backgroundFit="cover"
                paintBackground={false}
                onHistoryChange={setDrawingHistory}
                onBackgroundReadyChange={setDrawingBackgroundReady}
              />
            )}

            {/* ✅ 裁剪器 - 覆盖在图片上方（裁剪模式） */}
            {isCropMode && cropImageUrl && (
              <div className="absolute inset-0 z-20">
                <ImageCropper
                  ref={cropCanvasRef}
                  imageUrl={cropImageUrl}
                  aspectRatio={cropAspectRatio}
                />
              </div>
            )}

            {/* 切分预览网格 */}
            {isGridCropMode && gridCropImageUrl && gridCropReady && (
              <div className="absolute inset-0 z-40">
                <GridCropper
                  imageUrl={gridCropImageUrl}
                  mode={gridCropMode}
                  selected={gridCropSelected}
                  disabled={isGridCropProcessing}
                  onSelectedChange={setGridCropSelected}
                />
              </div>
            )}

            {/* 如果有多个结果，显示展开/收起按钮 */}
            {imageCount > 1 &&
              imageObjects.length > 0 &&
              !colorLut.isColorLutMode &&
              !isGridCropMode &&
              !isCropMode &&
              !isDrawingMode && (
              <NodeResultCountBadge
                count={imageCount}
                expanded={isExpanded}
                onToggleExpanded={() =>
                  updateNode(id, { isExpanded: !isExpanded })
                }
              />
            )}

            {/* 等待结果时显示占位动画 */}
            {imageObjects.length === 0 &&
              (status === "pending" || status === "processing") && (
                <GenerationPlaceholder type="image" />
              )}

            {imageObjects.length === 0 &&
              status !== "pending" &&
              status !== "processing" && <NodeEmptyIcon icon={ImageIcon} />}
          </div>
        </Card>

        {/* 收起后卸载其余图片；展开时先挂在原点再移到目标位置，保留动画 */}
        {extrasMounted && imageObjects.length > 1 && (
          <ViewportMediaGate nodeId={id} selected={selected}>
            {imageObjects.slice(1).map((obj, index) => {
              const nodeWidth = width || NODE_DEFAULT_WIDTH;
              const nodeHeight = height || NODE_DEFAULT_HEIGHT;
              const resultNumber = index + 2;

              return (
                <div
                  key={`expanded-${index}`}
                  className="absolute pointer-events-auto"
                  style={{
                    width: `${nodeWidth}px`,
                    height: `${nodeHeight}px`,
                    ...getExpandedResultFrameStyle(resultNumber, extrasPlaced),
                  }}
                >
                  <Card
                    className="relative w-full h-full overflow-hidden cursor-pointer border-2 hover:border-white/40 transition-all group shadow-lg rounded-lg"
                    onClick={() => {
                      // 选择后将当前图片对象移到第一位并折叠
                      const reorderedObjects = [
                        obj, // 选中的对象移到第一位
                        ...imageObjects.filter((o) => o.url !== obj.url), // 其他对象
                      ];

                      updateNode(id, {
                        result: serializeMediaResult(reorderedObjects),
                        isExpanded: false,
                      });
                    }}
                  >
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      title={t("imageNode.newNode")}
                      className="absolute top-2 right-2 z-30 h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleCreateExpandedImageAsNewNode(index);
                      }}
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </Button>
                    <CanvasMedia
                      nodeId={id}
                      type="image"
                      src={obj.url}
                      alt={t("imageNode.resultN", { index: resultNumber })}
                      className="w-full h-full object-cover rounded-lg"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded-lg" />
                    <div className="absolute bottom-1 right-1 bg-background/80 px-1.5 py-0.5 rounded text-[10px]">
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
          menuOptions={getHandleMenuOptions("imageNode", "source")}
          hideIcon={isExpandBusy}
        />
        {/* 输入 Handle - 左侧连接点 */}
        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("imageNode", "target")}
          hideIcon={isExpandBusy}
        />

        {selected && isGridCropMode && gridCropImageUrl && (
          <GridCropToolbar
            mode={gridCropMode}
            gridReady={gridCropReady}
            selectedCount={gridCropSelected.length}
            isProcessing={isGridCropProcessing}
            onClose={handleCloseGridCrop}
            onConfirmMode={confirmGridCropMode}
            onSelectAll={handleGridCropSelectAll}
            onConfirm={() => {
              void handleSaveGridCrop();
            }}
          />
        )}
      </div>

      {!isReadOnly && isMultiAngleMode && imageObjects[0]?.url && (
        <MultiAnglePanel
          imageUrl={imageObjects[0].url}
          state={multiAngleState}
          generateDisabled={multiAngleGenerateDisabled}
          onChange={setMultiAngleState}
          onReset={resetMultiAngle}
          onClose={closeMultiAngle}
          onGenerate={() => {
            void submitMultiAngle();
          }}
        />
      )}

      {/* 输入/操作区：扩图、HD、多角度、调色打开时隐藏 */}
      {showSingle &&
        !isHdDialogOpen &&
        !isExpandBusy &&
        !isMultiAngleMode &&
        !isGridCropMode &&
        !colorLut.isColorLutMode && (
        <NodeOperationPanel
          selected={showSingle}
          prompt={localPrompt}
          promptSyncToken={promptRevision}
          onPromptChange={setLocalPrompt}
          onPromptBlur={(value) => {
            const trimmed = value.trim();
            setLocalPrompt(trimmed);
            updateNode(id, { prompt: trimmed });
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
          placeholder={t("imageNode.prompt")}
          enableSlashMenu
          enableAtMenu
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
          aspectRatio={localAspectRatio}
          onAspectRatioChange={handleAspectRatioChange}
          resolution={localResolution}
          onResolutionChange={handleResolutionChange}
          imageCount={1}
          quality={localQuality}
          onQualityChange={handleQualityChange}
          background={localBackground}
          onBackgroundChange={handleBackgroundChange}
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

      {/* HD 增强弹窗（与 NodeOperationPanel 同层，互斥显示） */}
      {showSingle && !isReadOnly && (
        <HdEnhancePanel
          open={isHdDialogOpen}
          model={hdModel}
          resolution={hdResolution}
          onModelChange={setHdModel}
          onResolutionChange={setHdResolution}
          loading={isHdLoading}
          onClose={() => setIsHdDialogOpen(false)}
          preferredProvider={localProvider}
          onSubmit={(provider) =>
            submitHdEnhance({
              model: hdModel,
              resolution: hdResolution,
              provider,
              onSubmitted: () => setIsHdDialogOpen(false),
            })
          }
        />
      )}

      {showSingle && !isReadOnly && (
        <ReversePromptPanel
          open={isReversePromptPanelOpen}
          provider={reversePromptProvider}
          onProviderChange={setReversePromptProvider}
          loading={isReversePromptLoading}
          onClose={closeReversePromptPanel}
          onSubmit={() => void submitReversePrompt()}
        />
      )}

      {showSingle && !isReadOnly && colorLut.isColorLutMode && <ColorLutToolPanel tool={colorLut} />}

      {/* 图片预览 Lightbox */}
      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type="image"
        urls={imageUrls}
        nodeName={displayName}
      />

      {/* 创建资产弹窗 */}
      <AssetMetaDialog
        open={isAssetMetaDialogOpen}
        onOpenChange={setIsAssetMetaDialogOpen}
        assetId={imageObjects[0]?.assetId}
        previewUrl={imageObjects[0]?.url}
        previewType="image"
      />
    </div>
  );
});
