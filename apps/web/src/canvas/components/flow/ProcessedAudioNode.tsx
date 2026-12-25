"use client";

import { useTranslations } from "next-intl";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NodeProps } from "@xyflow/react";
import { NodeResizer, Position, useReactFlow } from "@xyflow/react";

import { AudioAdjustPanel } from "@canvas/components/flow/AudioAdjustPanel";
import { AudioClipPanel } from "@canvas/components/flow/AudioClipPanel";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { Card } from "@canvas/components/ui/card";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { useFillMissingAudioDurations } from "@canvas/hooks/flow/node/useFillMissingAudioDurations";
import {
  useMediaNodeActions,
  createUpdateSingleNode,
} from "@canvas/hooks/flow/node/useMediaNodeActions";
import { useAudioNodeTools } from "@canvas/hooks/flow/node/useAudioNodeTools";
import { useFlowAddNodeFromContext, withToolCause } from "@canvas/hooks/flow/useFlowAddNode";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH, getNodeTypeDefaultName } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { audioNodeToolbarLayout } from "@canvas/lib/flow/audioNodeToolbar";
import { isAudioClipRangeValid } from "@canvas/lib/flow/audioClip";
import {
  isAudioProcessStalePending,
  staleAudioProcessPendingError,
} from "@canvas/lib/flow/audioClip";
import { useAudioProcessLockStore } from "@canvas/stores/audioProcessLockStore";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

export const ProcessedAudioNode = memo(function ProcessedAudioNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const { updateNode, isReadOnly, projectId } = useFlowContext();
  const { setNodes, setEdges } = useReactFlow();
  const [localName, setLocalName] = useState(
    (data?.name as string) || getNodeTypeDefaultName("processedAudioNode"),
  );
  const [isEditingName, setIsEditingName] = useState(false);
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;
  const { addNodeAfter } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);
  const stalePendingOnMountRef = useRef({
    status: data?.status,
    result: data?.result,
    task_id: data?.task_id,
    clipParams: data?.clipParams,
    adjustParams: data?.adjustParams,
  });

  useEffect(() => {
    if (
      !isAudioProcessStalePending(
        stalePendingOnMountRef.current,
        useAudioProcessLockStore.getState().isProcessingResult(id),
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
          error: staleAudioProcessPendingError(
            stalePendingOnMountRef.current,
            tTools,
          ),
        },
      })),
    );
  }, [id, setNodes, tTools, updateSingleNode]);

  const status = (data?.status as string) || "idle";
  const processedResult = data?.result as string | undefined;
  const audioObjects = useMemo(
    () => parseMediaObjects(processedResult),
    [processedResult],
  );
  const audioUrls = useMemo(
    () => audioObjects.map((audio) => audio.url),
    [audioObjects],
  );
  const audioUrl = audioUrls[0];

  useFillMissingAudioDurations(processedResult, id, updateNode);

  const {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreenTool,
    handleDownloadTool,
    isDownloadLoading,
  } = useMediaNodeActions({
    urls: audioUrls,
    fileTypeLabel: "audio",
    previewType: "audio",
    nodeName: isEditingName ? localName : (data?.name as string) || localName,
  });

  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;
  const nodeStatus = status as NodeStatus;
  const isPending =
    !audioUrl && (nodeStatus === "pending" || nodeStatus === "processing");
  const isFailed = nodeStatus === "failed" && !audioUrl;
  const audioTools = useAudioNodeTools({
    nodeId: id,
    projectId,
    selected: Boolean(selected),
    audioObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });
  const audioToolbar = audioNodeToolbarLayout();

  const handleLightboxClose = useCallback(() => {
    setIsLightboxOpen(false);
  }, [setIsLightboxOpen]);

  return (
    <div
      className={`relative flex flex-col gap-3 overflow-visible ${
        !selected || audioTools.isToolMode ? "nopan" : ""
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
        isVisible={selected && !isReadOnly && !audioTools.isToolMode}
        lineClassName="border-2"
      />

      {showSingle && !isReadOnly && audioUrl && !audioTools.isToolMode && (
        <NodeToolbar
          selected={showSingle}
          items={audioToolbar.items}
          loadingItems={[
            ...(isDownloadLoading ? ["download"] : []),
            ...(audioTools.clip.isBusy ? ["audioClip"] : []),
            ...(audioTools.adjust.isBusy ? ["audioAdjust"] : []),
          ]}
          onItemClick={(itemId) => {
            switch (itemId) {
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
            }
          }}
        />
      )}

      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("processedAudioNode")}
        status={nodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      <div className="relative min-h-0 flex-1">
        <Card
          className={`node-surface flex h-full flex-col overflow-hidden border-2 p-0 transition-shadow ${
            selected ? "border-white/40 shadow-lg" : "border-white/20"
          }`}
        >
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <NodeTopProgressLine
              status={
                nodeStatus as "pending" | "processing" | "completed" | "failed"
              }
            />
            {audioUrl && (
              <div className="relative h-full w-full bg-background">
                <CanvasMedia
                  nodeId={id}
                  type="audio"
                  src={audioUrl}
                  alt={getNodeTypeDefaultName("processedAudioNode")}
                  selected={selected}
                  className="h-full w-full"
                />
              </div>
            )}
            {isPending && <GenerationPlaceholder type="audio" />}
            {isFailed && (
              <div className="absolute inset-0 flex items-center justify-center p-6">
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
          menuOptions={getHandleMenuOptions("processedAudioNode", "target")}
        />
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("processedAudioNode", "source")}
        />
      </div>

      {showSingle && !isReadOnly && audioTools.clip.isAudioClipMode && (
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

      {showSingle && !isReadOnly && audioTools.adjust.isAudioAdjustMode && (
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

      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type="audio"
        urls={audioUrls}
        nodeName={displayName}
      />
    </div>
  );
});
