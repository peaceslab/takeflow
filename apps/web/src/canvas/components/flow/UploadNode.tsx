"use client";

import { useTranslations } from "next-intl";

import { useState, useRef, useCallback, useEffect, useMemo, memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { cn } from "@canvas/lib/utils";
import {
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useUpdateFlowProject } from "@canvas/hooks/api/useFlow";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { createAsset } from "@canvas/lib/api/assets";
import { fileNameWithoutExtension } from "@canvas/lib/file-meta";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import {
  getUploadMediaKindFromMimeType,
  getUploadMediaPendingUpdates,
} from "@canvas/lib/flow/nodeCapabilities";
import { Hd, RefreshCw } from "lucide-react";
import { CrescentSpinner } from "@/components/crescent-spinner";
import { NodeUploadPrompt } from "@canvas/components/flow/NodeUploadPrompt";
import { toast } from "sonner";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { imageNodeToolbarLayout } from "@canvas/lib/flow/imageNodeToolbar";
import { videoNodeToolbarLayout } from "@canvas/lib/flow/videoNodeToolbar";
import { audioNodeToolbarLayout } from "@canvas/lib/flow/audioNodeToolbar";
import { AudioClipPanel } from "@canvas/components/flow/AudioClipPanel";
import { AudioAdjustPanel } from "@canvas/components/flow/AudioAdjustPanel";
import { useAudioNodeTools } from "@canvas/hooks/flow/node/useAudioNodeTools";
import { isAudioClipRangeValid } from "@canvas/lib/flow/audioClip";
import { useImageNodeContextAction } from "@canvas/hooks/flow/node/useImageNodeContextAction";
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
import { AssetMetaDialog } from "@canvas/components/flow/AssetMetaDialog";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { useFlowAddNodeFromContext, withToolCause, withToolCauseEdge } from "@canvas/hooks/flow/useFlowAddNode";
import { useMediaNodeActions, createUpdateSingleNode } from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useAvSeparateTools } from "@canvas/hooks/flow/node/useAvSeparateTools";
import { useVideoFrameCapture } from "@canvas/hooks/flow/node/useVideoFrameCapture";
import { useFillMissingVideoDurations } from "@canvas/hooks/flow/node/useFillMissingVideoDurations";
import { useFillMissingAudioDurations } from "@canvas/hooks/flow/node/useFillMissingAudioDurations";
import { useDrawingTools } from "@canvas/hooks/flow/node/useDrawingTools";
import { useCropTools } from "@canvas/hooks/flow/node/useCropTools";
import { VideoFrameCaptureMenu } from "@canvas/components/flow/VideoFrameCaptureMenu";
import { useHdEnhanceTools } from "@canvas/hooks/flow/node/useHdEnhanceTools";
import { useExpandTools } from "@canvas/hooks/flow/node/useExpandTools";
import { useMultiAngleTools } from "@canvas/hooks/flow/node/useMultiAngleTools";
import { useExpandImageLayout } from "@canvas/hooks/flow/node/useExpandImageLayout";
import { useReversePromptTools } from "@canvas/hooks/flow/node/useReversePromptTools";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { HdEnhancePanel } from "@canvas/components/flow/HdEnhancePanel";
import { ReversePromptPanel } from "@canvas/components/flow/ReversePromptPanel";
import { ExpandToolbar } from "@canvas/components/flow/ExpandToolbar";
import { ExpandFrame } from "@canvas/components/flow/ExpandFrame";
import { MultiAnglePanel } from "@canvas/components/flow/MultiAnglePanel";
import { useSubtitleEraseTools } from "@canvas/hooks/flow/node/useSubtitleEraseTools";
import { useVideoClipTools } from "@canvas/hooks/flow/node/useVideoClipTools";
import { useVideoEnhanceTools } from "@canvas/hooks/flow/node/useVideoEnhanceTools";
import { useVideoInterpolationTools } from "@canvas/hooks/flow/node/useVideoInterpolationTools";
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
import type {
  HdEnhanceModel,
  HdEnhanceResolution,
} from "@canvas/hooks/flow/node/useHdEnhanceTools";
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

