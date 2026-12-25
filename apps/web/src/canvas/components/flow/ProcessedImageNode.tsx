"use client";

import { useTranslations } from "next-intl";
import { getNodeTypeDefaultName } from "@canvas/lib/flow/constants";

import { useEffect, useState, useMemo, memo, useCallback, useRef } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import {
  NodeDrawingCanvas,
  type DrawingTool,
} from "@canvas/components/flow/NodeDrawingCanvas";
import { DrawingToolbar } from "@canvas/components/flow/DrawingToolbar";
import { ImageCropper } from "@canvas/components/flow/ImageCropper";
import { CropToolbar } from "@canvas/components/flow/CropToolbar";
import { GridCropToolbar } from "@canvas/components/flow/GridCropToolbar";
import { GridCropper } from "@canvas/components/flow/GridCropper";
import { ExpandToolbar } from "@canvas/components/flow/ExpandToolbar";
import { ExpandFrame } from "@canvas/components/flow/ExpandFrame";
import { MultiAnglePanel } from "@canvas/components/flow/MultiAnglePanel";
import { AssetMetaDialog } from "@canvas/components/flow/AssetMetaDialog";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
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
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { useUpdateFlowProject } from "@canvas/hooks/api/useFlow";
import { toast } from "sonner";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { HdEnhancePanel } from "@canvas/components/flow/HdEnhancePanel";
import { ReversePromptPanel } from "@canvas/components/flow/ReversePromptPanel";
import { useColorLutTools } from "@canvas/hooks/flow/node/useColorLutTools";
import { ColorGradeAdvancedDialog } from "@canvas/components/flow/color-lut/ColorGradeAdvancedDialog";
import { ColorLutToolPanel } from "@canvas/components/flow/color-lut/ColorLutToolPanel";
import { ColorLutPreviewOverlay } from "@canvas/components/flow/color-lut/ColorLutPreviewOverlay";
import { isColorLutStalePending, resolveColorGradeReEdit, staleColorLutPendingError } from "@canvas/lib/flow/colorLut";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useColorLutJobStore } from "@canvas/stores/colorLutJobStore";
import type {
  HdEnhanceModel,
  HdEnhanceResolution,
} from "@canvas/hooks/flow/node/useHdEnhanceTools";

