/** Types aligned with china-digital-agent camelCase API responses. */

export type ExecutionMode = "auto" | "manual";

export interface AgentUserSettings {
  defaultExecutionMode: ExecutionMode;
  browserNotificationsEnabled: boolean;
  notificationSoundEnabled: boolean;
}

export type AgentUserSettingsPatch = Partial<AgentUserSettings>;

export type GenerationParameterFormId =
  | "image_generation_parameters"
  | "video_generation_parameters";

export type GenerationParameterMediaType = "image" | "video";

export type GenerationParameterValueSource =
  | "user_explicit"
  | "conversation_preference"
  | "unselected";

export type GenerationParameterDefinition = {
  key: string;
  label: string;
  valueType: "enum" | "number" | "boolean";
  required: boolean;
  allowedValues?: Array<{
    value: string | number;
    label: string;
  }>;
  rememberPolicy: "conversation_model" | "request_only" | "never_store";
};

export type GenerationPreference = {
  conversationId: string;
  mediaType: "image";
  modelId: string;
  capabilityVersion: string;
  parameters: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
};

export type PutGenerationPreferenceBody = {
  capabilityVersion: string;
  parameters: Record<string, string | number | boolean>;
};

export type GenerationParameterActionSummary = {
  actionType: "generate_image" | "generate_video";
  promptPreview: string;
};

export type GenerationParameterActionConfirmation = {
  mode: "auto" | "manual";
  summaries: GenerationParameterActionSummary[];
};

export type GenerationMediaMode =
  | "text-to-image"
  | "image-to-image"
  | "text-to-video"
  | "image-to-video"
  | "multi-image-reference"
  | "video-to-video"
  | "video-edit"
  | "video-extend";

export type GenerationMediaRole =
  | "reference_image"
  | "first_frame"
  | "last_frame"
  | "reference_video"
  | "input_video"
  | "reference_audio";

export type GenerationParameterAttachmentView = {
  attachmentId: string;
  mediaType: "image" | "video" | "audio";
  order: number;
  displayName?: string;
  role?: GenerationMediaRole;
};

export type GenerationModeOption = {
  mode: GenerationMediaMode;
  label: string;
};

export type GenerationParameterAssetRoleAssignment = {
  attachmentId: string;
  role: GenerationMediaRole;
};

export type CapabilityParameterFormView = {
  kind: "multi_field";
  interruptKind: "capability_parameters";
  contractVersion: "1.1";
  title?: string | null;
  allowSkipOptional: boolean;
  fields: Array<{
    fieldKey: string;
    category: "brief" | "provider";
    label: string;
    question: string;
    required: boolean;
    inputKind?: "choice" | "text" | "image_upload";
    placeholder?: string;
    expandText?: string;
    options: Array<{
      optionId: string;
      label: string;
      kind: "preset" | "custom_input";
      value?: string | number | boolean;
    }>;
  }>;
  frozen: {
    planStepId: string;
    mediaType?: "image" | "video" | null;
  };
};

export type GenerationParameterInterruptFormView = {
  kind: "form";
  formId: GenerationParameterFormId;
  mediaType: GenerationParameterMediaType;
  modelId: string;
  capabilityVersion: string;
  fields: GenerationParameterDefinition[];
  values: Record<string, string | number | boolean>;
  valueSources: Record<string, GenerationParameterValueSource>;
  allowRemember: boolean;
  remember: boolean;
  actionConfirmation?: GenerationParameterActionConfirmation;
  selectedMode?: GenerationMediaMode;
  compatibleModes?: GenerationModeOption[];
  modeSelectionRequired?: boolean;
  attachments?: GenerationParameterAttachmentView[];
  /** @deprecated Use selectedMode */
  generationMode?: GenerationMediaMode;
  /** @deprecated Use attachments */
  referenceImageCount?: number;
};

export interface AgentBootstrapModel {
  modelId: string;
  displayName: string;
  mediaType: string;
  capabilityVersion: string;
  aliases: string[];
  supportedTypes?: string[];
  capabilities?: Record<string, unknown>;
}

export interface AgentBootstrapResponse {
  models: AgentBootstrapModel[];
  featureFlags: {
    eligible: boolean;
    acceptNewRuns: boolean;
    canCreateRun: boolean;
    configVersion: string;
    searchEnabled?: boolean;
  };
  schemaVersions: {
    context: string[];
    action: string[];
  };
  llmAdapter?: {
    kind: string;
    provider: string;
  };
}

export interface AgentConversation {
  id: string;
  title: string;
  agentModelId: string;
  imageModelId: string;
  videoModelId: string;
  executionMode: ExecutionMode;
  modelLockedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** 最近一条消息时间；空会话尚未发消息时为空。 */
  lastMessageAt?: string | null;
  [key: string]: unknown;
}

