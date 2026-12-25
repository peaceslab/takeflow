import { getAccessToken } from "@canvas/lib/api/token";
import { refreshAccessToken } from "@canvas/lib/api/session-refresh";
import { applyClientLocaleHeader } from "@canvas/lib/i18n/client-locale";
import { getAgentApiBaseUrl } from "./base";
import { AgentApiError, parseAgentErrorBody, SSE_NO_BODY_MESSAGE } from "./errors";
import type {
  ActionResultBody,
  ActionResultResponse,
  AgentBootstrapResponse,
  AgentConversation,
  AgentConversationListResponse,
  AgentMessageListResponse,
  AgentRun,
  AgentSkill,
  AgentSkillImport,
  AgentSkillListResponse,
  AgentSkillWriteInput,
  AgentUserSettings,
  AgentUserSettingsPatch,
  CreateConversationInput,
  CreateRunStreamBody,
  GenerationPreference,
  PutGenerationPreferenceBody,
  ResumeInterruptBody,
  UpdateConversationInput,
} from "./types";

type Query = Record<string, string | number | boolean | undefined | null>;

function clientLocalePathname(): string {
  return typeof window === "undefined" ? "/zh" : window.location.pathname;
}

function buildUrl(path: string, params?: Query): string {
  const base = `${getAgentApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  if (!params) return base;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

async function agentFetch<T>(
  path: string,
  init: RequestInit & { params?: Query; skipAuth?: boolean } = {},
): Promise<T> {
  const { params, skipAuth, ...rest } = init;
  const url = buildUrl(path, params);

  const doRequest = async (token: string | null): Promise<Response> => {
    const headers = new Headers(rest.headers);
    applyClientLocaleHeader(headers, clientLocalePathname());
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (rest.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (!skipAuth && token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(url, { ...rest, headers });
  };

  let token = skipAuth ? null : getAccessToken();
  let response = await doRequest(token);

  if (response.status === 401 && !skipAuth) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      token = getAccessToken();
      response = await doRequest(token);
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!response.ok) {
    throw parseAgentErrorBody(body, response.status);
  }

  return body as T;
}

export function fetchAgentBootstrap(): Promise<AgentBootstrapResponse> {
  return agentFetch<AgentBootstrapResponse>("/bootstrap");
}

export function getAgentUserSettings(): Promise<AgentUserSettings> {
  return agentFetch<AgentUserSettings>("/user-settings");
}

export function patchAgentUserSettings(
  input: AgentUserSettingsPatch,
): Promise<AgentUserSettings> {
  return agentFetch<AgentUserSettings>("/user-settings", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function listAgentConversations(params?: {
  cursor?: string;
  limit?: number;
}): Promise<AgentConversationListResponse> {
  return agentFetch("/conversations", { params });
}

export function createAgentConversation(
  input: CreateConversationInput,
): Promise<AgentConversation> {
  return agentFetch("/conversations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getAgentConversation(conversationId: string): Promise<AgentConversation> {
  return agentFetch(`/conversations/${conversationId}`);
}

export function updateAgentConversation(
  conversationId: string,
  input: UpdateConversationInput,
): Promise<AgentConversation> {
  return agentFetch(`/conversations/${conversationId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteAgentConversation(conversationId: string): Promise<void> {
  return agentFetch(`/conversations/${conversationId}`, { method: "DELETE" });
}

export function listAgentMessages(
  conversationId: string,
  params?: { beforeSequence?: number; limit?: number },
): Promise<AgentMessageListResponse> {
  return agentFetch(`/conversations/${conversationId}/messages`, { params });
}

export function listAgentSkills(params?: {
  sourceType?: string;
  status?: string;
  cursor?: string;
  limit?: number;
}): Promise<AgentSkillListResponse> {
  return agentFetch("/skills", { params });
}

export function getAgentSkill(skillId: string): Promise<AgentSkill> {
  return agentFetch(`/skills/${skillId}`);
}

export function createAgentSkill(input: AgentSkillWriteInput): Promise<AgentSkill> {
  return agentFetch("/skills", { method: "POST", body: JSON.stringify(input) });
}

export function updateAgentSkill(
  skillId: string,
  input: Partial<AgentSkillWriteInput>,
): Promise<AgentSkill> {
  return agentFetch(`/skills/${skillId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteAgentSkill(skillId: string): Promise<void> {
  return agentFetch(`/skills/${skillId}`, { method: "DELETE" });
}

export function duplicateAgentSkill(skillId: string): Promise<AgentSkill> {
  return agentFetch(`/skills/${skillId}/duplicate`, { method: "POST", body: "{}" });
}

export async function createAgentSkillImport(params: {
  clientRequestId: string;
  sourceKind: "single_file" | "folder";
  files: Array<{ relativePath: string; file: File }>;
}): Promise<AgentSkillImport> {
  const form = new FormData();
  form.append("clientRequestId", params.clientRequestId);
  form.append("sourceKind", params.sourceKind);
  // Authoritative directory contract — do not rely on multipart filename.
  form.append(
    "relativePaths",
    JSON.stringify(params.files.map((item) => item.relativePath)),
  );
  for (const item of params.files) {
    // Filename may be basename only; path comes from relativePaths[i].
    form.append("files", item.file, item.file.name);
  }

  const base = `${getAgentApiBaseUrl()}/skills/imports`;
  const doRequest = async (token: string | null): Promise<Response> => {
    const headers = new Headers({ Accept: "application/json" });
    applyClientLocaleHeader(headers, clientLocalePathname());
    if (token) headers.set("Authorization", `Bearer ${token}`);
    // Do not set Content-Type — browser sets multipart boundary.
    return fetch(base, { method: "POST", headers, body: form });
  };

  let token = getAccessToken();
  let response = await doRequest(token);
  if (response.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      token = getAccessToken();
      response = await doRequest(token);
    }
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    throw parseAgentErrorBody(body, response.status);
  }
  return body as AgentSkillImport;
}

export function getAgentSkillImport(importId: string): Promise<AgentSkillImport> {
  return agentFetch(`/skills/imports/${importId}`);
}

export function getAgentRun(runId: string): Promise<AgentRun> {
  return agentFetch(`/runs/${runId}`);
}

/** Server accepts image and video preference scopes (assertSupportedPreferenceMediaType). */
export type GenerationPreferenceMediaType = "image" | "video";

export function getAgentGenerationPreferences(
  conversationId: string,
  params: { mediaType: GenerationPreferenceMediaType; modelId: string },
): Promise<GenerationPreference | null> {
  return agentFetch(
    `/conversations/${conversationId}/generation-preferences`,
    { params },
  );
}

export function putAgentGenerationPreferences(
  conversationId: string,
  mediaType: GenerationPreferenceMediaType,
  modelId: string,
  body: PutGenerationPreferenceBody,
): Promise<GenerationPreference> {
  return agentFetch(
    `/conversations/${conversationId}/generation-preferences/${mediaType}/${modelId}`,
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

export function deleteAgentGenerationPreferences(
  conversationId: string,
  mediaType: GenerationPreferenceMediaType,
  modelId: string,
): Promise<void> {
  return agentFetch(
    `/conversations/${conversationId}/generation-preferences/${mediaType}/${modelId}`,
    { method: "DELETE" },
  );
}

export function cancelAgentRun(
  runId: string,
  reason?: string,
): Promise<AgentRun> {
  return agentFetch(`/runs/${runId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function resumeAgentInterrupt(
  runId: string,
  interruptId: string,
  body: ResumeInterruptBody,
): Promise<unknown> {
  return agentFetch(`/runs/${runId}/interrupts/${interruptId}/resume`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function submitAgentActionResult(
  runId: string,
  actionId: string,
  body: ActionResultBody,
): Promise<ActionResultResponse> {
  return agentFetch(`/runs/${runId}/actions/${actionId}/result`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface AgentArtifact {
  id?: string;
  artifactId?: string;
  artifactType?: string;
  status: string;
  generationTaskId?: string | null;
  assetId?: string | null;
  /** Canvas bound to the Action/Run that produced this Artifact */
  canvasId?: string | null;
  boundCanvasId?: string | null;
  displayMetadata?: Record<string, unknown> | null;
  generationSnapshot?: Record<string, unknown> | null;
  addedToCanvasId?: string | null;
  addedToNodeId?: string | null;
  /** Node created for this generation. Set means the card must not offer manual placement. */
  generationNodeId?: string | null;
  /** Provider/task failure text persisted on the Artifact. */
  errorMessage?: string | null;
  [key: string]: unknown;
}

export function submitArtifactGenerationResult(
  artifactId: string,
  body: {
    schemaVersion?: string;
    resultIdempotencyKey: string;
    status: "ready" | "failed" | "removed";
    generationTaskId: string;
    assetId?: string | null;
    displayMetadata?: Record<string, unknown> | null;
    sourceUpdatedAt: string;
    error?: { code?: string; message?: string } | null;
  },
): Promise<{ artifact: AgentArtifact; idempotent?: boolean }> {
  return agentFetch(`/artifacts/${artifactId}/result`, {
    method: "POST",
    body: JSON.stringify({ schemaVersion: "1.0", ...body }),
  });
}

export function getAgentArtifact(artifactId: string): Promise<AgentArtifact> {
  return agentFetch(`/artifacts/${artifactId}`);
}

export function submitArtifactCanvasPlacement(
  artifactId: string,
  body: {
    schemaVersion?: string;
    placementClientRequestId: string;
    canvasId: string;
    nodeId: string;
    placedAt?: string;
  },
): Promise<{ artifact: AgentArtifact; idempotent?: boolean; runStatus?: string | null }> {
  return agentFetch(`/artifacts/${artifactId}/canvas-placement`, {
    method: "POST",
    body: JSON.stringify({ schemaVersion: "1.0", ...body }),
  });
}

export function listConversationArtifacts(
  conversationId: string,
): Promise<{ data: AgentArtifact[] }> {
  return agentFetch("/artifacts", {
    params: { conversationId },
  });
}

export async function openAgentRunStreamPost(
  body: CreateRunStreamBody,
  signal?: AbortSignal,
): Promise<Response> {
  return openAgentSseRequest("/runs/stream", {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
}

export async function openAgentRunStreamGet(
  runId: string,
  after: number,
  signal?: AbortSignal,
): Promise<Response> {
  return openAgentSseRequest(`/runs/${runId}/stream`, {
    method: "GET",
    params: { after },
    signal,
  });
}

async function openAgentSseRequest(
  path: string,
  init: RequestInit & { params?: Query },
): Promise<Response> {
  const { params, ...rest } = init;
  const url = buildUrl(path, params);

  const doRequest = async (token: string | null): Promise<Response> => {
    const headers = new Headers(rest.headers);
    applyClientLocaleHeader(headers, clientLocalePathname());
    headers.set("Accept", "text/event-stream");
    if (rest.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(url, { ...rest, headers });
  };

  let token = getAccessToken();
  let response = await doRequest(token);
  if (response.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      token = getAccessToken();
      response = await doRequest(token);
    }
  }

  if (!response.ok) {
    const text = await response.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    throw parseAgentErrorBody(body, response.status);
  }

  if (!response.body) {
    throw new AgentApiError({
      code: "INTERNAL_ERROR",
      message: SSE_NO_BODY_MESSAGE,
      status: response.status,
    });
  }

  return response;
}