export const UploadNode = memo(function UploadNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const { updateNode, projectId, isReadOnly } =
    useFlowContext();
  const { setNodes, setEdges, fitView, getNodes, getEdges } = useReactFlow();
  const updateProjectMutation = useUpdateFlowProject();
  const [isAssetMetaDialogOpen, setIsAssetMetaDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [localName, setLocalName] = useState((data?.name as string) || t("handle.upload"));
  const [isEditingName, setIsEditingName] = useState(false);

  // 上传成功后 data.name 会改成文件名；选中时标题输入框读的是 localName，需要跟着同步
  useEffect(() => {
    if (isEditingName) return;
    const nextName = typeof data?.name === "string" ? data.name.trim() : "";
    setLocalName(nextName || t("handle.upload"));
  }, [data?.name, isEditingName, t]);
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;

  // 上传节点加载时懒迁移：补全视频/音频缺少的 duration
  const uploadFileType = data?.uploadedFileType as string | undefined;
  const isVideoUpload = uploadFileType === "video";
  const isAudioUpload = uploadFileType === "audio";
  useFillMissingVideoDurations(
    isVideoUpload ? (data?.result as string | undefined) : undefined,
    id,
    updateNode,
  );
  useFillMissingAudioDurations(
    isAudioUpload ? (data?.result as string | undefined) : undefined,
    id,
    updateNode,
  );

  // 从 data 读取上传的文件 URL
  // 从 result 解析媒体对象数组
  const mediaObjects = useMemo(
    () => parseMediaObjects(data?.result as string),
    [data?.result]
  );
  const mediaUrl = mediaObjects.length > 0 ? mediaObjects[0]?.url : undefined;
  const mediaUrls = useMemo(
    () => mediaObjects.map((obj) => obj.url),
    [mediaObjects]
  );

  // 获取上传的文件类型（从节点数据或根据 URL 推断）
  const uploadedFileType = useMemo(() => {
    const savedType = data?.uploadedFileType as string | undefined;
    if (savedType) return savedType;

    // 如果没有保存的类型，根据 URL 扩展名推断
    if (mediaUrl) {
      const ext = mediaUrl.toLowerCase().split(".").pop();
      if (["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext || "")) {
        return "image";
      }
      if (["mp4", "webm", "mov", "avi"].includes(ext || "")) {
        return "video";
      }
      if (["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(ext || "")) {
        return "audio";
      }
    }

    return "image"; // 默认返回 image 以保持向后兼容
  }, [data?.uploadedFileType, mediaUrl]);
  useImageNodeContextAction(
    id,
    !isReadOnly && uploadedFileType === "image",
    (action) => {
      if (action === "createAsset") {
        setIsAssetMetaDialogOpen(true);
        return;
      }
      if (mediaUrl && uploadedFileType === "image" && projectId !== "new") {
        updateProjectMutation.mutate(
          {
            projectId,
            cover_url: mediaUrl,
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
    },
  );

  // 显示名称：编辑时使用本地状态，否则使用 data.name
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  const imageObjectsForTools = useMemo(
    () => (uploadedFileType === "image" ? mediaObjects : []),
    [uploadedFileType, mediaObjects],
  );
  const imageUrlsForTools = useMemo(
    () => imageObjectsForTools.map((obj) => obj.url),
    [imageObjectsForTools],
  );
  const sourceAssetIds = useMemo(
    () =>
      imageObjectsForTools
        .map((obj) => obj.assetId)
        .filter((assetId): assetId is string => !!assetId),
    [imageObjectsForTools],
  );
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);

  const fileTypeLabel =
    uploadedFileType === "image" ||
    uploadedFileType === "video" ||
    uploadedFileType === "audio"
      ? uploadedFileType
      : "file";
  const previewType = uploadedFileType === "video" ? "video" : uploadedFileType === "audio" ? "audio" : "image";

  const actions = useMediaNodeActions({
    urls: mediaUrls,
    fileTypeLabel,
    previewType,
    nodeName: displayName,
  });

  const { addNode, addNodeAfter, addNodeWithEdge } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const toolAddNodeWithEdge = withToolCauseEdge(addNodeWithEdge);
  const nodes = getNodes();

  const [drawingBackgroundReady, setDrawingBackgroundReady] = useState(false);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>("pen");
  const [drawingHistory, setDrawingHistory] = useState({
    canUndo: false,
    canRedo: false,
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
    imageUrls: imageUrlsForTools,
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
    imageObjects: imageObjectsForTools,
    fitView,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const expand = useExpandTools({
    nodeId: id,
    projectId,
    imageObjects: imageObjectsForTools,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const multiAngle = useMultiAngleTools({
    nodeId: id,
    projectId,
    imageObjects: imageObjectsForTools,
    imageWidth: 0,
    imageHeight: 0,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    updateSingleNode,
  });
  const reversePrompt = useReversePromptTools({
    nodeId: id,
    projectId,
    imageObjects: imageObjectsForTools,
    fitView,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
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
  const subtitleEraseVideoObjects = useMemo(
    () => (uploadedFileType === "video" ? mediaObjects : []),
    [uploadedFileType, mediaObjects],
  );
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
    videoObjects: subtitleEraseVideoObjects,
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
    videoObjects: subtitleEraseVideoObjects,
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
    videoObjects: subtitleEraseVideoObjects,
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
    videoObjects: subtitleEraseVideoObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });
  const audioUploadObjects = useMemo(
    () => (uploadedFileType === "audio" ? mediaObjects : []),
    [uploadedFileType, mediaObjects],
  );
  const audioTools = useAudioNodeTools({
    nodeId: id,
    projectId,
    selected: Boolean(selected),
    audioObjects: audioUploadObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });
  const isVideoMedia = uploadedFileType === "video";
  const colorLut = useColorLutTools({
    nodeId: id,
    kind: isVideoMedia ? "video" : "image",
    selected: Boolean(selected),
    projectId,
    mediaObjects: isVideoMedia ? subtitleEraseVideoObjects : imageObjectsForTools,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
    getSourceMediaSize: isVideoMedia ? getSourceMediaSize : undefined,
  });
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
    result:
      uploadedFileType === "video"
        ? (data?.result as string | undefined)
        : undefined,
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
    videoUrl: uploadedFileType === "video" ? mediaUrl : undefined,
    sourceAssetIds:
      uploadedFileType === "video"
        ? mediaObjects
            .map((obj) => obj.assetId)
            .filter((assetId): assetId is string => !!assetId)
        : [],
    projectId,
    videoRef: subtitleEraseVideoRef,
    addNodeAfter: toolAddNodeAfter,
  });
  const { isSubtitleEraseMode, close: closeSubtitleErase } = subtitleErase;
  const { isVideoEnhanceMode, close: closeVideoEnhance } = videoEnhance;
  const { isVideoInterpolationMode, close: closeVideoInterpolation } = videoInterpolation;
  const isToolMode = isSubtitleEraseMode || isVideoEnhanceMode || isVideoInterpolationMode;
  // 图片上传的调色与 HD / 多角度一样保留工具栏，只有视频调色按视频工具模式处理
  const isMediaToolMode = isToolMode || (colorLut.isColorLutMode && isVideoMedia);
  const nodeStatus = ((data?.status as string) || "idle") as NodeStatus;
  const nodeChrome = isVideoClipMode
    ? resolveVideoClipNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo: uploadedFileType === "video",
        isVideoClipMode: true,
      })
    : resolveSubtitleEraseNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo: uploadedFileType === "video",
        isSubtitleEraseMode: isMediaToolMode,
      });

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

  // ✅ 画笔相关状态
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [strokeColor, setStrokeColor] = useState("#FF0000");

  // ✅ 裁剪比例状态
  const [cropAspectRatio, setCropAspectRatio] = useState<number | undefined>(
    undefined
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
      })
    );
  }, [isDrawingMode, isCropMode, isGridCropMode, isExpandMode, colorLut.isColorLutMode, id, setNodes]);

  // 对齐竞品：扩图模式仅工具栏关闭退出；Esc / 点画布取消选中不退出

  // ✅ 根据上传图片的实际尺寸调整节点大小（仅对图片文件）
  useEffect(() => {
    if (!mediaUrl || uploadedFileType !== "image") return;

    // 检查是否已经根据此图片调整过尺寸（避免重复调整）
    const lastResizedImageUrl = data?.lastResizedImageUrl as string | undefined;
    if (lastResizedImageUrl === mediaUrl) return;

    let cancelled = false;

    const tryLoadImage = (
      src: string
    ): Promise<{ w: number; h: number } | null> =>
      new Promise((resolve) => {
        const img = new window.Image();
        img.onload = () =>
          resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = src;
      });

    void (async () => {
      const direct = await tryLoadImage(mediaUrl);
      let size = direct;
      if (!size) {
        const accessibleUrl = await getOssAccessibleUrl(mediaUrl).catch(
          () => mediaUrl
        );
        size = await tryLoadImage(accessibleUrl || mediaUrl);
      }

      if (cancelled || !size || size.w <= 0 || size.h <= 0) {
        return;
      }

      const aspectRatio = size.w / size.h;
      const { width, height } = calculateNodeDimensionsByAspectRatio(
        aspectRatio,
        NODE_DEFAULT_HEIGHT
      );

      updateNode(id, {
        width,
        height,
        lastResizedImageUrl: mediaUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [mediaUrl, uploadedFileType, id, updateNode, data?.lastResizedImageUrl]);

  // ✅ 根据上传视频的实际尺寸调整节点大小（仅对视频文件）
  useEffect(() => {
    if (!mediaUrl || uploadedFileType !== "video") return;

    // 检查是否已经根据此视频调整过尺寸（避免重复调整）
    const lastResizedVideoUrl = data?.lastResizedVideoUrl as string | undefined;
    if (lastResizedVideoUrl === mediaUrl) return;

    let cancelled = false;

    const tryLoadVideo = (
      src: string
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
      const direct = await tryLoadVideo(mediaUrl);
      let size = direct;
      if (!size) {
        const accessibleUrl = await getOssAccessibleUrl(mediaUrl).catch(
          () => mediaUrl
        );
        size = await tryLoadVideo(accessibleUrl || mediaUrl);
      }

      if (cancelled || !size) {
        return;
      }

      const aspectRatio = size.w / size.h;
      const { width, height } = calculateNodeDimensionsByAspectRatio(
        aspectRatio,
        NODE_DEFAULT_HEIGHT
      );

      updateNode(id, {
        width,
        height,
        lastResizedVideoUrl: mediaUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [mediaUrl, uploadedFileType, id, updateNode, data?.lastResizedVideoUrl]);

  // 验证文件
  const validateFile = useCallback((file: File): string | null => {
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    const isAudio = file.type.startsWith("audio/");

    if (!isImage && !isVideo && !isAudio) {
      return t("upload.imagesOnly");
    }
    if (file.size > MAX_FILE_SIZE) {
      return t("upload.tooBig", { size: MAX_FILE_SIZE / 1024 / 1024 });
    }
    return null;
  }, [t]);

  // 处理文件上传
  // 获取图片尺寸的辅助函数
  const getImageDimensions = useCallback(
    (file: File): Promise<{ width: number; height: number }> => {
      return new Promise<{ width: number; height: number }>(
        (resolve, reject) => {
          const img = new window.Image();
          img.onload = () => {
            resolve({ width: img.width, height: img.height });
          };
          img.onerror = () => {
            reject(new Error("Failed to load image"));
          };
          img.src = URL.createObjectURL(file);
        }
      );
    },
    []
  );

  const handleFileUpload = useCallback(
    async (file: File) => {
      const error = validateFile(file);
      if (error) {
        toast.error(error);
        return;
      }

      const uploadedFileType = getUploadMediaKindFromMimeType(file.type);
      if (!uploadedFileType) return;

      updateNode(id, getUploadMediaPendingUpdates(uploadedFileType));
      setUploading(true);
      try {
        // 1. 获取预签名 URL
        const { url, headers, publicUrl } = await getOssUploadUrl(
          file.name,
          file.type
        );

        // 2. 上传到 OSS
        await uploadToOss(file, url, headers);

        // 3. 获取图片尺寸（如果是图片的话）
        let dimensions = null;
        if (file.type.startsWith("image/")) {
          try {
            dimensions = await getImageDimensions(file);
          } catch (error) {
            console.warn("Failed to read image size:", error);
          }
        }

        // 4. 创建资产记录
        const asset = await createAsset({
          file_name: file.name,
          oss_url: publicUrl,
          file_size: file.size,
          file_type: file.type.startsWith("image/")
            ? "image"
            : file.type.startsWith("video/")
            ? "video"
            : file.type.startsWith("audio/")
            ? "audio"
            : "other",
          project_id: projectId !== "new" ? projectId : undefined,
          width: dimensions?.width,
          height: dimensions?.height,
          source_node_type: "uploadNode",
        });

        // 5. 更新节点数据（使用新格式）
        const newResult = serializeMediaResult([
          { url: publicUrl, assetId: asset.id },
        ]);

        const uploadedName = fileNameWithoutExtension(file.name);
        updateNode(id, {
          result: newResult,
          status: "completed",
          uploadedFileType, // 保存文件类型到节点数据
          ...(uploadedName ? { name: uploadedName } : {}),
        });

        const fileTypeLabel = file.type.startsWith("image/")
          ? t("tasks.image")
          : file.type.startsWith("video/")
          ? t("tasks.video")
          : file.type.startsWith("audio/")
          ? t("tasks.audio")
          : t("upload.file");
        toast.success(t("upload.uploaded", { type: fileTypeLabel }));
      } catch (error) {
        console.error("Upload failed:", error);
        const errorMessage =
          error instanceof Error ? error.message : t("upload.failed");
        toast.error(errorMessage);
        updateNode(id, {
          status: "failed",
          error: errorMessage,
        });
      } finally {
        setUploading(false);
      }
    },
    [
      id,
      updateNode,
      getImageDimensions,
      projectId,
      t,
      validateFile,
    ]
  );

  // 处理文件选择
  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (isReadOnly) return;
      const files = e.target.files;
      if (!files || files.length === 0) return;

      // 只取第一个文件
      const file = files[0];
      handleFileUpload(file);

      // 清空 input，允许重复选择同一文件
      e.target.value = "";
    },
    [handleFileUpload, isReadOnly]
  );

  // 处理拖拽上传
  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (isReadOnly) return;

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handleFileUpload(files[0]);
      }
    },
    [handleFileUpload, isReadOnly]
  );

  // 触发文件选择
  const handleUploadClick = () => {
    if (isReadOnly) return;
    fileInputRef.current?.click();
  };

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
      uploadedFileType === "image" &&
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
        isExpandMode ||
        isMediaToolMode ||
        isVideoClipMode ||
        audioTools.isToolMode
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
        isVisible={selected && !isReadOnly && !isExpandMode && !isMediaToolMode && !isVideoClipMode && !isGridCropMode && !audioTools.isToolMode}
        keepAspectRatio={!!mediaUrl && uploadedFileType === "image"}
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

      {!isReadOnly &&
        isExpandMode &&
        expandImageUrl &&
        uploadedFileType === "image" && (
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

      {/* 节点工具栏 - 只有在有媒体文件且不在画笔/裁剪模式时显示 */}
      {showSingle &&
        !isReadOnly &&
        !isDrawingMode &&
        !isCropMode &&
        !isGridCropMode &&
        !isExpandBusy &&
        !isMediaToolMode &&
        !audioTools.isToolMode &&
        mediaUrl && (
          <NodeToolbar
            selected={showSingle}
            activeItems={[
              ...(isMultiAngleMode ? ["multiAngle"] : []),
              ...(colorLut.isColorLutMode ? ["colorLut"] : []),
            ]}
            items={
              uploadedFileType === "image"
                ? imageNodeToolbarLayout({
                    hasImages: Boolean(mediaUrl),
                    canMultiAngle: !isReadOnly && Boolean(mediaUrl),
                  }).items
                : uploadedFileType === "video"
                  ? videoNodeToolbarLayout({
                      showEntry: nodeChrome.showEntry,
                      canSeparate: avSeparate.canSeparate || avSeparate.isSeparating,
                    }).items
                  : audioNodeToolbarLayout().items
            }
            overflowItems={
              uploadedFileType === "image"
                ? imageNodeToolbarLayout({
                    hasImages: Boolean(mediaUrl),
                    canMultiAngle: !isReadOnly && Boolean(mediaUrl),
                  }).overflowItems
                : []
            }
            loadingItems={[
              ...(isHdLoading ? ["hd"] : []),
              ...(isReversePromptLoading ? ["reversePrompt"] : []),
              ...(isDownloadLoading ? ["download"] : []),
              ...(avSeparate.isSeparating ? ["avSeparate"] : []),
              ...(videoFrameCapture.isCapturing ? ["videoFrameCapture"] : []),
              ...(isVideoClipBusy ? ["videoClip"] : []),
              ...(colorLut.isBusy ? ["colorLut"] : []),
              ...(audioTools.clip.isBusy ? ["audioClip"] : []),
              ...(audioTools.adjust.isBusy ? ["audioAdjust"] : []),
            ]}
            disabledItems={[
              ...(!mediaUrl ? ["download"] : []),
              ...(uploadedFileType !== "image" ? ["hd"] : []),
              ...(avSeparate.isDisabled ? ["avSeparate"] : []),
              ...(colorLut.unsupportedHint ? ["colorLut"] : []),
            ]}
            labelOverrides={
              avSeparate.isSeparating ? { avSeparate: t("processed.separating") } : undefined
            }
            itemHints={{
              ...(avSeparate.disableHint ? { avSeparate: avSeparate.disableHint } : {}),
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
              if (toolId !== "hd" || uploadedFileType === "image") return undefined;
              return (
                <button
                  type="button"
                  className={cn(
                    FLOW_NODE_TOOLBAR_BUTTON_BASE,
                    FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
                  )}
                  title={t("upload.hdImageOnly")}
                  aria-label={t("upload.hdImageOnly")}
                  disabled
                >
                  <Hd className="size-[18px]" strokeWidth={1.75} />
                </button>
              );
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
                    toast.error(t("upload.noClip"));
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
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  setIsHdDialogOpen(false);
                  videoClip.close();
                  closeSubtitleErase();
                  videoEnhance.close();
                  videoInterpolation.close();
                  colorLut.open();
                  break;
                case "avSeparate":
                  void avSeparate.separate();
                  break;
                case "hd":
                  if (uploadedFileType !== "image") {
                    toast.error(t("upload.hdImageOnly"));
                    break;
                  }
                  if (isExpandMode) handleCloseExpand();
                  if (isMultiAngleMode) closeMultiAngle();
                  colorLut.close();
                  setIsHdDialogOpen(true);
                  break;
                case "expand":
                  if (uploadedFileType !== "image") {
                    toast.error(t("upload.expandImageOnly"));
                    break;
                  }
                  if (isDrawingMode && !handleCloseDrawing(true)) break;
                  if (isCropMode) handleCloseCrop();
                  if (isGridCropMode) handleCloseGridCrop();
                  if (isMultiAngleMode) closeMultiAngle();
                  setIsHdDialogOpen(false);
                  colorLut.close();
                  void handleExpandTool();
                  break;
                case "multiAngle":
                  if (uploadedFileType !== "image" || !mediaUrl) break;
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
                case "audioClip":
                  audioTools.openClip();
                  break;
                case "audioAdjust":
                  audioTools.openAdjust();
                  break;
                case "download":
                  handleDownloadTool();
                  break;
                case "fullscreen":
                  handleFullscreenTool();
                  break;
                case "setCover":
                  // 设置封面：使用第一张图片（仅图片类型）
                  if (
                    mediaUrl &&
                    uploadedFileType === "image" &&
                    projectId !== "new"
                  ) {
                    updateProjectMutation.mutate(
                      {
                        projectId,
                        cover_url: mediaUrl,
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
                      }
                    );
                  }
                  break;
                case "createAsset":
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

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={t("handle.upload")}
        status={nodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      {/* HD 增强弹窗（与操作区同层） */}
      {showSingle && !isReadOnly && mediaUrl && uploadedFileType === "image" && (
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

      {showSingle && !isReadOnly && mediaUrl && uploadedFileType === "image" && (
        <ReversePromptPanel
          open={isReversePromptPanelOpen}
          provider={reversePromptProvider}
          onProviderChange={setReversePromptProvider}
          loading={isReversePromptLoading}
          onClose={closeReversePromptPanel}
          onSubmit={() => void submitReversePrompt()}
        />
      )}

      {/* 输入 Handle - 左侧连接点 */}
      <CustomHandle
        type="target"
        position={Position.Left}
        id="in"
        menuOptions={getHandleMenuOptions("uploadNode", "target")}
        hideIcon={isExpandBusy}
      />
      {/* 输出 Handle - 右侧连接点 */}
      <CustomHandle
        type="source"
        position={Position.Right}
        id="out"
        menuOptions={getHandleMenuOptions("uploadNode", "source")}
        hideIcon={isExpandBusy}
      />

      {/* 节点内容 */}
      <Card
        className={`node-surface flex-1 flex flex-col border-2 overflow-hidden relative transition-shadow ${
          selected ? "shadow-lg border-white/40" : "border-white/20"
        }`}
      >
        {/* 隐藏的文件输入 */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*,audio/*"
          onChange={handleFileSelect}
          className="hidden"
          disabled={isReadOnly}
        />

        {/* 上传区域 */}
        {!mediaUrl ? (
          <NodeUploadPrompt
            title={t("upload.drop")}
            hint={t("upload.hint")}
            uploading={uploading || data?.status === "pending"}
            uploadingLabel={t("imageNode.uploading")}
            onPick={handleUploadClick}
            onDrop={handleDrop}
          />
        ) : (
          <div
            className={`relative flex-1 bg-background ${
              isDrawingMode ? "pointer-events-none" : ""
            }`}
          >
            {/* ✅ 媒体层 - 根据文件类型显示（图片/视频/音频） */}
            {mediaUrl && (
              <div
                ref={(el) => {
                  expandImageAreaRef.current = el;
                  subtitleEraseContainerRef.current = el;
                }}
                className="absolute inset-0 bg-background z-0"
              >
                <CanvasMedia
                  nodeId={id}
                  type={
                    uploadedFileType === "image"
                      ? "image"
                      : uploadedFileType === "video"
                      ? "video"
                      : uploadedFileType === "audio"
                      ? "audio"
                      : "image"
                  }
                  src={mediaUrl}
                  alt={`Uploaded ${uploadedFileType}`}
                  selected={selected}
                  className={
                    expandFrameReady
                      ? "w-full h-full object-contain opacity-0"
                      : isSubtitleEraseMode && uploadedFileType === "video"
                        ? "w-full h-full object-contain"
                        : isExpandMode && uploadedFileType === "image"
                          ? "w-full h-full object-contain"
                          : "w-full h-full object-cover"
                  }
                  mediaRef={
                    uploadedFileType === "video"
                      ? subtitleEraseVideoRef
                      : undefined
                  }
                  eager={(isMediaToolMode || isVideoClipMode) && uploadedFileType === "video"}
                  onVideoDoubleClick={
                    uploadedFileType === "video" ? handleFullscreenTool : undefined
                  }
                />
                {isVideoClipMode && uploadedFileType === "video" && (
                  <VideoClipPreviewControls
                    playhead={videoClipPlayhead}
                    duration={videoClip.duration}
                    isPlaying={isVideoClipPlaying}
                    onTogglePlay={videoClip.togglePlay}
                  />
                )}
                {isSubtitleEraseMode && uploadedFileType === "video" && (
                  <SubtitleEraseOverlay
                    videoRef={subtitleEraseVideoRef}
                    containerRef={subtitleEraseContainerRef}
                    regions={subtitleErase.draft.eraseRatioLocations}
                    selectedRegionIndex={subtitleErase.selectedRegionIndex}
                    disabled={subtitleErase.isSubmitting}
                    onRegionsChange={subtitleErase.setRegions}
                    onSelectedRegionIndexChange={
                      subtitleErase.setSelectedRegionIndex
                    }
                  />
                )}
                {colorLut.isColorLutMode && (isVideoMedia || uploadedFileType === "image") && (
                  <ColorLutPreviewOverlay
                    kind={isVideoMedia ? "video" : "image"}
                    videoRef={isVideoMedia ? subtitleEraseVideoRef : undefined}
                    imageUrl={isVideoMedia ? undefined : mediaUrl}
                    lut={colorLut.previewLut}
                    grade={colorLut.previewGrade}
                    hidden={colorLut.isComparing}
                    compareMode={colorLut.compareMode}
                    afterLabel={colorLut.previewPresetName}
                    hovering={colorLut.isHoverPreview}
                    resetEpoch={colorLut.previewResetEpoch}
                    onVideoDoubleClick={isVideoMedia ? handleFullscreenTool : undefined}
                  />
                )}
              </div>
            )}

            {/* ✅ 绘图画布 - 覆盖在图片上方（绘图模式，仅图片） */}
            {isDrawingMode && mediaUrl && uploadedFileType === "image" && (
              <NodeDrawingCanvas
                ref={drawingCanvasRef}
                enabled={isDrawingMode && !isSavingDrawing}
                tool={drawingTool}
                onToolChange={setDrawingTool}
                strokeWidth={strokeWidth}
                strokeColor={strokeColor}
                backgroundImageUrl={mediaUrl}
                backgroundFit="cover"
                paintBackground={false}
                onHistoryChange={setDrawingHistory}
                onBackgroundReadyChange={setDrawingBackgroundReady}
              />
            )}

            {/* ✅ 裁剪器 - 覆盖在图片上方（裁剪模式，仅图片） */}
            {isCropMode && cropImageUrl && uploadedFileType === "image" && (
              <div className="absolute inset-0 z-20">
                <ImageCropper
                  ref={cropCanvasRef}
                  imageUrl={cropImageUrl}
                  aspectRatio={cropAspectRatio}
                />
              </div>
            )}

            {/* 切分预览网格 */}
            {isGridCropMode &&
              gridCropImageUrl &&
              gridCropReady &&
              uploadedFileType === "image" && (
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

            {/* 选中时显示上传按钮（不在绘图/裁剪模式时显示） */}
            {selected &&
              !isDrawingMode &&
              !isCropMode &&
              !isGridCropMode &&
              !isExpandBusy &&
              !isMediaToolMode &&
              !isVideoClipMode &&
              !colorLut.isColorLutMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleUploadClick();
                }}
                disabled={uploading}
                title={t("upload.reupload")}
                aria-label={t("upload.reupload")}
                className="nodrag absolute top-2 right-2 z-30 flex size-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-black/45 text-zinc-300 backdrop-blur-md transition-colors hover:bg-black/65 hover:text-white disabled:pointer-events-none disabled:opacity-50"
              >
                <RefreshCw className="size-4" strokeWidth={1.75} />
              </button>
            )}
            {/* 上传中遮罩 */}
            {uploading && (
              <div className="absolute inset-0 bg-black/50 flex items-center justify-center z-40">
                <div className="flex flex-col items-center gap-2">
                  <CrescentSpinner size={36} label={t("imageNode.uploading")} />
                  <p className="text-sm text-white">{t("imageNode.uploading")}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {!isReadOnly &&
        isMultiAngleMode &&
        uploadedFileType === "image" &&
        mediaUrl && (
          <MultiAnglePanel
            imageUrl={mediaUrl}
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

      {isSubtitleEraseMode && uploadedFileType === "video" && (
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

      {isVideoEnhanceMode && uploadedFileType === "video" && (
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

      {isVideoInterpolationMode && uploadedFileType === "video" && (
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

      {audioTools.clip.isAudioClipMode && uploadedFileType === "audio" && (
        <AudioClipPanel
          open
          duration={audioTools.clip.duration}
          range={audioTools.clip.range}
          playhead={audioTools.clip.playhead}
          isPlaying={audioTools.clip.isPlaying}
          isSubmitting={audioTools.clip.isSubmitting}
          confirmDisabled={
            !isAudioClipRangeValid(audioTools.clip.duration, audioTools.clip.range)
          }
          peaks={audioTools.clip.peaks}
          onRangeChange={(start, end) => audioTools.clip.setRange(start, end)}
          onPlayheadChange={audioTools.clip.scrubTo}
          onTogglePlay={audioTools.clip.togglePlay}
          onSubmit={() => void audioTools.clip.submit()}
          onClose={audioTools.clip.close}
        />
      )}

      {audioTools.adjust.isAudioAdjustMode && uploadedFileType === "audio" && (
        <AudioAdjustPanel
          open
          duration={audioTools.adjust.duration}
          params={audioTools.adjust.params}
          isPreviewing={audioTools.adjust.isPreviewing}
          isSubmitting={audioTools.adjust.isSubmitting}
          confirmDisabled={audioTools.adjust.confirmDisabled}
          onParamsChange={audioTools.adjust.setParams}
          onPreview={() => void audioTools.adjust.preview()}
          onReset={audioTools.adjust.reset}
          onSubmit={() => void audioTools.adjust.submit()}
          onClose={audioTools.adjust.close}
        />
      )}

      {videoClip.isVideoClipMode && uploadedFileType === "video" && (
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
        <ColorLutToolPanel
          tool={colorLut}
          videoRef={isVideoMedia ? subtitleEraseVideoRef : undefined}
        />
      )}

      {/* 媒体预览 Lightbox */}
      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type={
          uploadedFileType === "image"
            ? "image"
            : uploadedFileType === "video"
            ? "video"
            : uploadedFileType === "audio"
            ? "audio"
            : "image"
        }
        urls={mediaUrls}
        nodeName={displayName}
      />

      <AssetMetaDialog
        open={!isReadOnly && isAssetMetaDialogOpen}
        onOpenChange={setIsAssetMetaDialogOpen}
        assetId={mediaObjects[0]?.assetId}
        previewUrl={mediaObjects[0]?.url}
        previewType={
          uploadedFileType === "image"
            ? "image"
            : uploadedFileType === "video"
            ? "video"
            : "audio"
        }
      />

      {selected && !isReadOnly && isGridCropMode && gridCropImageUrl && uploadedFileType === "image" && (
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
