"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools, canvasKnown, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";

import { useMemo, useCallback, useEffect, useState } from "react";
import type { CoordinateExtent, Edge, Node } from "@xyflow/react";
import { toast } from "sonner";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import { flushToolCreatedNodes } from "@canvas/lib/flow/toolTaskBind";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { createAsset } from "@canvas/lib/api/assets";
import {
  downloadFile,
  getOssAccessibleUrl,
  getOssUploadUrl,
  uploadToOss,
} from "@canvas/lib/api/oss";
import {
  AV_SEPARATE_AUDIO_NODE_TYPE,
  AV_SEPARATE_SILENT_VIDEO_NODE_TYPE,
  buildAvSeparateNodeNames,
  createAvSeparateAudioNodeData,
  createAvSeparateSilentVideoNodeData,
  planAvSeparateSettledResults,
  resolveAvSeparateDisableHint,
  resolveAvSeparateDisabled,
  resolveAvSeparateOutcomeToast,
  resolveAvSeparateResultPositions,
  resolveCanAvSeparate,
} from "@canvas/lib/flow/avSeparate";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { copyFlowNodeGrouping } from "@canvas/lib/flow/nodeFactory";
import {
  exportAudioTrackBlob,
  exportSilentVideoBlob,
  peekVideoHasAudioTrackCache,
  probeVideoHasAudioTrack,
  probeVideoUrlHasAudioTrack,
  rememberVideoHasAudioTrack,
} from "@canvas/lib/media/avSeparateMediabunny";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { useAvSeparateLockStore } from "@canvas/stores/avSeparateLockStore";

type AvSeparateResultNodeType =
  | typeof AV_SEPARATE_SILENT_VIDEO_NODE_TYPE
  | typeof AV_SEPARATE_AUDIO_NODE_TYPE;

type AvSeparateAssetPayloadInput = {
  fileName: string;
  publicUrl: string;
  fileSize: number;
  fileType: "video" | "audio";
  projectId?: string;
  sourceNodeType: AvSeparateResultNodeType;
  inputAssetId?: string;
};

export function buildAvSeparateAssetPayload({
  fileName,
  publicUrl,
  fileSize,
  fileType,
  projectId,
  sourceNodeType,
  inputAssetId,
}: AvSeparateAssetPayloadInput): Parameters<typeof createAsset>[0] {
  return {
    file_name: fileName,
    oss_url: publicUrl,
    file_size: fileSize,
    file_type: fileType,
    source_node_type: sourceNodeType,
    ...(projectId && projectId !== "new" ? { project_id: projectId } : {}),
    ...(inputAssetId ? { input_asset_ids: [inputAssetId] } : {}),
  };
}

type AvSeparatePlan = ReturnType<typeof planAvSeparateSettledResults>;
type AvSeparateAudioOutput = Awaited<ReturnType<typeof exportAudioTrackBlob>>;

type AvSeparateUploadInput = {
  nodeType: AvSeparateResultNodeType;
  blob: Blob;
  mimeType: string;
  fileExt: string;
  fileType: "video" | "audio";
};

export const AV_SEPARATE_DOWNLOAD_FAILED_MESSAGE =
  "无法下载视频文件，请检查网络或稍后重试";

type AvSeparateDownloadDeps = {
  getAccessibleUrl: (url: string) => Promise<string>;
  fetchDirect: (url: string) => Promise<Blob>;
  downloadViaProxy: (url: string) => Promise<Blob>;
};

async function fetchBlobDirect(url: string): Promise<Blob> {
  const response = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!response.ok) {
    throw new Error(`AV_SEPARATE_DOWNLOAD_HTTP_${response.status}`);
  }
  return response.blob();
}

const defaultDownloadDeps: AvSeparateDownloadDeps = {
  getAccessibleUrl: getOssAccessibleUrl,
  fetchDirect: fetchBlobDirect,
  downloadViaProxy: (url) => downloadFile(url),
};

/**
 * 取源视频字节：优先签名 URL 直连（省一次后端中转），失败（签名接口异常 / CORS /
 * 断网 / 非 2xx）时回退到仓库既有的 `/oss/download` 代理。两条路都失败才算失败。
 */
export async function downloadAvSeparateSourceBlob(
  url: string,
  deps: AvSeparateDownloadDeps = defaultDownloadDeps,
): Promise<Blob> {
  let accessibleUrl = url;
  try {
    accessibleUrl = (await deps.getAccessibleUrl(url)) || url;
  } catch {
    accessibleUrl = url;
  }

  try {
    return await deps.fetchDirect(accessibleUrl);
  } catch {
    // 跨域被拒 / 网络异常 / 非 2xx：回退后端下载代理
  }

  return deps.downloadViaProxy(url);
}