export interface AgentConversationListResponse {
  data: AgentConversation[];
  nextCursor: string | null;
}

export interface CreateConversationInput {
  title?: string;
  agentModelId: string;
  imageModelId: string;
  videoModelId: string;
  executionMode?: ExecutionMode;
}

export type UpdateConversationInput = Partial<CreateConversationInput>;

export interface AgentMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system" | string;
  content: string;
  sequence?: number;
  runId?: string | null;
  clientMessageId?: string | null;
  createdAt?: string;
  [key: string]: unknown;
}

export interface AgentMessageListResponse {
  data: AgentMessage[];
  nextCursor?: string | null;
  [key: string]: unknown;
}

export interface AgentSkillManifestItem {
  relativePath: string;
  mediaType: "text/markdown" | "text/plain" | string;
  byteSize: number;
  contentHash: string;
  scanStatus: "pending" | "passed" | "rejected" | string;
}

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  instructions?: string;
  sourceType?: "official" | "user" | string;
  status?: string;
  schemaVersion?: string;
  createdAt?: string;
  updatedAt?: string;
  manifestSummary?: AgentSkillManifestItem[];
}

export interface AgentSkillImport {
  id: string;
  clientRequestId: string;
  sourceKind: "single_file" | "folder";
  rootName: string;
  fileCount: number;
  totalBytes: number;
  status: "receiving" | "processing" | "cleaning" | "completed" | "failed" | string;
  skillId: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentSkillListResponse {
  data: AgentSkill[];
  nextCursor: string | null;
}

export interface AgentSkillWriteInput {
  name: string;
  description: string;
  instructions: string;
}

export interface AgentSkillFieldError {
  field?: string;
  message: string;
  code?: string;
}

export interface CanvasAssetRef {
  assetId: string;
}

export interface CanvasSelectedNode {
  nodeId: string;
  nodeType: "text" | "image" | "video" | "audio" | "unknown";
  name: string;
  contentSummary: string;
  assetRefs: CanvasAssetRef[];
}

export interface CanvasContextV1 {
  schemaVersion: "1.0";
  canvasId: string;
  canvasName: string;
  capturedAt: string;
  selectedNodes: CanvasSelectedNode[];
}

/** Create Run V2 / Composer batch canvas context (docs/25 §5.1). */
export interface CanvasContextV2 {
  schemaVersion: "2.0";
  canvasId: string;
  canvasName: string;
  capturedAt: string;
  selectedNodes: CanvasSelectedNode[];
}

/** Per-run Skill pick — Create Run V2 only (`{ skillId }`, no versionId / body). */
export type CreateRunSkillSelection = {
  skillId: string;
};

/** Browser-submitted clock context for relative-time grounding (create Run only). */
export interface AgentClientContext {
  timezone: string;
  locale?: string;
}

/** Client-submitted message attachment (no URL / media metadata authority). */
export type SubmittedMessageAttachment = {
  attachmentId: string;
  assetId: string;
  source: "local_upload" | "asset_library" | "canvas";
  requestedRole?:
    | "reference_image"
    | "first_frame"
    | "last_frame"
    | "reference_video"
    | "input_video"
    | "reference_audio";
  order: number;
  sourceCanvasId?: string;
  sourceNodeId?: string;
};

/** Create Run V2 stream body (docs/25 §5.1). */
export interface CreateRunStreamBody {
  schemaVersion: "2.0";
  clientRequestId: string;
  conversationId: string;
  message: {
    clientMessageId: string;
    content: string;
    attachments?: SubmittedMessageAttachment[];
  };
  /** Required canvas identity — independent of selectedNodes / canvasContext. */
  canvasId: string;
  canvasContext?: CanvasContextV2 | null;
  /** Frozen batch skill; null/omit = no skill for this run. */
  skillSelection?: CreateRunSkillSelection | null;
  /** Optional; omitted when timezone resolution fails. Not resent on resume/SSE reconnect. */
  clientContext?: AgentClientContext;
  clientCapabilities?: {
    actionSchemaVersions: string[];
    contextSchemaVersions: string[];
  };
  teamId?: string;
}

export type AgentRunStatus =
  | "pending"
  | "running"
  | "awaiting_input"
  | "awaiting_action_result"
  | "completed"
  | "partially_completed"
  | "failed"
  | "cancelled"
  | string;

/** User-safe plan progress — never includes bindings / capability IDs / prompts. */
export type AgentPlanStepDisplayKind =
  | "thinking"
  | "searching"
  | "generating_image"
  | "generating_video"
  | "updating_canvas"
  | "querying"
  | "analyzing_media";

export type AgentPlanStepSummary = {
  key: string;
  status: string;
  displayKind: AgentPlanStepDisplayKind;
  sequence: number;
};

export type AgentPlanSummary = {
  status: string;
  currentStepKey: string | null;
  totalSteps: number;
  steps: AgentPlanStepSummary[];
};

export interface AgentRun {
  id: string;
  conversationId: string;
  status: AgentRunStatus;
  canvasId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  /** Desensitized plan progress from GET Run (reconnect restore). */
  plan?: AgentPlanSummary | null;
  pendingInterrupt?: {
    interruptId: string;
    interruptType: string;
    question: string;
    options?: unknown;
    /** Present only when pending interrupt is generation_parameters. */
    form?: GenerationParameterInterruptFormView | null;
    /** Present when pending interrupt is capability_parameters (multi_field). */
    capabilityParameterForm?: CapabilityParameterFormView | null;
    expiresAt?: string;
    expired?: boolean;
  } | null;
  pendingActions?: ConfirmationActionSummary[];
  actions?: Array<{
    actionId: string;
    type: string;
    status: string;
    requiresConfirmation?: boolean;
    payloadSummary?: Record<string, unknown>;
    canvasId?: string | null;
    idempotencyKey?: string | null;
    expiresAt?: string | null;
    retryAvailable?: boolean;
    latestExecutionStatus?: string | null;
    latestExecutionId?: string | null;
    latestAttemptNo?: number | null;
    errorCode?: string | null;
    errorMessage?: string | null;
  }>;
  [key: string]: unknown;
}

export interface ResumeInterruptBody {
  resumeIdempotencyKey: string;
  response:
    | {
        kind: "option";
        optionId: string;
        edits?: Array<{
          variantIndex: number;
          prompt: string;
          durationSeconds?: number;
        }>;
      }
    | { kind: "free_text"; text: string }
    | {
        kind: "form";
        formId: GenerationParameterFormId;
        intent: "confirm" | "cancel";
        values: Record<string, string | number | boolean>;
        remember: boolean;
        selectedMode?: GenerationMediaMode;
        assetRoles?: GenerationParameterAssetRoleAssignment[];
      }
    | {
        kind: "capability_parameters";
        intent: "confirm" | "cancel";
        answers: Array<{
          fieldKey: string;
          optionId?: string;
          customText?: string;
        }>;
        skippedFieldKeys?: string[];
        rememberProviderDefaults?: boolean;
      };
}

export interface ActionResultBody {
  schemaVersion: "1.0";
  clientExecutionId: string;
  executionIdempotencyKey: string;
  status: "succeeded" | "failed" | "cancelled" | "unknown";
  result?: {
    externalTaskId?: string | null;
    externalAssetIds?: string[];
    externalObjectRefs?: unknown[];
    nodeId?: string;
    summary?: Record<string, unknown>;
    generationSnapshot?: Record<string, unknown>;
  } | null;
  error?: { code?: string; message?: string; retryable?: boolean } | null;
  completedAt?: string;
}

export interface ActionResultResponse {
  execution?: Record<string, unknown>;
  action?: Record<string, unknown> | null;
  idempotent?: boolean;
  responseStatus?: string;
  retryAvailable?: boolean;
  actionStatus?: string | null;
  runStatus?: string | null;
  artifact?: unknown;
  /** Settlement assistant bubbles when SSE was already closed. */
  messages?: Array<{
    messageId?: unknown;
    content?: unknown;
    structuredContent?: unknown;
  }>;
  [key: string]: unknown;
}

export type AgentSseEventType =
  | "run.created"
  | "run.status_changed"
  | "run.progress"
  | "plan.created"
  | "plan.step.updated"
  | "message.delta"
  | "message.snapshot"
  | "message.completed"
  | "confirmation.required"
  | "action.proposed"
  | "action.updated"
  | "run.completed"
  | "run.failed"
  | "run.cancelled"
  | string;

export interface AgentSseEvent {
  sequence: number;
  type: AgentSseEventType;
  payload: Record<string, unknown>;
  runId?: string;
  [key: string]: unknown;
}

export interface ConfirmationActionSummary {
  actionId: string;
  type: string;
  requiresConfirmation: boolean;
  payloadSummary: Record<string, unknown>;
}

export interface ConfirmationOption {
  optionId?: string;
  id?: string;
  label: string;
  [key: string]: unknown;
}

export interface ConfirmationRequiredPayload {
  interruptId: string;
  question: string;
  options?: ConfirmationOption[] | null;
  expiresAt?: string;
  actions?: ConfirmationActionSummary[];
  interruptType?: string;
  form?: GenerationParameterInterruptFormView | null;
  capabilityParameterForm?: CapabilityParameterFormView | null;
  [key: string]: unknown;
}