export const ProcessedImageNode = memo(function ProcessedImageNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const { updateNode, projectId, isReadOnly } =
    useFlowContext();
  const { setNodes, setEdges, fitView, getNodes } = useReactFlow();
  const updateProjectMutation = useUpdateFlowProject();
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const [localName, setLocalName] = useState(
    (data?.name as string) || getNodeTypeDefaultName("processedImageNode"),
  );
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;
  const [isAssetMetaDialogOpen, setIsAssetMetaDialogOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);

  // 从 data 读取图片 URL（可能还在上传中）
  const status = (data?.status as string) || "pending";

  // 从 result 解析图片对象数组
  const processedResult = data?.result as string | undefined;
  const imageObjects = useMemo(
    () => parseMediaObjects(processedResult),
    [processedResult],
  );

  const imageUrl = imageObjects.length > 0 ? imageObjects[0]?.url : undefined;
  useImageNodeContextAction(id, !isReadOnly, (action) => {
    if (action === "createAsset") {
      setIsAssetMetaDialogOpen(true);
      return;
    }
    if (imageUrl && projectId !== "new") {
      updateProjectMutation.mutate(
        {
          projectId,
          cover_url: imageUrl,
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
  const imageUrls = useMemo(
    () => imageObjects.map((obj) => obj.url),
    [imageObjects],
  );

  const sourceAssetIds = useMemo(
    () =>
      imageObjects
        .map((obj) => obj.assetId)
        .filter((assetId): assetId is string => !!assetId),
    [imageObjects],
  );
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);

  const colorLutStaleOnMountRef = useRef({
    status: data?.status,
    result: data?.result,
    task_id: data?.task_id,
    colorGradeParams: data?.colorGradeParams,
  });
  // 只在挂载时判一次：刷新后调色锁为空 → 失败；本会话调色必须在结果节点挂载前 begin 锁
  useEffect(() => {
    if (
      !isColorLutStalePending(
        colorLutStaleOnMountRef.current,
        useColorLutJobStore.getState().isRunningResult(id),
      )
    ) {
      return;
    }
    // tTools 变化（切语言）会重跑本 effect，以当前 data 复核，避免把已完成的结果改回失败
    setNodes(
      updateSingleNode(id, (node) =>
        isColorLutStalePending(node.data ?? {}, false)
          ? {
              ...node,
              data: { ...node.data, status: "failed", error: staleColorLutPendingError(tTools) },
            }
          : node,
      ),
    );
  }, [id, setNodes, updateSingleNode, tTools]);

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
    nodeName: isEditingName ? localName : (data?.name as string) || localName,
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
  const colorGradeReEdit = useMemo(
    () => resolveColorGradeReEdit({ status: data?.status, colorGradeParams: data?.colorGradeParams }),
    [data?.status, data?.colorGradeParams],
  );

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

  // 画笔相关状态
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [strokeColor, setStrokeColor] = useState("#FF0000");

  // ✅ 裁剪比例状态
  const [cropAspectRatio, setCropAspectRatio] = useState<number | undefined>(
    undefined,
  );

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

  // 显示名称：编辑时使用本地状态，否则使用 data.name
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  // ✅ 根据图片的实际尺寸调整节点大小
  useEffect(() => {
    if (!imageUrl) return;

    // 检查是否已经根据此图片调整过尺寸（避免重复调整）
    const lastResizedImageUrl = data?.lastResizedImageUrl as string | undefined;
    if (lastResizedImageUrl === imageUrl) return;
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
      const direct = await tryLoadImage(imageUrl);
      let size = direct;
      if (!size) {
        const accessibleUrl = await getOssAccessibleUrl(imageUrl).catch(
          () => imageUrl,
        );
        size = await tryLoadImage(accessibleUrl || imageUrl);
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
        lastResizedImageUrl: imageUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [imageUrl, id, updateNode, data?.lastResizedImageUrl]);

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
    return {
      displayWidth: expandNaturalSize.width * scale,
      displayHeight: expandNaturalSize.height * scale,
    };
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
      }}
    >
      {/* NodeResizer - 扩图模式改由 ExpandFrame 手柄控制，隐藏避免冲突 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={selected && !isReadOnly && !isExpandMode && !isGridCropMode}
        keepAspectRatio={!!imageUrl}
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

      {!isReadOnly && isExpandMode && expandImageUrl && (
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

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑，支持自定义状态标签 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("processedImageNode")}
        status={status as NodeStatus}
        statusLabels={{
          pending: t("imageNode.uploading"),
          processing: t("imageNode.uploading"),
        }}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      {/* 输入 Handle - 左侧连接点 */}
      <CustomHandle
        type="target"
        position={Position.Left}
        id="in"
        menuOptions={getHandleMenuOptions("processedImageNode", "target")}
        hideIcon={isExpandBusy}
      />
      {/* 输出 Handle - 右侧连接点 */}
      <CustomHandle
        type="source"
        position={Position.Right}
        id="out"
        menuOptions={getHandleMenuOptions("processedImageNode", "source")}
        hideIcon={isExpandBusy}
      />

      {/* 节点工具栏 - 只有在有图片且不在画笔/裁剪模式时显示 */}
      {showSingle &&
        !isReadOnly &&
        !isDrawingMode &&
        !isCropMode &&
        !isGridCropMode &&
        !isExpandBusy &&
        imageUrl && (
          <NodeToolbar
            selected={showSingle}
            activeItems={[
              ...(isMultiAngleMode ? ["multiAngle"] : []),
              ...(colorLut.isColorLutMode ? ["colorLut"] : []),
              ...(colorLut.isReEdit ? ["colorGradeEdit"] : []),
            ]}
            items={
              imageNodeToolbarLayout({
                hasImages: imageObjects.length > 0,
                canMultiAngle: !isReadOnly && imageObjects.length > 0,
                colorGradeEdit: Boolean(colorGradeReEdit),
              }).items
            }
            overflowItems={
              imageNodeToolbarLayout({
                hasImages: imageObjects.length > 0,
                canMultiAngle: !isReadOnly && imageObjects.length > 0,
                colorGradeEdit: Boolean(colorGradeReEdit),
              }).overflowItems
            }
            loadingItems={[
              ...(isHdLoading ? ["hd"] : []),
              ...(isReversePromptLoading ? ["reversePrompt"] : []),
              ...(isDownloadLoading ? ["download"] : []),
              ...(colorLut.isBusy ? ["colorLut", "colorGradeEdit"] : []),
            ]}
            disabledItems={[
              ...(colorLut.unsupportedHint ? ["colorLut", "colorGradeEdit"] : []),
            ]}
            itemHints={
              colorLut.unsupportedHint
                ? { colorLut: colorLut.unsupportedHint, colorGradeEdit: colorLut.unsupportedHint }
                : {}
            }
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
                case "colorGradeEdit":
                  if (!colorGradeReEdit) break;
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  setIsHdDialogOpen(false);
                  colorLut.openReEdit(colorGradeReEdit);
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
                  if (imageUrl && projectId !== "new") {
                    updateProjectMutation.mutate(
                      {
                        projectId,
                        cover_url: imageUrl,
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

      {/* 裁剪工具栏 */}
      {selected && !isReadOnly && isCropMode && cropImageUrl && (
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

      {/* 画笔工具栏 */}
      {selected && !isReadOnly && isDrawingMode && (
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
          onClose={() => handleCloseDrawing(true, { confirm: false })}
          canUndo={drawingHistory.canUndo}
          canRedo={drawingHistory.canRedo}
          saveDisabled={!drawingBackgroundReady}
          saveLoading={isSavingDrawing}
        />
      )}

      {/* HD 增强弹窗（与操作区同层） */}
      {showSingle && !isReadOnly && imageUrl && (
        <HdEnhancePanel
          open={isHdDialogOpen}
          model={hdModel}
          resolution={hdResolution}
          onModelChange={setHdModel}
          onResolutionChange={setHdResolution}
          loading={isHdLoading}
          onClose={() => setIsHdDialogOpen(false)}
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

      {showSingle && !isReadOnly && imageUrl && (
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

      {!isReadOnly && colorLut.isReEdit && <ColorGradeAdvancedDialog tool={colorLut} />}

      {/* 节点内容 */}
      <Card
        className={`node-surface flex-1 flex flex-col border-2 overflow-hidden relative ${
          selected ? "border-white/40" : "border-white/20"
        }`}
      >
        {/* 内容区域 */}
        <div className={`flex-1 min-h-0 overflow-hidden relative`}>
          {/* ✅ 图片层 - 始终显示（作为背景） */}
          {imageUrl && (
            <div
              ref={expandImageAreaRef}
              className="absolute inset-0 bg-background z-0"
            >
              <CanvasMedia
                nodeId={id}
                type="image"
                src={imageUrl}
                alt="Processed image"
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
                  imageUrl={imageUrl}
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
          {isDrawingMode && imageUrl && (
            <NodeDrawingCanvas
              ref={drawingCanvasRef}
              enabled={isDrawingMode && !isSavingDrawing}
              tool={drawingTool}
              onToolChange={setDrawingTool}
              strokeWidth={strokeWidth}
              strokeColor={strokeColor}
              backgroundImageUrl={imageUrl}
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

          {/* 等待结果时显示占位动画 */}
          {!imageUrl && (status === "pending" || status === "processing") && (
            <GenerationPlaceholder type="image" />
          )}

          {/* 无结果时显示提示 */}
          {status === "failed" && !imageUrl && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
              <p className="text-sm text-muted-foreground">
                {typeof data?.error === "string" && data.error
                  ? data.error
                  : t("processed.failed")}
              </p>
            </div>
          )}
        </div>
      </Card>

      {!isReadOnly && isMultiAngleMode && imageUrl && (
        <MultiAnglePanel
          imageUrl={imageUrl}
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
        open={!isReadOnly && isAssetMetaDialogOpen}
        onOpenChange={setIsAssetMetaDialogOpen}
        assetId={imageObjects[0]?.assetId}
        previewUrl={imageObjects[0]?.url}
        previewType="image"
      />

      {selected && !isReadOnly && isGridCropMode && gridCropImageUrl && (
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
  );
});
