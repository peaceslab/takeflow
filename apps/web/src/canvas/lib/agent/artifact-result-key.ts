/**
 * Stable Artifact Result idempotency key.
 * Must NOT include sourceUpdatedAt — poll timestamps must not mint new keys.
 */
export function buildArtifactResultIdempotencyKey(input: {
  artifactId: string;
  generationTaskId: string;
  status: "ready" | "failed" | "removed";
  assetId?: string | null;
}): string {
  const artifactId = input.artifactId.trim();
  const generationTaskId = input.generationTaskId.trim();
  const assetPart =
    input.status === "ready" && input.assetId?.trim()
      ? input.assetId.trim()
      : "none";
  return `artifact-result:${artifactId}:${generationTaskId}:${input.status}:${assetPart}`;
}

/** In-flight / queue coordination key (one Result stream per task). */
export function buildArtifactResultFlightKey(input: {
  userId: string;
  conversationId: string;
  artifactId: string;
  generationTaskId: string;
}): string {
  return `${input.userId}:${input.conversationId}:${input.artifactId}:${input.generationTaskId}`;
}

export function isSameTerminalArtifactFacts(
  artifact: {
    status?: string | null;
    generationTaskId?: string | null;
    assetId?: string | null;
  },
  body: {
    status: string;
    generationTaskId: string;
    assetId?: string | null;
  },
): boolean {
  if (!["ready", "failed", "removed"].includes(String(artifact.status ?? ""))) {
    return false;
  }
  if (String(artifact.status) !== body.status) return false;
  if (String(artifact.generationTaskId ?? "") !== body.generationTaskId) return false;
  if (body.status === "ready") {
    if (!body.assetId || !artifact.assetId) return false;
    return String(artifact.assetId) === String(body.assetId);
  }
  return true;
}
