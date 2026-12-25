"use client";

import { useTranslations } from "next-intl";

import { useEffect, useState } from "react";
import type { Node } from "@xyflow/react";
import { Button } from "@canvas/components/ui/button";
import { v4 as uuidv4 } from "uuid";
import {
  submitArtifactCanvasPlacement,
  type AgentArtifact,
} from "@canvas/lib/api/agent";
import { createFlowNode } from "@canvas/lib/flow/nodeFactory";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { toCreateNodeCommand } from "@canvas/lib/flow/toCanvasCommands";
import type { AgentNodePlacement } from "@canvas/hooks/agent/useAgentNodePlacement";
import {
  buildAgentMediaNodeResultAsync,
  resolveArtifactAccessibleUrl,
  resolveArtifactDurationSeconds,
  resolveArtifactMediaType,
  resolveArtifactPosterUrl,
  resolveArtifactPreviewUrl,
} from "@canvas/lib/agent/artifact-media";
import {
  buildCanvasNodeDataFromGenerationSnapshot,
  parseArtifactGenerationSnapshot,
} from "@canvas/lib/agent/generation-snapshot";
import { evaluateArtifactPlacementGate } from "@canvas/lib/agent/artifact-placement-gate";
import {
  canLocateGenerationNode,
  resolveArtifactCardFailureCopy,
  shouldOfferManualCanvasPlacement,
} from "@canvas/lib/agent/artifact-task-error";
import { resolveAgentClientUserId } from "@canvas/lib/agent/action-executor";
import { formatMessageAbsolute, formatMessageClock } from "@canvas/lib/agent/message-time";
import { cn } from "@canvas/lib/utils";

const PLACEMENT_KEY = "takeflow:agent-artifact-placement:v1";

function placementStorageKey(userId: string, artifactId: string) {
  return `${userId}:${artifactId}`;
}

function loadPlacement(
  userId: string,
  artifactId: string,
): { requestId: string; nodeId: string } | null {
  try {
    const all = JSON.parse(localStorage.getItem(PLACEMENT_KEY) ?? "{}") as Record<
      string,
      { requestId: string; nodeId: string }
    >;
    return all[placementStorageKey(userId, artifactId)] ?? null;
  } catch {
    return null;
  }
}

