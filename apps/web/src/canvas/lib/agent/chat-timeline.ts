import type { AgentArtifact } from "@canvas/lib/api/agent";
import type { ChatUiMessage } from "@canvas/lib/agent/run-stream-state";
import { persistedMessageIso } from "@canvas/lib/agent/message-time";

export type AgentChatTimelineItem =
  | { kind: "message"; message: ChatUiMessage }
  | { kind: "artifact"; artifact: AgentArtifact };

const ARTIFACT_READY_STUBS = new Set(["视频已生成", "图片已生成"]);
const ARTIFACT_FAILED_STUBS = new Set(["视频生成失败", "图片生成失败"]);

function artifactId(art: AgentArtifact): string {
  return String(art.artifactId ?? art.id ?? "");
}

function artifactRunId(art: AgentArtifact): string | null {
  const raw = art.runId;
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function artifactCreatedAtMs(art: AgentArtifact): number {
  const raw = art.createdAt ?? art.sourceUpdatedAt;
  if (typeof raw !== "string") return 0;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : 0;
}

function sortArtifactsChronological(arts: AgentArtifact[]): AgentArtifact[] {
  return [...arts].sort((a, b) => {
    const dt = artifactCreatedAtMs(a) - artifactCreatedAtMs(b);
    if (dt !== 0) return dt;
    return artifactId(a).localeCompare(artifactId(b));
  });
}

function artifactMediaKind(art: AgentArtifact): string {
  const direct = String(art.artifactType ?? art.type ?? "").toLowerCase();
  if (direct) return direct;
  const meta = art.displayMetadata;
  if (meta && typeof meta === "object" && !Array.isArray(meta) && meta.mediaType != null) {
    return String(meta.mediaType).toLowerCase();
  }
  return "";
}

function stubMediaKind(content: string): "video" | "image" | null {
  const text = content.trim();
  if (text.startsWith("视频")) return "video";
  if (text.startsWith("图片")) return "image";
  return null;
}

/** Status line for a generated image or video. There is no copyable media text. */
export function isGenerationResultStatus(content: string): boolean {
  const text = content.trim();
  return ARTIFACT_READY_STUBS.has(text) || ARTIFACT_FAILED_STUBS.has(text);
}

function isArtifactStatusStub(content: string): boolean {
  return isGenerationResultStatus(content);
}

/**
 * A status line immediately followed by its media card should not draw the clock.
 * The clock belongs under the image or video.
 */
export function deferGenerationResultClock(
  items: AgentChatTimelineItem[],
  index: number,
): boolean {
  const item = items[index];
  const next = items[index + 1];
  return (
    item?.kind === "message" &&
    isGenerationResultStatus(item.message.content) &&
    next?.kind === "artifact"
  );
}

function generationStatusOpeningArtifactGroup(
  items: AgentChatTimelineItem[],
  index: number,
): ChatUiMessage | null {
  if (items[index]?.kind !== "artifact") return null;
  let cursor = index - 1;
  while (items[cursor]?.kind === "artifact") cursor -= 1;
  const head = items[cursor];
  if (head?.kind !== "message" || !isGenerationResultStatus(head.message.content)) return null;
  if (items[cursor + 1]?.kind !== "artifact") return null;
  return head.message;
}

/** Clock ISO for each media card opened by a generation-result status line. */
export function generationResultClockIso(
  items: AgentChatTimelineItem[],
  index: number,
): string | null {
  const status = generationStatusOpeningArtifactGroup(items, index);
  if (!status) return null;
  return persistedMessageIso(status);
}

function takePairedArtifacts(
  message: ChatUiMessage,
  remaining: Map<string, AgentArtifact>,
): AgentArtifact[] {
  const paired: AgentArtifact[] = [];
  for (const resource of message.resources ?? []) {
    const id = resource.artifactId ? String(resource.artifactId) : "";
    const art = id ? remaining.get(id) : undefined;
    if (!art) continue;
    remaining.delete(id);
    paired.push(art);
  }
  if (paired.length > 0 || !isArtifactStatusStub(message.content)) {
    return paired;
  }

  const runId = message.runId ? String(message.runId) : "";
  const wantKind = stubMediaKind(message.content);
  const next = sortArtifactsChronological([...remaining.values()]).find((art) => {
    if (runId && artifactRunId(art) !== runId) return false;
    if (!wantKind) return true;
    const kind = artifactMediaKind(art);
    return !kind || kind.includes(wantKind);
  });
  if (!next) return paired;
  remaining.delete(artifactId(next));
  paired.push(next);
  return paired;
}

function linkedArtifactIds(message: ChatUiMessage): string[] {
  return (message.resources ?? [])
    .map((resource) => (resource.artifactId ? String(resource.artifactId) : ""))
    .filter((id) => id.length > 0);
}

function artifactStubKind(art: AgentArtifact): "video" | "image" | null {
  const kind = artifactMediaKind(art);
  if (kind.includes("video")) return "video";
  if (kind.includes("image")) return "image";
  return null;
}

function presentMessage(message: ChatUiMessage, artifactIds: Set<string>): ChatUiMessage {
  const visibleResources = (message.resources ?? []).filter(
    (resource) => !resource.artifactId || !artifactIds.has(String(resource.artifactId)),
  );
  if (visibleResources.length === (message.resources ?? []).length) return message;
  return { ...message, resources: visibleResources };
}

/**
 * A status line is only a label for a card. Fold it into the card's original slot
 * when the artifact is already known, so completion order cannot move the card.
 */
function shouldFoldStatusMessage(
  message: ChatUiMessage,
  artifactIds: Set<string>,
  runsWithArtifacts: Set<string>,
): boolean {
  if (!isArtifactStatusStub(message.content)) return false;
  const ids = linkedArtifactIds(message);
  if (ids.some((id) => artifactIds.has(id))) return true;
  if (ids.length > 0) return false;
  const runId = message.runId ? String(message.runId) : "";
  return runsWithArtifacts.has(runId);
}

function takeStatusMessage(queue: ChatUiMessage[], art: AgentArtifact): ChatUiMessage | null {
  const id = artifactId(art);
  const linkedIdx = queue.findIndex((message) => linkedArtifactIds(message).includes(id));
  if (linkedIdx >= 0) return queue.splice(linkedIdx, 1)[0] ?? null;

  const want = artifactStubKind(art);
  const idx = queue.findIndex((message) => {
    if (linkedArtifactIds(message).length > 0) return false;
    const kind = stubMediaKind(message.content);
    if (!want || !kind) return true;
    return kind === want;
  });
  if (idx < 0) return null;
  return queue.splice(idx, 1)[0] ?? null;
}

function stubCopyForArtifact(art: AgentArtifact): string | null {
  const status = String(art.status ?? "").toLowerCase();
  if (status !== "ready" && status !== "failed") return null;
  const kind = artifactMediaKind(art);
  const isVideo = kind.includes("video");
  const isImage = kind.includes("image");
  if (!isVideo && !isImage) return null;
  if (status === "failed") return isVideo ? "视频生成失败" : "图片生成失败";
  return isVideo ? "视频已生成" : "图片已生成";
}

function stubMessageForArtifact(art: AgentArtifact): ChatUiMessage | null {
  const content = stubCopyForArtifact(art);
  const id = artifactId(art);
  if (!content || !id) return null;
  return {
    id: `stub:${id}`,
    role: "assistant",
    content,
    runId: artifactRunId(art) ?? undefined,
    ...(typeof art.createdAt === "string" && art.createdAt.trim()
      ? { createdAt: art.createdAt }
      : {}),
  };
}

function pushArtifactWithStatusStub(
  items: AgentChatTimelineItem[],
  art: AgentArtifact,
): void {
  const stub = stubMessageForArtifact(art);
  if (stub) items.push({ kind: "message", message: stub });
  items.push({ kind: "artifact", artifact: art });
}

/**
 * Pair each ready/failed stub ("视频已生成") with its artifact card.
 * Cards of one run stay in the order their waiting slots were created.
 * A later "已生成" message updates that slot; it does not move the card.
 */
export function buildAgentChatTimeline(
  messages: ChatUiMessage[],
  artifacts: AgentArtifact[],
): AgentChatTimelineItem[] {
  const artifactIds = new Set(artifacts.map(artifactId).filter(Boolean));

  const remaining = new Map<string, AgentArtifact>();
  for (const art of artifacts) {
    const id = artifactId(art);
    if (id) remaining.set(id, art);
  }

  const runsWithArtifacts = new Set(
    [...remaining.values()].map((art) => artifactRunId(art) ?? ""),
  );
  const foldedStatusByRun = new Map<string, ChatUiMessage[]>();
  const firstFoldedStatusIndex = new Map<string, number>();
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (!shouldFoldStatusMessage(message, artifactIds, runsWithArtifacts)) continue;
    const runId = message.runId ? String(message.runId) : "";
    if (!firstFoldedStatusIndex.has(runId)) firstFoldedStatusIndex.set(runId, i);
    const queue = foldedStatusByRun.get(runId) ?? [];
    queue.push(message);
    foldedStatusByRun.set(runId, queue);
  }
  const foldedMessageIds = new Set(
    [...foldedStatusByRun.values()].flatMap((queue) => queue.map((message) => message.id)),
  );
  const emittedRuns = new Set<string>();

  const items: AgentChatTimelineItem[] = [];

  const emitRunArtifacts = (runId: string) => {
    if (emittedRuns.has(runId)) return;
    emittedRuns.add(runId);
    const queue = [...(foldedStatusByRun.get(runId) ?? [])];
    const arts = sortArtifactsChronological(
      [...remaining.values()].filter((art) => (artifactRunId(art) ?? "") === runId),
    );
    for (const art of arts) {
      const id = artifactId(art);
      if (!remaining.has(id)) continue;
      remaining.delete(id);
      const status = takeStatusMessage(queue, art) ?? stubMessageForArtifact(art);
      if (status) {
        items.push({ kind: "message", message: presentMessage(status, artifactIds) });
      }
      items.push({ kind: "artifact", artifact: art });
    }
    for (const message of queue) {
      items.push({ kind: "message", message: presentMessage(message, artifactIds) });
    }
  };

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    const runId = message.runId ? String(message.runId) : "";

    if (firstFoldedStatusIndex.get(runId) === i) {
      emitRunArtifacts(runId);
    }
    if (foldedMessageIds.has(message.id)) continue;

    items.push({ kind: "message", message: presentMessage(message, artifactIds) });

    if (isArtifactStatusStub(message.content)) continue;

    for (const art of takePairedArtifacts(message, remaining)) {
      items.push({ kind: "artifact", artifact: art });
    }

    if (!runId || emittedRuns.has(runId) || firstFoldedStatusIndex.has(runId)) continue;

    const isLastOfRun = !messages
      .slice(i + 1)
      .some((m) => m.runId && String(m.runId) === runId);
    if (!isLastOfRun) continue;

    emitRunArtifacts(runId);
  }

  for (const art of sortArtifactsChronological([...remaining.values()])) {
    remaining.delete(artifactId(art));
    pushArtifactWithStatusStub(items, art);
  }

  return items;
}
