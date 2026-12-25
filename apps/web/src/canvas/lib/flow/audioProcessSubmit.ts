import type { Edge, Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { createAsset } from "@canvas/lib/api/assets";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import type { NodeType } from "@canvas/lib/flow/constants";
import type {
  CanvasAction,
  PersistedCanvasCommand,
} from "@canvas/lib/flow/flowCanvasCommands";
import {
  flushToolCreatedNodes,
  patchToolNodeData,
} from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";
import { downloadVideoClipSourceBlob } from "@canvas/lib/media/trimVideoMediabunny";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { useAudioProcessLockStore } from "@canvas/stores/audioProcessLockStore";
import type { CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import { AUDIO_CLIP_RESULT_NODE_TYPE } from "@canvas/lib/flow/audioClip";

export type AudioProcessAssetPayloadInput = {
  fileName: string;
  publicUrl: string;
  fileSize: number;
  duration: number;
  projectId?: string;
  inputAssetId?: string;
};

export function buildAudioProcessAssetPayload({
  fileName,
  publicUrl,
  fileSize,
  duration,
  projectId,
  inputAssetId,
}: AudioProcessAssetPayloadInput): Parameters<typeof createAsset>[0] {
  return {
    file_name: fileName,
    oss_url: publicUrl,
    file_size: fileSize,
    file_type: "audio",
    duration,
    source_node_type: AUDIO_CLIP_RESULT_NODE_TYPE,
    ...(projectId && projectId !== "new" ? { project_id: projectId } : {}),
    ...(inputAssetId ? { input_asset_ids: [inputAssetId] } : {}),
  };
}

async function uploadProcessedAudioBlob(
  blob: Blob,
  fileName: string,
): Promise<{ publicUrl: string }> {
  const mimeType = blob.type || "audio/wav";
  const file = new File([blob], fileName, { type: mimeType });
  const { url, headers, publicUrl } = await getOssUploadUrl(fileName, mimeType);
  await uploadToOss(file, url, headers);
  return { publicUrl };
}

function assertAudioGraphIntact(
  getNodes: () => Node[],
  sourceId: string,
  resultId: string,
) {
  const nodes = getNodes();
  if (
    !nodes.some((node) => node.id === sourceId) ||
    !nodes.some((node) => node.id === resultId)
  ) {
    throw new Error("AUDIO_PROCESS_GRAPH_MISSING");
  }
}

export type OrchestrateAudioProcessSubmitParams = {
  sourceId: string;
  sourceUrl: string;
  sourceAssetId?: string;
  projectId?: string;
  resultName: string;
  resultDuration: number;
  resultNodeData: Record<string, unknown>;
  fileName: string;
  successToastKey: string;
  successToastFallback: string;
  addNodeAfter: (
    nodeId: string,
    nodeType: NodeType,
    options: { data: Record<string, unknown> },
  ) => AddNodeAdjacentResult | undefined;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
  updateSingleNode: (
    nodeId: string,
    updater: (node: Node) => Node,
  ) => (nodes: Node[]) => Node[];
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  dispatchCommand?: (action: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  onResultNodeCreated?: (resultId: string) => void | Promise<void>;
  processBlob: (blob: Blob) => Promise<{ blob: Blob; duration: number }>;
  t?: CanvasToolsT;
};

export async function orchestrateAudioProcessSubmit({
  sourceId,
  sourceUrl,
  sourceAssetId,
  projectId,
  resultDuration,
  resultNodeData,
  fileName,
  successToastKey,
  successToastFallback,
  addNodeAfter,
  getNodes,
  getEdges,
  setNodes,
  setEdges,
  updateSingleNode,
  flushCommands,
  dropPendingForCreatedNodes,
  dispatchCommand,
  submitOperation,
  onResultNodeCreated,
  processBlob,
  t,
}: OrchestrateAudioProcessSubmitParams): Promise<
  "completed" | "rolled_back" | "kept_without_asset"
> {
  const added = addNodeAfter(sourceId, AUDIO_CLIP_RESULT_NODE_TYPE, {
    data: resultNodeData,
  });
  if (!added) {
    throw new Error("无法创建结果节点");
  }

  const createdNodeId = added.nodeId;
  if (!useAudioProcessLockStore.getState().begin(sourceId, createdNodeId)) {
    await rollbackFlushedToolNodes({
      submitOperation,
      projectId,
      nodeIds: [createdNodeId],
      getNodes,
      getEdges,
    });
    throw new Error("无法开始处理");
  }

  let assetUrlWritten = false;
  let publicUrl = "";
  let writtenDuration = resultDuration;

  const writeCompletedResult = async (url: string, assetId?: string) => {
    const result = serializeMediaResult([
      {
        url,
        ...(assetId ? { assetId } : {}),
        duration: writtenDuration,
      },
    ]);
    patchToolNodeData({
      dispatchCommand,
      projectId,
      nodeId: createdNodeId,
      data: { result, status: "completed" },
      setNodes,
      updateSingleNode,
    });
  };

  const rollbackNode = async () => {
    await rollbackFlushedToolNodes({
      submitOperation,
      projectId,
      nodeIds: [createdNodeId],
      getNodes,
      getEdges,
    });
  };

  try {
    const flushed = await flushToolCreatedNodes({
      t,
      flushCommands,
      dropPendingForCreatedNodes,
      createdNodeIds: [createdNodeId],
      getNodes,
      getEdges,
      setNodes,
      setEdges,
    });
    if (!flushed) {
      throw new Error("保存失败");
    }

    const sourceBlob = await downloadVideoClipSourceBlob(sourceUrl);
    assertAudioGraphIntact(getNodes, sourceId, createdNodeId);

    const processed = await processBlob(sourceBlob);
    writtenDuration = processed.duration;
    assertAudioGraphIntact(getNodes, sourceId, createdNodeId);

    const uploaded = await uploadProcessedAudioBlob(processed.blob, fileName);
    publicUrl = uploaded.publicUrl;
    assetUrlWritten = true;

    const asset = await createAsset(
      buildAudioProcessAssetPayload({
        fileName,
        publicUrl,
        fileSize: processed.blob.size,
        duration: writtenDuration,
        projectId,
        inputAssetId: sourceAssetId,
      }),
    );

    await writeCompletedResult(publicUrl, asset.id);
    toast.success(t?.(successToastKey) || successToastFallback);
    await onResultNodeCreated?.(createdNodeId);
    return "completed";
  } catch (error) {
    if (assetUrlWritten) {
      await writeCompletedResult(publicUrl);
      toast.warning(t?.("toast.assetRecordFailed") || "资产记录创建失败");
      await onResultNodeCreated?.(createdNodeId);
      return "kept_without_asset";
    }
    await rollbackNode();
    throw error;
  } finally {
    useAudioProcessLockStore.getState().end(sourceId, createdNodeId);
  }
}