function savePlacement(
  userId: string,
  artifactId: string,
  requestId: string,
  nodeId: string,
) {
  try {
    const all = JSON.parse(localStorage.getItem(PLACEMENT_KEY) ?? "{}") as Record<
      string,
      { requestId: string; nodeId: string }
    >;
    all[placementStorageKey(userId, artifactId)] = { requestId, nodeId };
    localStorage.setItem(PLACEMENT_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export function AgentArtifactCard({
  artifact,
  canvasId,
  setNodes,
  dispatchCommand,
  placement,
  onUpdated,
  syncErrorMessage,
  onRetrySync,
  createdAt,
  nodeExists = false,
  onLocate,
}: {
  artifact: AgentArtifact;
  canvasId: string;
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  dispatchCommand?: (action: CanvasAction) => void;
  placement?: AgentNodePlacement;
  onUpdated?: (a: AgentArtifact) => void;
  /** Persisted Result sync failure (survives refresh; no auto 8s loop). */
  syncErrorMessage?: string | null;
  onRetrySync?: () => void;
  /** Shown under the image or video when this card follows a generation-result status line. */
  createdAt?: string | null;
  /** Whether `artifact.generationNodeId` is currently on this canvas. */
  nodeExists?: boolean;
  onLocate?: () => void;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [livePreview, setLivePreview] = useState<{ id: string; url: string | null } | null>(null);
  const id = String(artifact.artifactId ?? artifact.id ?? "");
  const status = String(artifact.status);
  const placementMode = shouldOfferManualCanvasPlacement({
    generationNodeId: artifact.generationNodeId,
    status: artifact.status,
    addedToNodeId: artifact.addedToNodeId,
  });
  const canLocate = canLocateGenerationNode({
    generationNodeId: artifact.generationNodeId,
    artifactCanvasId: artifact.canvasId ?? artifact.boundCanvasId,
    currentCanvasId: canvasId,
    nodeExists,
  });
  const mediaType = resolveArtifactMediaType(artifact);
  const isVideo = mediaType === "video";
  const mediaLabel = isVideo ? t("tasks.video") : t("tasks.image");
  const rawFailure = resolveArtifactCardFailureCopy({
    errorMessage: artifact.errorMessage,
    isVideo,
  });
  const failureKey =
    rawFailure === "图片生成失败"
      ? "artifact.imageFailed"
      : rawFailure === "视频生成失败"
        ? "artifact.videoFailed"
        : rawFailure === "生成失败"
          ? "artifact.failed"
          : rawFailure === "生成已取消"
            ? "artifact.cancelled"
            : null;
  const failureCopy = failureKey ? tAgent(failureKey) : rawFailure;
  const metaPreviewUrl = status === "ready" ? resolveArtifactPreviewUrl(artifact) : null;
  const previewUrl = metaPreviewUrl ?? (status === "ready" && livePreview?.id === artifact.assetId ? livePreview?.url : null);
  const posterUrl = status === "ready" ? resolveArtifactPosterUrl(artifact) : null;
  const durationSeconds =
    status === "ready" ? resolveArtifactDurationSeconds(artifact) : null;
  const gate = evaluateArtifactPlacementGate({
    artifact,
    currentCanvasId: canvasId,
    hasMediaResult: Boolean(previewUrl && artifact.assetId),
  });
  const wrongBoundCanvas = gate.ok === false && gate.reason === "wrong_bound_canvas";
  const wrongPlacedCanvas = gate.ok === false && gate.reason === "wrong_placed_canvas";
  const clock = createdAt ? formatMessageClock(createdAt) : "";

  useEffect(() => {
    if (status !== "ready" || !artifact.assetId || metaPreviewUrl) {
      return;
    }
    let cancelled = false;
    void resolveArtifactAccessibleUrl(artifact).then((url) => {
      if (!cancelled) setLivePreview({ id: artifact.assetId!, url });
    });
    return () => {
      cancelled = true;
    };
  }, [status, artifact.assetId, artifact.displayMetadata, metaPreviewUrl, artifact]);

  const placeOnCanvas = async () => {
    if (artifact.generationNodeId || placementMode !== "add") return;
    const media = await buildAgentMediaNodeResultAsync(artifact);
    const check = evaluateArtifactPlacementGate({
      artifact,
      currentCanvasId: canvasId,
      hasMediaResult: Boolean(media),
    });
    if (!check.ok) {
      if (check.reason === "wrong_bound_canvas" || check.reason === "wrong_placed_canvas") {
        setError(t("artifact.wrongCanvas"));
      } else if (check.reason === "missing_media") {
        setError(t("artifact.missingUrl", { media: mediaLabel }));
      } else {
        setError(t("artifact.notReady", { media: mediaLabel }));
      }
      return;
    }
    if (!id || !media) {
      setError(t("artifact.notReady", { media: mediaLabel }));
      return;
    }

    const userId = resolveAgentClientUserId();
    if (!userId) {
      setError(t("artifact.noUser"));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const cached = loadPlacement(userId, id);
      let nodeId = cached?.nodeId;
      const placementClientRequestId = cached?.requestId ?? uuidv4();
      const nodeType = isVideo ? "videoNode" : "imageNode";

      // Node already created but placement report failed → reuse same nodeId only.
      if (!nodeId) {
        const position = placement?.nextPosition() ?? { x: 160, y: 160 };
        const generationData = buildCanvasNodeDataFromGenerationSnapshot(
          parseArtifactGenerationSnapshot(artifact),
        );
        const node = createFlowNode(nodeType, position, {
          data: {
            ...generationData,
            status: "completed",
            name: `Agent ${mediaLabel}`,
            result: media,
          },
        });
        if (dispatchCommand) {
          dispatchCommand(toCreateNodeCommand(canvasId, node, "user"));
        } else {
          setNodes((prev) => [...prev, node]);
        }
        nodeId = node.id;
        savePlacement(userId, id, placementClientRequestId, nodeId);
        placement?.revealIfOffscreen(position);
      }

      const res = await submitArtifactCanvasPlacement(id, {
        placementClientRequestId,
        canvasId,
        nodeId,
        placedAt: new Date().toISOString(),
      });
      onUpdated?.(res.artifact);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("artifact.joinFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-sm">
      {status === "pending" ? (
        <>
          <p className="font-medium">{t("artifact.generating", { media: mediaLabel })}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("artifact.waiting")}</p>
        </>
      ) : null}
      {status === "failed" ? (
        <p className="font-medium text-destructive">{failureCopy}</p>
      ) : null}
      {status !== "pending" &&
      status !== "ready" &&
      status !== "failed" ? (
        <p className="font-medium">{status}</p>
      ) : null}
      {syncErrorMessage ? (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-destructive">
            {t("artifact.syncFailed")}
          </p>
          {onRetrySync ? (
            <Button size="sm" variant="outline" onClick={() => onRetrySync()}>
              {t("artifact.retrySync")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {wrongBoundCanvas ? (
        <p className="mt-1 text-xs text-amber-600">
          {t("artifact.boundOther", { media: mediaLabel })}
        </p>
      ) : null}
      {wrongPlacedCanvas ? (
        <p className="mt-1 text-xs text-amber-600">
          {t("artifact.placedOtherHint")}
        </p>
      ) : null}
      {previewUrl ? (
        // w-fit anchors the overlay to the media box. w-auto avoids object-fit
        // resizing the box against that shrink-wrap and oscillating the scrollbar.
        <div className="relative mt-1 w-fit max-w-full">
          {isVideo ? (
            <video
              src={previewUrl}
              poster={posterUrl ?? undefined}
              controls
              className="block h-auto max-h-48 w-auto max-w-full rounded-md"
            />
          ) : (
            <img
              src={previewUrl}
              alt={t("artifact.previewAlt")}
              className="block h-auto max-h-48 w-auto max-w-full rounded-md"
            />
          )}
          {status === "ready" && artifact.assetId && placementMode === "added" ? (
            <span
              className={cn(
                "pointer-events-none absolute right-0 top-0 z-10 inline-flex h-5 items-center rounded-none rounded-bl-md rounded-tr-md px-1.5 text-[10px] leading-none shadow-sm",
                "bg-foreground text-background",
              )}
            >
              {wrongPlacedCanvas ? t("artifact.joinedOther") : t("artifact.joined")}
            </span>
          ) : null}
          {status === "ready" && artifact.assetId && placementMode === "add" ? (
            <Button
              type="button"
              size="sm"
              disabled={busy || !gate.ok}
              onClick={() => void placeOnCanvas()}
              className={cn(
                "absolute right-0 top-0 z-10 h-5 rounded-none rounded-bl-md rounded-tr-md px-1.5 text-[10px] leading-none shadow-sm",
                "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              {busy ? t("artifact.joining") : t("artifact.join")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {canLocate ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => onLocate?.()}
        >
          {t("artifact.locate")}
        </Button>
      ) : null}
      {status === "ready" && durationSeconds != null ? (
        <p className="mt-1 text-xs text-muted-foreground">{t("artifact.duration", { seconds: durationSeconds })}</p>
      ) : null}
      {clock && createdAt ? (
        <time
          dateTime={createdAt}
          title={formatMessageAbsolute(createdAt)}
          className="mt-1 block text-left text-[11px] tabular-nums text-muted-foreground"
        >
          {clock}
        </time>
      ) : null}
      {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
