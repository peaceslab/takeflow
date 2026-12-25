/**
 * Pure placement gate — call before createFlowNode / setNodes / placement API.
 */
import type { AgentArtifact } from "@canvas/lib/api/agent";

export type ArtifactPlacementGate =
  | { ok: true }
  | { ok: false; reason: "wrong_bound_canvas" | "wrong_placed_canvas" | "not_ready" | "missing_media" };

export function resolveArtifactBoundCanvasId(artifact: AgentArtifact): string | null {
  const raw = artifact.canvasId ?? artifact.boundCanvasId;
  return typeof raw === "string" && raw ? raw : null;
}

export function evaluateArtifactPlacementGate(input: {
  artifact: AgentArtifact;
  currentCanvasId: string;
  hasMediaResult: boolean;
}): ArtifactPlacementGate {
  const { artifact, currentCanvasId, hasMediaResult } = input;
  const status = String(artifact.status);
  if (status !== "ready" || !artifact.assetId) {
    return { ok: false, reason: "not_ready" };
  }
  if (!hasMediaResult) {
    return { ok: false, reason: "missing_media" };
  }

  // Already placed elsewhere — show real placement state, do not create nodes on wrong canvas.
  if (artifact.addedToNodeId) {
    if (
      artifact.addedToCanvasId &&
      String(artifact.addedToCanvasId) !== currentCanvasId
    ) {
      return { ok: false, reason: "wrong_placed_canvas" };
    }
    return { ok: false, reason: "not_ready" };
  }

  const bound = resolveArtifactBoundCanvasId(artifact);
  if (bound && bound !== currentCanvasId) {
    return { ok: false, reason: "wrong_bound_canvas" };
  }

  return { ok: true };
}
