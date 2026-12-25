/** Action Executor types — china-digital-ai M10 */

export const ACTION_SCHEMA_VERSION = "1.0" as const;

export type AgentActionType =
  | "create_node"
  | "update_node_content"
  | "generate_image"
  | "generate_video"
  | "add_artifact_to_canvas";

export type ActionHandlerStatus =
  | "succeeded"
  | "failed"
  | "unknown"
  | "cancelled"
  | "deferred"; // e.g. canvas mismatch / protocol reserve

export interface FormalAction {
  schemaVersion: string;
  actionId: string;
  runId: string;
  type: AgentActionType | string;
  canvasId: string | null;
  idempotencyKey: string;
  requiresConfirmation: boolean;
  executionTarget?: string;
  payload: Record<string, unknown>;
  status?: string;
  /** Frontend-only UI status after a batch attempt */
  uiStatus?: "pending" | "failed" | "paused" | "unknown" | "not_executed";
  lastError?: { code?: string; message?: string; retryable?: boolean } | null;
  /** When true, start a new execution attempt (user retry). */
  forceNewAttempt?: boolean;
  /** Per-attempt keys — set by executor before/during run. */
  clientExecutionId?: string;
  executionAttemptKey?: string;
  /** Local classification hint (not sufficient for UI retry alone). */
  retryable?: boolean;
  /** Server-confirmed: Action Result returned retryAvailable and Run still awaiting. */
  retryAvailable?: boolean;
  lastRunStatus?: string | null;
  expiresAt?: string | null;
  latestExecutionId?: string | null;
  latestAttemptNo?: number | null;
  latestExecutionStatus?: string | null;
}

export interface ActionHandlerResult {
  status: ActionHandlerStatus;
  result?: {
    externalTaskId?: string | null;
    externalAssetIds?: string[];
    externalObjectRefs?: unknown[];
    nodeId?: string;
    summary?: Record<string, unknown>;
    generationSnapshot?: Record<string, unknown>;
  } | null;
  error?: { code?: string; message?: string; retryable?: boolean } | null;
  /** When true, do not POST result yet — executor will queue or pause. */
  deferReport?: boolean;
}

export interface ActionExecutionContext {
  canvasId: string;
  conversationId: string | null;
  executionMode: "auto" | "manual";
  imageModelId: string | null;
  /** Session video model fallback when Action payload omits modelId. */
  videoModelId: string | null;
  userId: string | null;
  /** Host capabilities provided by the flow canvas shell. */
  host: ActionCanvasHost;
  /** Abort if user switched canvas / cancelled run. */
  signal?: AbortSignal;
  isRunActive: () => boolean;
  getCurrentCanvasId: () => string;
  /**
   * Models without a sound switch. Undefined means the card must supply hasSound.
   */
  resolveVideoSoundDefault?: (modelId: string) => boolean | undefined;
  /**
   * Optional Asset API override (tests). Production uses `@canvas/lib/api/assets.getAsset`.
   */
  fetchAsset?: typeof import("@canvas/lib/api/assets").getAsset;
}

export interface ActionCanvasHost {
  addTextNode: (input: {
    name: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<{ nodeId: string }>;
  updateTextNode: (input: {
    nodeId: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<{ nodeId: string }>;
  createGeneratingMediaNode: (input: {
    mediaType: "image" | "video";
    idempotencyKey: string;
    generationData: Record<string, unknown>;
    /** Storyboard title. Blank values fall back to the node type's default name. */
    shotTitle?: string;
  }) => Promise<{ ok: true; nodeId: string } | { ok: false; nodeId: string | null }>;
  bindMediaNodeTask: (input: { nodeId: string; taskId: string }) => Promise<void>;
  markMediaNodeFailed: (input: { nodeId: string; error: string }) => Promise<void>;
  generateImageOnNode: (input: {
    nodeId: string;
    modelId: string;
    prompt: string;
    mode: "text-to-image" | "image-to-image";
    sourceAssetIds: string[];
    sourceAssets: Array<{
      assetId: string;
      mediaType: "image" | "video" | "audio";
      role: string;
      order: number;
    }>;
    resolvedInputAssetIds?: string[];
    resolvedInputImages?: string[];
    options: Record<string, unknown>;
    idempotencyKey: string;
  }) => Promise<{ taskId: string }>;
  generateVideoOnNode: (input: {
    nodeId: string;
    modelId: string;
    prompt: string;
    mode:
      | "text-to-video"
      | "image-to-video"
      | "multi-image-reference"
      | "video-to-video"
      | "video-edit"
      | "video-extend";
    duration: number;
    aspectRatio: string;
    resolution: string;
    hasSound: boolean;
    inputImages?: string[];
    inputVideos?: string[];
    inputAudios?: string[];
    inputAssetIds?: string[];
    inputVideoDuration?: number;
    inputAudioDuration?: number;
    inputVideoDurations?: number[];
    inputAudioDurations?: number[];
    idempotencyKey: string;
  }) => Promise<{ taskId: string }>;
  findNode: (nodeId: string) => { id: string; type?: string } | null;
}

export interface ActionHandler {
  type: AgentActionType;
  schemaVersion: string;
  /** If true, auto mode may execute without extra confirm (still subject to requiresConfirmation). */
  allowAuto: boolean;
  execute: (
    action: FormalAction,
    ctx: ActionExecutionContext,
  ) => Promise<ActionHandlerResult>;
}

export type PendingActionBatch = {
  runId: string;
  conversationId: string;
  canvasId: string;
  actions: FormalAction[];
  createdAt: number;
};
