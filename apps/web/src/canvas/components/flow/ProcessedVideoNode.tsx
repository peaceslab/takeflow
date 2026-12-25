"use client";

import { useTranslations } from "next-intl";
import { getNodeTypeDefaultName } from "@canvas/lib/flow/constants";

import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { getOssAccessibleUrl } from "@canvas/lib/api/oss";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { videoNodeToolbarLayout } from "@canvas/lib/flow/videoNodeToolbar";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { useFlowAddNodeFromContext, withToolCause, withToolCauseEdge } from "@canvas/hooks/flow/useFlowAddNode";
import {
  useMediaNodeActions,
  createUpdateSingleNode,
} from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useAvSeparateTools } from "@canvas/hooks/flow/node/useAvSeparateTools";
import { useVideoFrameCapture } from "@canvas/hooks/flow/node/useVideoFrameCapture";
import { useFillMissingVideoDurations } from "@canvas/hooks/flow/node/useFillMissingVideoDurations";
import { useSubtitleEraseTools } from "@canvas/hooks/flow/node/useSubtitleEraseTools";
import { useVideoClipTools } from "@canvas/hooks/flow/node/useVideoClipTools";
import { useVideoEnhanceTools } from "@canvas/hooks/flow/node/useVideoEnhanceTools";
import { useVideoInterpolationTools } from "@canvas/hooks/flow/node/useVideoInterpolationTools";
import { SubtitleEraseOverlay } from "@canvas/components/flow/SubtitleEraseOverlay";
import { SubtitleEraseToolbar } from "@canvas/components/flow/SubtitleEraseToolbar";
import { VideoClipPanel } from "@canvas/components/flow/VideoClipPanel";
import { VideoClipPreviewControls } from "@canvas/components/flow/VideoClipPreviewControls";
import { VideoEnhancePanel } from "@canvas/components/flow/VideoEnhancePanel";
import { VideoInterpolationPanel } from "@canvas/components/flow/VideoInterpolationPanel";
import {
  isSubtitleEraseResultGenerating,
  resolveSubtitleEraseNodeChrome,
  shouldExitSubtitleEraseOnEscape,
} from "@canvas/lib/flow/subtitleErase";
import {
  isVideoClipRangeValid,
  isVideoClipStalePending,
  staleClipPendingError,
  isVideoClipWebCodecsSupported,
  resolveVideoClipNodeChrome,
} from "@canvas/lib/flow/videoClip";
import { useVideoClipLockStore } from "@canvas/stores/videoClipLockStore";
import { useColorLutTools } from "@canvas/hooks/flow/node/useColorLutTools";
import { ColorGradeAdvancedDialog } from "@canvas/components/flow/color-lut/ColorGradeAdvancedDialog";
import { ColorLutToolPanel } from "@canvas/components/flow/color-lut/ColorLutToolPanel";
import { ColorLutPreviewOverlay } from "@canvas/components/flow/color-lut/ColorLutPreviewOverlay";
import { isColorLutStalePending, resolveColorGradeReEdit, staleColorLutPendingError } from "@canvas/lib/flow/colorLut";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useColorLutJobStore } from "@canvas/stores/colorLutJobStore";
import { VideoFrameCaptureMenu } from "@canvas/components/flow/VideoFrameCaptureMenu";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { toast } from "sonner";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { calculateNodeDimensionsByAspectRatio } from "@canvas/lib/flow/node-utils";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";