type AvSeparateOrchestrationParams = {
  nodeId: string;
  displayName: string;
  plan: AvSeparatePlan;
  silentBlob?: Blob;
  audioOutput?: AvSeparateAudioOutput;
  addNodeWithEdge: AvSeparateToolsParams["addNodeWithEdge"];
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: AvSeparateToolsParams["setNodes"];
  setEdges: AvSeparateToolsParams["setEdges"];
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  dispatchCommand?: (action: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  projectId?: string;
  uploadOutput: (
    input: AvSeparateUploadInput,
  ) => Promise<{ publicUrl: string; assetId: string }>;
  t?: CanvasToolsT;
};

/** 源节点在处理途中被删除：整体取消并回滚已创建节点，与单侧上传失败区分开。 */
class AvSeparateSourceMissingError extends Error {
  constructor() {
    super("视频节点已删除，已取消");
    this.name = "AvSeparateSourceMissingError";
  }
}

function requireSourceNode(getNodes: () => Node[], nodeId: string): Node {
  const sourceNode = getNodes().find((node) => node.id === nodeId);
  if (!sourceNode) {
    throw new AvSeparateSourceMissingError();
  }
  return sourceNode;
}

export async function orchestrateAvSeparateResults({
  nodeId,
  displayName,
  plan,
  silentBlob,
  audioOutput,
  addNodeWithEdge,
  getNodes,
  getEdges,
  setNodes,
  setEdges,
  uploadOutput,
  flushCommands,
  dropPendingForCreatedNodes,
  projectId,
  submitOperation,
  t,
}: AvSeparateOrchestrationParams): Promise<{
  silentCreated: boolean;
  audioCreated: boolean;
}> {
  const createdIds: string[] = [];
  let silentCreated = false;
  let audioCreated = false;

  try {
    const sourceNode = requireSourceNode(getNodes, nodeId);
    const grouping = copyFlowNodeGrouping(sourceNode);
    const measured = (
      sourceNode as Node & {
        measured?: { width?: number; height?: number };
      }
    ).measured;
    const positions = resolveAvSeparateResultPositions({
      x: sourceNode.position.x,
      y: sourceNode.position.y,
      width:
        typeof sourceNode.width === "number"
          ? sourceNode.width
          : typeof measured?.width === "number"
            ? measured.width
            : NODE_DEFAULT_WIDTH,
      height:
        typeof sourceNode.height === "number"
          ? sourceNode.height
          : typeof measured?.height === "number"
            ? measured.height
            : NODE_DEFAULT_HEIGHT,
    });
    const names = buildAvSeparateNodeNames(displayName, t);

    // 先上传、再建节点：中途刷新不会留下无 task_id 的永久 pending 幽灵节点；
    // 且两侧各自独立，单侧失败不影响另一侧已完成的产物。
    const runSide = async (input: {
      nodeType: AvSeparateResultNodeType;
      blob: Blob;
      mimeType: string;
      fileExt: string;
      fileType: "video" | "audio";
      position: { x: number; y: number };
      name: string;
    }): Promise<boolean> => {
      const uploaded = await uploadOutput({
        nodeType: input.nodeType,
        blob: input.blob,
        mimeType: input.mimeType,
        fileExt: input.fileExt,
        fileType: input.fileType,
      });
      requireSourceNode(getNodes, nodeId);
      const result = serializeMediaResult([
        { url: uploaded.publicUrl, assetId: uploaded.assetId },
      ]);
      const data =
        input.nodeType === AV_SEPARATE_SILENT_VIDEO_NODE_TYPE
          ? createAvSeparateSilentVideoNodeData(input.name, result)
          : createAvSeparateAudioNodeData(input.name, result);
      const added = addNodeWithEdge(nodeId, input.nodeType, input.position, "source", {
        ...grouping,
        data,
        width: NODE_DEFAULT_WIDTH,
        height: NODE_DEFAULT_HEIGHT,
      });
      if (!added) return false;
      createdIds.push(added.nodeId);
      const flushed = await flushToolCreatedNodes({
        t,
        flushCommands,
        dropPendingForCreatedNodes,
        createdNodeIds: [added.nodeId],
        getNodes,
        getEdges,
        setNodes,
        setEdges,
      });
      return flushed;
    };

    if (plan.createSilent && silentBlob) {
      try {
        silentCreated = await runSide({
          nodeType: AV_SEPARATE_SILENT_VIDEO_NODE_TYPE,
          blob: silentBlob,
          mimeType: silentBlob.type || "video/mp4",
          fileExt: "mp4",
          fileType: "video",
          position: positions.silent,
          name: names.silentVideoName,
        });
      } catch (error) {
        if (error instanceof AvSeparateSourceMissingError) throw error;
        // 单侧失败：保留另一侧产物，由调用方 toast 说明（OSS 侧可能留下孤儿对象）。
        console.error("[avSeparate] silent side failed", error);
      }
    }

    if (plan.createAudio && audioOutput) {
      try {
        audioCreated = await runSide({
          nodeType: AV_SEPARATE_AUDIO_NODE_TYPE,
          blob: audioOutput.blob,
          mimeType: audioOutput.mimeType,
          fileExt: audioOutput.fileExt,
          fileType: "audio",
          position: positions.audio,
          name: names.audioName,
        });
      } catch (error) {
        if (error instanceof AvSeparateSourceMissingError) throw error;
        console.error("[avSeparate] audio side failed", error);
      }
    }

    return { silentCreated, audioCreated };
  } catch (error) {
    // 仅源节点删除等取消场景回滚；不 persist 整图（对齐剪辑/截帧）。
    if (
      error instanceof AvSeparateSourceMissingError &&
      createdIds.length > 0
    ) {
      await rollbackFlushedToolNodes({
        submitOperation,
        projectId,
        nodeIds: createdIds,
        getNodes,
        getEdges,
      });
    }
    throw error;
  }
}

export type AvSeparateToolsParams = {
  nodeId: string;
  result: string | undefined;
  displayName: string;
  projectId?: string;
  isReadOnly?: boolean;
  selectedSingle: boolean;
  addNodeWithEdge: (
    existingNodeId: string,
    newNodeType: AvSeparateResultNodeType,
    position: { x: number; y: number },
    handleType: "source",
    overrides: {
      data: Record<string, unknown>;
      width?: number;
      height?: number;
      parentId?: string;
      extent?: "parent" | CoordinateExtent;
    },
  ) => AddNodeAdjacentResult | undefined;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
};

export function useAvSeparateTools(params: AvSeparateToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const { flushCommands, dropPendingForCreatedNodes, submitOperation } = useFlowContext();
  const [localSeparating, setLocalSeparating] = useState(false);
  const [audioProbe, setAudioProbe] = useState<{ url: string; value: boolean | null } | null>(null);
  const globalSeparating = useAvSeparateLockStore((s) =>
    Boolean(s.separatingByNodeId[params.nodeId]),
  );
  const beginLock = useAvSeparateLockStore((s) => s.begin);
  const endLock = useAvSeparateLockStore((s) => s.end);
  const isSeparating = localSeparating || globalSeparating;
  const primary = parseMediaObjects(params.result)[0];
  const trackUrl = params.selectedSingle ? primary?.url : undefined;
  const hasAudioTrack = trackUrl ? (audioProbe?.url === trackUrl ? audioProbe.value : peekVideoHasAudioTrackCache(trackUrl)) : null;
  const canSeparate = resolveCanAvSeparate({
    isReadOnly: params.isReadOnly,
    selectedSingle: params.selectedSingle,
    hasPrimaryVideoUrl: Boolean(primary?.url),
    isSeparating,
  });
  const isDisabled = resolveAvSeparateDisabled({
    isSeparating,
    hasAudioTrack,
  });
  const disableHint = resolveAvSeparateDisableHint(hasAudioTrack, tTools);

  useEffect(() => {
    const url = primary?.url;
    if (!params.selectedSingle || !url || peekVideoHasAudioTrackCache(url) !== null) return;
    let cancelled = false;
    void (async () => {
      try {
        let accessibleUrl = url;
        try {
          accessibleUrl = (await getOssAccessibleUrl(url)) || url;
        } catch {
          accessibleUrl = url;
        }
        const hasAudio = await probeVideoUrlHasAudioTrack(accessibleUrl);
        rememberVideoHasAudioTrack(url, hasAudio);
        if (!cancelled) setAudioProbe({ url, value: hasAudio });
      } catch (error) {
        console.error("[avSeparate] probe displayed video audio track failed", error);
        if (!cancelled) setAudioProbe({ url, value: null });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [params.selectedSingle, primary?.url]);

  const separate = useCallback(async () => {
    if (!canSeparate || !primary?.url) return;
    if (hasAudioTrack === false) {
      toast.error(tTools("av.noAudio"));
      return;
    }
    if (!beginLock(params.nodeId)) return;

    setLocalSeparating(true);

    try {
      toast.info(tTools("toast.avDownloading"));
      let inputBlob: Blob;
      try {
        inputBlob = await downloadAvSeparateSourceBlob(primary.url);
      } catch {
        toast.error(AV_SEPARATE_DOWNLOAD_FAILED_MESSAGE);
        return;
      }

      let hadAudioTrack = false;
      try {
        hadAudioTrack = await probeVideoHasAudioTrack(inputBlob);
        rememberVideoHasAudioTrack(primary.url, hadAudioTrack);
        setAudioProbe({ url: primary.url, value: hadAudioTrack });
      } catch (error) {
        console.error("[avSeparate] probe audio track failed", error);
        // 探测失败时仍尝试双侧导出；若导出侧报无音轨再纠正文案。
        hadAudioTrack = true;
      }
      if (!hadAudioTrack) {
        toast.error(tTools("av.noAudio"));
        return;
      }
      toast.info(tTools("toast.avSeparating"));

      const [silentSettled, audioSettled] = await Promise.allSettled([
        exportSilentVideoBlob(inputBlob),
        exportAudioTrackBlob(inputBlob),
      ]);
      const audioRejectedNoTrack =
        audioSettled.status === "rejected" &&
        audioSettled.reason instanceof Error &&
        /NO_AUDIO_TRACK/.test(audioSettled.reason.message);
      if (audioRejectedNoTrack) {
        rememberVideoHasAudioTrack(primary.url, false);
        setAudioProbe({ url: primary.url, value: false });
        toast.error(tTools("av.noAudio"));
        return;
      }
      const plan = planAvSeparateSettledResults({
        silentOk: silentSettled.status === "fulfilled",
        audioOk: audioSettled.status === "fulfilled",
        hadAudioTrack,
        t: tTools,
      });
      if (!plan.createSilent && !plan.createAudio) {
        toast.error(plan.toastMessage);
        return;
      }

      toast.info(tTools("toast.avUploading"));
      const timestamp = Date.now();
      const outcome = await orchestrateAvSeparateResults({
        nodeId: params.nodeId,
        displayName: params.displayName,
        plan,
        silentBlob:
          silentSettled.status === "fulfilled"
            ? silentSettled.value
            : undefined,
        audioOutput:
          audioSettled.status === "fulfilled" ? audioSettled.value : undefined,
        addNodeWithEdge: params.addNodeWithEdge,
        getNodes: params.getNodes,
        getEdges: params.getEdges,
        setNodes: params.setNodes,
        setEdges: params.setEdges,
        flushCommands,
        dropPendingForCreatedNodes,
        submitOperation,
        projectId: params.projectId,
        uploadOutput: async ({
          nodeType,
          blob,
          mimeType,
          fileExt,
          fileType,
        }) => {
          const prefix =
            nodeType === AV_SEPARATE_SILENT_VIDEO_NODE_TYPE
              ? "av_silent"
              : "av_audio";
          const fileName = `${prefix}_${timestamp}.${fileExt}`;
          const { url, headers, publicUrl } = await getOssUploadUrl(
            fileName,
            mimeType,
          );
          await uploadToOss(
            new File([blob], fileName, { type: mimeType }),
            url,
            headers,
          );
          const asset = await createAsset(
            buildAvSeparateAssetPayload({
              fileName,
              publicUrl,
              fileSize: blob.size,
              fileType,
              projectId: params.projectId,
              sourceNodeType: nodeType,
              inputAssetId: primary.assetId,
            }),
          );
          return { publicUrl, assetId: asset.id };
        },
        t: tTools,
      });

      const outcomeToast = resolveAvSeparateOutcomeToast({
        plan,
        silentCreated: outcome.silentCreated,
        audioCreated: outcome.audioCreated,
        t: tTools,
      });
      if (outcomeToast.level === "success") {
        toast.success(outcomeToast.message);
      } else if (outcomeToast.level === "warning") {
        toast.warning(outcomeToast.message);
      } else {
        toast.error(outcomeToast.message);
      }
    } catch (error) {
      console.error("[avSeparate] separate failed", error);
      const message = canvasKnown(
        tTools,
        error instanceof Error ? error.message : "分离音视频失败",
        [
          ["分离音视频失败", "toast.avFailed"],
          [AV_SEPARATE_DOWNLOAD_FAILED_MESSAGE, "toast.avDownloadFailed"],
          ["视频节点已删除，已取消", "toast.avNodeDeleted"],
        ],
      );
      toast.error(message);
    } finally {
      endLock(params.nodeId);
      setLocalSeparating(false);
    }
  }, [
    beginLock,
    canSeparate,
    endLock,
    hasAudioTrack,
    params.addNodeWithEdge,
    params.displayName,
    params.getEdges,
    params.getNodes,
    params.nodeId,
    params.projectId,
    params.setEdges,
    params.setNodes,
    primary?.assetId,
    primary?.url,
    flushCommands,
    dropPendingForCreatedNodes,
    submitOperation,
  tTools]);

  return { canSeparate, isSeparating, isDisabled, disableHint, separate };
}
