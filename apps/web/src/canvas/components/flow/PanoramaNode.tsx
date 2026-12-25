"use client";

import { useTranslations } from "next-intl";

import { useState, useRef, useCallback, useEffect, useMemo, memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useRegisterGroupRunDraft } from "@canvas/hooks/flow/useRegisterGroupRunDraft";
import { outcomeFromGenerateError } from "@canvas/lib/flow/groupRunLiveDraft";
import { estimateNodeFromSnapshot } from "@canvas/lib/flow/groupRunSubmit";
import { requireFlushBeforeBind } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { toApplyServerSync } from "@canvas/lib/flow/toCanvasCommands";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { buildCanvasNodeDownloadFileName, downloadSingleFile } from "@canvas/lib/download";
import { createAsset } from "@canvas/lib/api/assets";
import { serializeMediaResult, parseMediaObjects } from "@canvas/lib/result-parser";
import { Move, Focus } from "lucide-react";
import { NodeUploadPrompt } from "@canvas/components/flow/NodeUploadPrompt";
import { Slider } from "@canvas/components/ui/slider";
import { PanoramaFullscreenDialog } from "@canvas/components/flow/PanoramaFullscreenDialog";
import { toast } from "sonner";
import { NodeTitleBar } from "@canvas/components/flow/NodeTitleBar";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { ReversePromptPanel } from "@canvas/components/flow/ReversePromptPanel";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT, getNodeTypeDefaultName } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import {
  PanoramaViewer,
  type PanoramaViewerRef,
  PANORAMA_FOV_MIN,
  PANORAMA_FOV_MAX,
  PANORAMA_FOV_INITIAL,
} from "@canvas/components/flow/PanoramaViewer";
import { useNodeInViewport } from "@canvas/hooks/flow/useNodeInViewport";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { useFlowAddNodeFromContext, withToolCause } from "@canvas/hooks/flow/useFlowAddNode";
import { createUpdateSingleNode } from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useReversePromptTools } from "@canvas/hooks/flow/node/useReversePromptTools";
import type { ToolbarItemId } from "@canvas/components/flow/NodeToolbar";
import {
  NodeOperationPanel,
  type NodeOperationGenerateParams,
} from "@canvas/components/flow/NodeOperationPanel";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateImage } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { useNodeGenerationState } from "@canvas/hooks/flow/node/useNodeGenerationState";
import { useNodeGenerateLoading } from "@canvas/hooks/flow/node/useNodeGenerateLoading";
import { resolveSlashImagePresetIdFromLabel } from "@canvas/lib/flow/slash-image-presets";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { buildPredecessorNodeOrderData, processPredecessorData } from "@canvas/lib/predecessor.utils";
import { formatPromptForAI } from "@canvas/lib/utils";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import type { NodeStatus } from "@canvas/components/flow/NodeTitleBar";

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** 全景 AI 出图：统一 2:1，4K、单张 */
const PANORAMA_IMAGE_PROVIDER_ID = "runninghub-gpt-image-2";
const PANORAMA_ASPECT_RATIO = "2:1";
const PANORAMA_RESOLUTION = "4K";
const PANORAMA_IMAGE_COUNT = 1;