export const ProcessedVideoNode = memo(function ProcessedVideoNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const { updateNode, projectId, isReadOnly } =
    useFlowContext();
  const { getNodes, getEdges, setNodes, setEdges } = useReactFlow();
  const [localName, setLocalName] = useState(
    (data?.name as string) || getNodeTypeDefaultName("processedVideoNode"),
  );
  const [isEditingName, setIsEditingName] = useState(false);
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;
  const { addNodeAfter, addNodeWithEdge } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const toolAddNodeWithEdge = withToolCauseEdge(addNodeWithEdge);
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);
  const stalePendingOnMountRef = useRef({
    status: data?.status,
    result: data?.result,
    task_id: data?.task_id,
    clipParams: data?.clipParams,
  });

  // 只在结果节点挂载时判一次：刷新后锁为空 → 失败。
  // 本会话剪辑必须在节点挂载前 begin 锁，这里才能继续显示 pending/生成中。
  // 不要订阅 clipInFlight 下降沿，避免本会话 completed setNodes 尚未提交时误标 failed。
  useEffect(() => {
    if (
      !isVideoClipStalePending(
        stalePendingOnMountRef.current,
        useVideoClipLockStore.getState().isClippingResult(id),
      )
    ) {
      return;
    }
    setNodes(
      updateSingleNode(id, (node) => ({
        ...node,
        data: {
          ...node.data,
          status: "failed",
          error: staleClipPendingError(
            stalePendingOnMountRef.current.clipParams,
          ),
        },
      })),
    );
  }, [id, setNodes, updateSingleNode]);

  const colorLutStaleOnMountRef = useRef({
    status: data?.status,
    result: data?.result,
    task_id: data?.task_id,
    colorGradeParams: data?.colorGradeParams,
  });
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
  const colorLutProgress = useColorLutJobStore((state) => state.progressByResultId[id]);

  useFillMissingVideoDurations(
    data?.result as string | undefined,
    id,
    updateNode,
  );

  const status = (data?.status as string) || "idle";
  const processedResult = data?.result as string | undefined;
  const videoObjects = useMemo(
    () => parseMediaObjects(processedResult),
    [processedResult],
  );
  const videoUrls = useMemo(
    () => videoObjects.map((obj) => obj.url),
    [videoObjects],
  );
  const videoUrl = videoUrls[0];
  const nodeStatus = status as NodeStatus;
  const isGenerationPending = isSubtitleEraseResultGenerating({
    task_id: data?.task_id,
    status: data?.status,
    result: data?.result,
  });
  const isPending =
    isGenerationPending ||
    (!videoUrl && (nodeStatus === "pending" || nodeStatus === "processing"));
  const isFailed = nodeStatus === "failed" && !videoUrl;

  const {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreenTool,
    handleDownloadTool,
    isDownloadLoading,
  } = useMediaNodeActions({
    urls: videoUrls,
    fileTypeLabel: "video",
    previewType: "video",
    nodeName: isEditingName ? localName : (data?.name as string) || localName,
  });

  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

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
  const colorGradeReEdit = useMemo(
    () => resolveColorGradeReEdit({ status: data?.status, colorGradeParams: data?.colorGradeParams }),
    [data?.status, data?.colorGradeParams],
  );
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
      status === "completed" && videoUrl !== undefined
        ? processedResult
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
  const hasVideo = videoObjects.length > 0;
  const showVideoClipEntry = status === "completed" && hasVideo;
  const nodeChrome = isVideoClipMode
    ? resolveVideoClipNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo,
        isVideoClipMode: true,
      })
    : resolveSubtitleEraseNodeChrome({
        selected: Boolean(selected),
        showSingle,
        isReadOnly,
        hasVideo,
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

  useEffect(() => {
    if (!videoUrl) return;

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
      if (cancelled || !size) return;

      const aspectRatio = size.w / size.h;
      const dimensions = calculateNodeDimensionsByAspectRatio(
        aspectRatio,
        NODE_DEFAULT_HEIGHT,
      );
      updateNode(id, {
        width: dimensions.width,
        height: dimensions.height,
        lastResizedVideoUrl: videoUrl,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [videoUrl, id, updateNode, data?.lastResizedVideoUrl]);

  const handleLightboxClose = useCallback(() => {
    setIsLightboxOpen(false);
  }, [setIsLightboxOpen]);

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
      }}
    >
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={nodeChrome.showResizer}
        lineClassName="border-2"
        keepAspectRatio={!!videoUrl}
      />

      {nodeChrome.showNodeToolbar && (
        <NodeToolbar
          selected={showSingle}
          activeItems={[
            ...(colorLut.isColorLutMode ? (["colorLut"] as const) : []),
            ...(colorLut.isReEdit ? (["colorGradeEdit"] as const) : []),
          ]}
          items={
            videoNodeToolbarLayout({
              showEntry: nodeChrome.showEntry,
              canSeparate: avSeparate.canSeparate || avSeparate.isSeparating,
              colorGradeEdit: Boolean(colorGradeReEdit),
            }).items
          }
          loadingItems={[
            ...(isDownloadLoading ? ["download"] : []),
            ...(avSeparate.isSeparating ? ["avSeparate"] : []),
            ...(videoFrameCapture.isCapturing ? ["videoFrameCapture"] : []),
            ...(isVideoClipBusy ? ["videoClip"] : []),
            ...(colorLut.isBusy ? ["colorLut", "colorGradeEdit"] : []),
          ]}
          disabledItems={[
            ...(avSeparate.isDisabled ? ["avSeparate"] : []),
            ...(colorLut.unsupportedHint ? ["colorLut", "colorGradeEdit"] : []),
          ]}
          labelOverrides={
            avSeparate.isSeparating ? { avSeparate: t("processed.separating") } : undefined
          }
          itemHints={{
            ...(avSeparate.disableHint ? { avSeparate: avSeparate.disableHint } : {}),
            ...(colorLut.unsupportedHint ? { colorLut: colorLut.unsupportedHint } : {}),
            ...(colorLut.unsupportedHint ? { colorGradeEdit: colorLut.unsupportedHint } : {}),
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
                  toast.error(t("processed.browserUnsupported"));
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
              case "colorGradeEdit":
                if (!colorGradeReEdit) break;
                if (subtitleErase.isSubmitting || videoEnhance.isSubmitting || videoInterpolation.isSubmitting || isVideoClipBusy || colorLut.isBusy) break;
                videoClip.close();
                closeSubtitleErase();
                videoEnhance.close();
                videoInterpolation.close();
                colorLut.openReEdit(colorGradeReEdit);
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

      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("processedVideoNode")}
        status={nodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      <div className="relative flex-1 min-h-0">
        <Card
          className={`node-surface h-full flex flex-col border-2 transition-shadow overflow-hidden p-0 ${
            selected ? "shadow-lg border-white/40" : "border-white/20"
          }`}
        >
          <div className="relative flex-1 min-h-0 overflow-hidden">
            <NodeTopProgressLine
              status={
                nodeStatus as "pending" | "processing" | "completed" | "failed"
              }
            />
            {videoUrl && (
              <div
                ref={subtitleEraseContainerRef}
                className="relative w-full h-full bg-background"
              >
                <CanvasMedia
                  nodeId={id}
                  type="video"
                  src={videoUrl}
                  alt={getNodeTypeDefaultName("processedVideoNode")}
                  selected={selected}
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
                    onSelectedRegionIndexChange={
                      subtitleErase.setSelectedRegionIndex
                    }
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
              </div>
            )}
            {isPending && <GenerationPlaceholder type="video" />}
            {isPending && typeof colorLutProgress === "number" && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-muted-foreground">
                {tTools("colorLut.progress", { percent: Math.round(colorLutProgress * 100) })}
              </div>
            )}
            {isFailed && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
                <p className="text-sm text-muted-foreground">
                  {(data?.error as string) || t("processed.failed")}
                </p>
              </div>
            )}
          </div>
        </Card>

        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("processedVideoNode", "target")}
        />
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("processedVideoNode", "source")}
        />
      </div>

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

      {videoClip.isVideoClipMode && showVideoClipEntry && (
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

      {!isReadOnly && colorLut.isReEdit && <ColorGradeAdvancedDialog tool={colorLut} />}

      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type="video"
        urls={videoUrls}
        nodeName={displayName}
      />

    </div>
  );
});