export const PanoramaNode = memo(function PanoramaNode({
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
    canvasName,
    folderName,
  } = useFlowContext();
  const { setNodes, fitView, getNodes, getEdges, deleteElements } = useReactFlow();
  const { addNodeWithEdge, addNodeAfter } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);

  // ── AI 生成相关 ──────────────────────────────────────────────────
  const { providers } = useProvidersByType("image");
  const generateImageMutation = useCanvasGenerateImage();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const panoramaViewerRef = useRef<PanoramaViewerRef>(null);

  // 生成状态
  const [localPrompt, setLocalPrompt] = useState(
    (data?.prompt as string) || "",
  );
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

  // UI 状态
  const [uploading, setUploading] = useState(false);
  const [screenshotting, setScreenshotting] = useState(false);
  const [cuttingFaces, setCuttingFaces] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const downloadingRef = useRef(false);
  const [localName, setLocalName] = useState(
    (data?.name as string) || getNodeTypeDefaultName("panoramaNode"),
  );
  const [isFullscreenOpen, setIsFullscreenOpen] = useState(false);
  const [currentFov, setCurrentFov] = useState(PANORAMA_FOV_INITIAL);

  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;

  // 从 data 读取生成状态
  const status = (data?.status as string) || "idle";
  const isGenerateLoading = useNodeGenerateLoading(
    generateImageMutation.isPending,
    status,
  );

  // 从 data.result 解析图片 URL
  const mediaObjects = useMemo(
    () => parseMediaObjects(data?.result as string),
    [data?.result],
  );
  const panoramaUrl = mediaObjects[0]?.url ?? null;

  const reversePrompt = useReversePromptTools({
    nodeId: id,
    projectId,
    imageObjects: mediaObjects,
    fitView,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const {
    isReversePromptLoading,
    isReversePromptPanelOpen,
    reversePromptProvider,
    setReversePromptProvider,
    openReversePromptPanel,
    closeReversePromptPanel,
    submitReversePrompt,
  } = reversePrompt;

  // 只有节点在视口内才渲染 Viewer（节省 WebGL 上下文）
  const isVisible = useNodeInViewport(id, selected ? 240 : 0);

  // 前置节点状态（用于图生图）
  const generationState = useNodeGenerationState({
    kind: "image",
    nodeId: id,
    prompt: localPrompt,
    slashTagLabel: (data?.slashTagLabel as string) ?? null,
    data,
    getNodes,
  });

  const {
    allInputs,
    completedInputs,
    hasInputs,
    hasUnfinished: hasUnfinishedInputs,
    mediaData: predecessorMedia,
    autoMode: autoImageMode,
    canGenerate,
  } = generationState;

  const panoramaGenConfig = useMemo(
    () => ({
      provider: PANORAMA_IMAGE_PROVIDER_ID,
      aspectRatio: PANORAMA_ASPECT_RATIO,
      resolution: PANORAMA_RESOLUTION,
      imageCount: PANORAMA_IMAGE_COUNT,
    }),
    [],
  );

  // ── 名称编辑 ─────────────────────────────────────────────────────
  const handleNameChange = useCallback((val: string) => setLocalName(val), []);
  const handleNameBlurCommit = useCallback(
    (val: string) => {
      updateNode(id, { name: val });
    },
    [id, updateNode],
  );

  // ── 文件上传 ─────────────────────────────────────────────────────
  const handleFileSelect = useCallback(
    async (file: File) => {
      if (isReadOnly) return;
      if (!ACCEPTED_TYPES.includes(file.type)) {
        toast.error(t("panoramaUi.badType"));
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        toast.error(t("panoramaUi.tooBig"));
        return;
      }

      setUploading(true);
      try {
        const { url, headers, publicUrl } = await getOssUploadUrl(
          file.name,
          file.type,
        );
        await uploadToOss(file, url, headers);

        const asset = await createAsset({
          oss_url: publicUrl,
          file_name: file.name,
          file_size: file.size,
          file_type: "image",
          project_id: projectId !== "new" ? projectId : undefined,
          source_node_type: "uploadNode",
        });

        const result = serializeMediaResult([
          { url: publicUrl, assetId: asset?.id },
        ]);
        updateNode(id, { result, status: "completed" });
        toast.success(t("panoramaUi.uploaded"));
      } catch (err) {
        console.error("[PanoramaNode] upload failed:", err);
        toast.error(t("panoramaUi.uploadFailed"));
      } finally {
        setUploading(false);
      }
    },
    [id, isReadOnly, projectId, updateNode, t],
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!isReadOnly && file) void handleFileSelect(file);
      e.target.value = "";
    },
    [handleFileSelect, isReadOnly],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer.files?.[0];
      if (!isReadOnly && file) void handleFileSelect(file);
    },
    [handleFileSelect, isReadOnly],
  );

  // ── AI 生成全景图 ─────────────────────────────────────────────────
  const groupSkipHistoryRef = useRef(false);
  const handleGenerate = useCallback(
    async (
      params?: NodeOperationGenerateParams,
    ): Promise<import("@canvas/lib/flow/groupRunLiveDraft").GroupRunSubmitOutcome> => {
      const skipHistory = groupSkipHistoryRef.current;
      groupSkipHistoryRef.current = false;
      const writeNode: typeof updateNode = (nodeId, patch, options) =>
        updateNode(nodeId, patch, skipHistory ? { skipHistory: true } : options);
      if (isReadOnly || !canGenerate) return { status: "skipped" };
      if (!providers.some((p) => p.id === panoramaGenConfig.provider)) {
        toast.error(t("panoramaUi.noProvider"));
        return { status: "skipped" };
      }

      if (generateImageMutation.isPending) {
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

        const { texts, images, inputAssetIds } = processPredecessorData(
          completedInputs,
          {
            collectImages: true,
            getNodes,
            imageOrder: params?.predecessorImages,
            imageNodeOrder: params?.predecessorImageNodeIds,
          },
        );

        const textParts = [...texts];
        const promptInput =
          slashPresetIdResolved != null && slashPresetIdResolved !== ""
            ? userPromptLine
            : params?.effectivePrompt !== undefined && params.effectivePrompt !== ""
              ? params.effectivePrompt
              : userPromptLine;
        if (promptInput) textParts.push(promptInput);

        const finalPrompt = textParts.join(", ");

        if (hasUnfilledPromptArgument(finalPrompt)) {
          toast.error(tTools("toast.unfilledArgument"));
          return { status: "skipped" };
        }

        if (userPromptLine !== localPrompt.trim()) {
          setLocalPrompt(userPromptLine);
        }

        writeNode(id, {
          prompt: userPromptLine,
          provider: panoramaGenConfig.provider,
          aspectRatio: panoramaGenConfig.aspectRatio,
          resolution: panoramaGenConfig.resolution,
          imageCount: panoramaGenConfig.imageCount,
          ...buildPredecessorNodeOrderData({
            imageNodeIds: params?.predecessorImageNodeIds,
            videoNodeIds: params?.predecessorVideoNodeIds,
          }),
        });

        const flushed = await requireFlushBeforeBind(flushCommands);
        if (!flushed) {
          throw new Error(t("textNode.saveFailed"));
        }
        const result = await generateImageMutation.mutateAsync({
          provider: panoramaGenConfig.provider,
          prompt: formatPromptForAI(
            finalPrompt ||
              (slashPresetIdResolved
                ? ""
                : "equirectangular panorama 360 degree"),
          ),
          aspectRatio: panoramaGenConfig.aspectRatio || undefined,
          resolution:
            (panoramaGenConfig.resolution as Parameters<
              typeof generateImageMutation.mutateAsync
            >[0]["resolution"]) || undefined,
          mode: autoImageMode,
          imageCount: panoramaGenConfig.imageCount,
          inputImages:
            autoImageMode === "image-to-image" && images.length > 0
              ? images
              : undefined,
          inputAssetIds: inputAssetIds.length > 0 ? inputAssetIds : undefined,
          projectId: projectId !== "new" ? projectId : undefined,
          nodeId: id,
          usePanoramaSystemPrompt: true,
          ...(slashPresetIdResolved
            ? {
                slashPresetId: slashPresetIdResolved,
                assetPromptPlain: userPromptLine,
              }
            : {}),
        });

        dispatchCommand?.(
          toApplyServerSync(id, {
            task_id: result.taskId,
            status: "pending",
          }),
        );
        return { status: "submitted" };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : t("textNode.generateFailed");
        writeNode(id, { status: "failed", error: errorMessage });
        return outcomeFromGenerateError(err);
      }
    },
    [
      tTools,
      autoImageMode,
      canGenerate,
      completedInputs,
      data?.slashPresetId,
      data?.slashTagLabel,
      dispatchCommand,
      flushCommands,
      generateImageMutation,
      getNodes,
      id,
      isReadOnly,
      localPrompt,
      panoramaGenConfig,
      providers,
      projectId,
      updateNode,
      t,
    ],
  );

  const { data: panoramaPricingRules } = usePricing();
  const groupRunLocked = Boolean(groupRuns?.some((run) => run.blockedNodeIds.includes(id)));
  useRegisterGroupRunDraft(id, {
    toolBusy: false,
    canSubmit: !isReadOnly && canGenerate,
    estimate: estimateNodeFromSnapshot(
      {
        type: "panoramaNode",
        data: {
          provider: panoramaGenConfig.provider,
          prompt: localPrompt,
          resolution: panoramaGenConfig.resolution,
          imageCount: panoramaGenConfig.imageCount,
        },
      },
      panoramaPricingRules,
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

  // ── 截图 ─────────────────────────────────────────────────────────
  const handleScreenshot = useCallback(async () => {
    if (!panoramaViewerRef.current || !panoramaUrl) return;
    setScreenshotting(true);
    try {
      const blob = await panoramaViewerRef.current.takeScreenshot();
      if (!blob) {
        toast.error(t("panoramaUi.shotFailed"));
        return;
      }

      const file = new File([blob], `panorama-shot-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
      const { url, headers, publicUrl } = await getOssUploadUrl(
        file.name,
        file.type,
      );
      await uploadToOss(file, url, headers);
      const asset = await createAsset({
        oss_url: publicUrl,
        file_name: file.name,
        file_size: file.size,
        file_type: "image",
        project_id: projectId !== "new" ? projectId : undefined,
        source_node_type: "processedImageNode",
      });
      const result = serializeMediaResult([
        { url: publicUrl, assetId: asset?.id },
      ]);

      // 用 addNodeWithEdge + 自定义间距（250px），避免与 NodeOperationPanel 重叠
      const currentNodes = getNodes();
      const panoramaNode = currentNodes.find((n) => n.id === id);
      const nodeWidth =
        typeof panoramaNode?.width === "number"
          ? panoramaNode.width
          : NODE_DEFAULT_WIDTH;
      const newPos = {
        x: (panoramaNode?.position.x ?? 0) + nodeWidth + 250,
        y: panoramaNode?.position.y ?? 0,
      };
      addNodeWithEdge(id, "processedImageNode", newPos, "source", {
        data: { name: t("panoramaUi.shotName"), result, status: "completed" },
      });
      toast.success(t("panoramaUi.shotNode"));
    } catch (err) {
      console.error("[PanoramaNode] capture failed:", err);
      toast.error(t("panoramaUi.shotFailed"));
    } finally {
      setScreenshotting(false);
    }
  }, [addNodeWithEdge, getNodes, id, panoramaUrl, projectId, t]);

  // ── 水平4面截图 ──────────────────────────────────────────────────
  const handleCutFaces = useCallback(async () => {
    if (!panoramaViewerRef.current || !panoramaUrl) return;
    setCuttingFaces(true);
    try {
      const faces = await panoramaViewerRef.current.captureFourFaces();
      if (faces.length === 0) {
        toast.error(t("panoramaUi.facesFailed"));
        return;
      }

      const currentNodes = getNodes();
      const panoramaNode = currentNodes.find((n) => n.id === id);
      const nodeWidth =
        typeof panoramaNode?.width === "number"
          ? panoramaNode.width
          : NODE_DEFAULT_WIDTH;
      const baseX = (panoramaNode?.position.x ?? 0) + nodeWidth + 250;
      const baseY = panoramaNode?.position.y ?? 0;
      const spacing = NODE_DEFAULT_HEIGHT + 60;
      const totalHeight = (faces.length - 1) * spacing;

      for (let i = 0; i < faces.length; i++) {
        const { name, blob } = faces[i];
        const file = new File(
          [blob],
          `panorama-face-${name}-${Date.now()}.jpg`,
          { type: "image/jpeg" },
        );
        const { url, headers, publicUrl } = await getOssUploadUrl(
          file.name,
          file.type,
        );
        await uploadToOss(file, url, headers);
        const asset = await createAsset({
          oss_url: publicUrl,
          file_name: file.name,
          file_size: file.size,
          file_type: "image",
          project_id: projectId !== "new" ? projectId : undefined,
          source_node_type: "processedImageNode",
        });
        const result = serializeMediaResult([
          { url: publicUrl, assetId: asset?.id },
        ]);
        addNodeWithEdge(
          id,
          "processedImageNode",
          {
            x: baseX,
            y: baseY + i * spacing - totalHeight / 2,
          },
          "source",
          {
            data: { name, result, status: "completed" },
          },
        );
      }
      toast.success(t("panoramaUi.facesDone", { count: faces.length }));
    } catch (err) {
      console.error("[PanoramaNode] 4-face capture failed:", err);
      toast.error(t("panoramaUi.shotFailed"));
    } finally {
      setCuttingFaces(false);
    }
  }, [addNodeWithEdge, getNodes, id, panoramaUrl, projectId, t]);

  const handlePanoramaDownload = useCallback(async () => {
    if (!panoramaUrl || downloadingRef.current) return;

    downloadingRef.current = true;
    setIsDownloading(true);

    const startedAt = Date.now();

    try {
      const nodeName = localName.trim() || getNodeTypeDefaultName("panoramaNode");
      await downloadSingleFile(
        panoramaUrl,
        buildCanvasNodeDownloadFileName({
          folderName,
          canvasName,
          nodeName,
          sourceFileName: `panorama-${id}.jpg`,
        }),
      );
    } catch {
      // downloadSingleFile 已提示失败
    } finally {
      const remaining = Math.max(0, 600 - (Date.now() - startedAt));
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      downloadingRef.current = false;
      setIsDownloading(false);
    }
  }, [canvasName, folderName, id, localName, panoramaUrl]);

  // ── 工具栏 ───────────────────────────────────────────────────────
  const handleToolbarClick = useCallback(
    (itemId: ToolbarItemId) => {
      if (itemId === "download") {
        void handlePanoramaDownload();
        return;
      }
      if (itemId === "fullscreen" && panoramaUrl) setIsFullscreenOpen(true);
      if (itemId === "screenshot") void handleScreenshot();
      if (itemId === "fourFaces") void handleCutFaces();
      if (itemId === "upload") fileInputRef.current?.click();
      if (itemId === "reversePrompt") openReversePromptPanel();
    },
    [
      panoramaUrl,
      handlePanoramaDownload,
      handleScreenshot,
      handleCutFaces,
      openReversePromptPanel,
    ],
  );

  const toolbarItems: ToolbarItemId[] = panoramaUrl
    ? [
        "fourFaces",
        "screenshot",
        "upload",
        "reversePrompt",
        "download",
        "fullscreen",
      ]
    : ["upload"];

  const nodeWidth = (width as number) || NODE_DEFAULT_WIDTH;
  const nodeHeight = (height as number) || NODE_DEFAULT_HEIGHT;

  const isGenerating = isGenerateLoading;

  return (
    <div
      className="relative flex flex-col overflow-visible nopan"
      style={{
        width: nodeWidth,
        minWidth: NODE_DEFAULT_WIDTH,
        height: nodeHeight,
        minHeight: NODE_DEFAULT_HEIGHT,
      }}
    >
      {/* 节点缩放手柄 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={selected && !isReadOnly}
      />

      {/* 工具栏 */}
      {showSingle && !isReadOnly && panoramaUrl && (
        <NodeToolbar
          selected={showSingle}
          items={toolbarItems}
          onItemClick={handleToolbarClick}
          loadingItems={[
            ...(isDownloading ? ["download" as ToolbarItemId] : []),
            ...(screenshotting ? ["screenshot" as ToolbarItemId] : []),
            ...(cuttingFaces ? ["fourFaces" as ToolbarItemId] : []),
            ...(isReversePromptLoading
              ? ["reversePrompt" as ToolbarItemId]
              : []),
          ]}
        />
      )}

      {/* 标题栏（含右侧状态文字） */}
      <NodeTitleBar
        selected={!!selected}
        displayName={(data?.name as string) || getNodeTypeDefaultName("panoramaNode")}
        localName={localName}
        placeholder={getNodeTypeDefaultName("panoramaNode")}
        status={status as NodeStatus}
        onChange={handleNameChange}
        onBlurCommit={handleNameBlurCommit}
        readOnly={isReadOnly}
      />

      {/* 节点主体卡片 */}
      <Card className="node-surface relative flex-1 overflow-hidden border border-border/60 bg-background shadow-sm">
        {/* 顶部进度光条：生成中时显示 */}
        <NodeTopProgressLine
          status={status as "pending" | "processing" | "completed" | "failed"}
        />

        {panoramaUrl ? (
          <>
            {/* 全景查看器 */}
            <div
              className="absolute inset-0 nodrag nowheel prevent-zoom"
              onDragOver={(e) => e.preventDefault()}
            >
              {isVisible && (
                <PanoramaViewer
                  ref={panoramaViewerRef}
                  src={panoramaUrl}
                  className="w-full h-full"
                  onFovChange={setCurrentFov}
                />
              )}
            </div>

            {/* 底部居中控制栏：移动手柄 + 缩放滑块 */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full backdrop-blur-md bg-black/40 select-none">
              <div
                className="flex items-center gap-1 text-white/80 hover:text-white cursor-grab active:cursor-grabbing transition-colors pr-2 border-r border-white/20"
                title={t("panoramaUi.drag")}
              >
                <Move className="h-3.5 w-3.5" />
              </div>
              {/* 重置视角：恢复初始 FOV（同画布左下角的 Focus 图标） */}
              <button
                className="nodrag flex items-center justify-center w-5 h-5 rounded hover:bg-white/20 transition-colors"
                title={t("panoramaUi.resetView")}
                onClick={() => {
                  setCurrentFov(PANORAMA_FOV_INITIAL);
                  panoramaViewerRef.current?.setFov(PANORAMA_FOV_INITIAL);
                }}
              >
                <Focus size={12} className="text-white/70" />
              </button>

              <Slider
                min={PANORAMA_FOV_MIN}
                max={PANORAMA_FOV_MAX}
                step={1}
                value={[currentFov]}
                onValueChange={([fov]) => {
                  setCurrentFov(fov);
                  panoramaViewerRef.current?.setFov(fov);
                }}
                className="nodrag w-24 cursor-pointer"
                title={t("panoramaUi.zoom", { fov: currentFov })}
              />
            </div>
          </>
        ) : (
          /* 无图片状态 */
          <>
            {/* 生成中：占位动画 */}
            {(status === "pending" || status === "processing") && (
              <GenerationPlaceholder type="image" />
            )}

            {/* 空闲/失败：上传区域 */}
            {!isReadOnly &&
              status !== "pending" &&
              status !== "processing" && (
              <NodeUploadPrompt
                title={t("panoramaUi.upload")}
                hint={t("panoramaUi.ratioHint")}
                uploading={uploading}
                uploadingLabel={t("panoramaUi.uploading")}
                onPick={() => fileInputRef.current?.click()}
                onDrop={handleDrop}
              />
              )}
          </>
        )}
      </Card>

      {/* 隐藏文件输入 */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(",")}
        className="hidden"
        onChange={handleFileInputChange}
        disabled={isReadOnly}
      />

      {/* 连接 Handle */}
      <CustomHandle
        type="target"
        position={Position.Left}
        id="in"
        menuOptions={getHandleMenuOptions("panoramaNode", "target")}
      />
      <CustomHandle
        type="source"
        position={Position.Right}
        id="out"
        menuOptions={getHandleMenuOptions("panoramaNode", "source")}
      />

      {/* AI 生成操作区（选中且单选时显示） */}
      {showSingle && (
        <NodeOperationPanel
          selected={showSingle}
          prompt={localPrompt}
          onPromptChange={setLocalPrompt}
          onPromptBlur={(value) => updateNode(id, { prompt: value.trim() })}
          provider={panoramaGenConfig.provider}
          onProviderChange={() => {}}
          providers={providers}
          hideProviderSelect
          toolbarCaption={t("panoramaUi.caption")}
          loading={isGenerating}
          error={(data?.error as string) || null}
          generateDisabled={groupRunLocked}
          status={status}
          onGenerate={(params) => {
            void handleGenerate(params);
          }}
          placeholder={t("panoramaUi.prompt")}
          enableSlashMenu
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
          aspectRatio={panoramaGenConfig.aspectRatio}
          resolution={panoramaGenConfig.resolution}
          imageCount={panoramaGenConfig.imageCount}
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
          enableAtMenu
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

      {showSingle && !isReadOnly && panoramaUrl && (
        <ReversePromptPanel
          open={isReversePromptPanelOpen}
          provider={reversePromptProvider}
          onProviderChange={setReversePromptProvider}
          loading={isReversePromptLoading}
          onClose={closeReversePromptPanel}
          onSubmit={() => void submitReversePrompt()}
        />
      )}

      {/* 全屏全景预览弹窗 */}
      {panoramaUrl && (
        <PanoramaFullscreenDialog
          open={isFullscreenOpen}
          onClose={() => setIsFullscreenOpen(false)}
          src={panoramaUrl}
          title={(data?.name as string) || getNodeTypeDefaultName("panoramaNode")}
        />
      )}
    </div>
  );
});
