import type { Node, Edge, Viewport } from "@xyflow/react";
export type Unsubscribe = () => void;
export type Data = Record<string, unknown>;
export type Asset = {
  id: string;
  name: string;
  kind: string;
  description?: string;
};
export type Subject = Asset & {
  images: string[];
  voiceId?: string;
  attributes?: Data;
};
export type Query = {
  search?: string;
  kind?: string;
  cursor?: string;
  limit?: number;
};
export type Collection<T> = {
  list(query?: Query): Promise<{ items: T[]; cursor?: string }>;
  subscribe?(fn: () => void): Unsubscribe;
};
export type AssetAdapter = Collection<Asset> & {
  resolve(id: string, thumbnail?: boolean): Promise<string | Blob>;
  pick?(): Promise<Asset | null>;
  upload?(file: File, progress?: (percent: number) => void): Promise<Asset>;
  save?(asset: Asset): Promise<void>;
};
export type SubjectAdapter = Collection<Subject> & {
  save?(subject: Subject): Promise<void>;
};
export type PromptAdapter = Collection<{
  id: string;
  name: string;
  text: string;
}>;
export type StorageAdapter = {
  put(id: string, file: Blob): Promise<void>;
  get(id: string): Promise<Blob>;
};
export type Parameter = {
  type: "string" | "number" | "integer" | "boolean";
  title?: string;
  enum?: (string | number)[];
  minimum?: number;
  maximum?: number;
  default?: unknown;
  dependsOn?: Data;
};
export type ModelCapabilities = Partial<
  Record<
    | "text"
    | "image"
    | "edit"
    | "video"
    | "imageToVideo"
    | "firstFrame"
    | "firstLastFrame"
    | "multiImage"
    | "referenceVideo"
    | "referenceAudio"
    | "audio"
    | "tts"
    | "multimodal"
    | "smartDuration"
    | "soundtrack"
    | "stream"
    | "cancel",
    boolean
  >
> & {
  maxReferences?: number;
  ratios?: string[];
  resolutions?: string[];
  durations?: number[];
};
export type ModelDescriptor = {
  id: string;
  providerId: string;
  name: string;
  kind: "text" | "image" | "video" | "audio";
  enabled?: boolean;
  price?: string;
  capabilities: ModelCapabilities;
  parameters?: {
    type: "object";
    properties: Record<string, Parameter>;
    required?: string[];
  };
  defaults?: Data;
};
export type ModelAdapter = {
  list(): Promise<ModelDescriptor[]>;
  channels?(): Promise<{
    current: string;
    items: { id: string; name: string }[];
  }>;
  subscribe?(listener: () => void): Unsubscribe;
};
export type GenerationRequest = {
  kind: ModelDescriptor["kind"];
  projectId: string;
  nodeId: string;
  providerId: string;
  modelId: string;
  prompt: string;
  parameters: Data;
  references: string[];
  idempotencyKey: string;
};
export type GenerationTask = {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress?: number;
  text?: string;
  asset?: Asset;
};
export type TaskRef = Pick<
  GenerationRequest,
  "providerId" | "idempotencyKey" | "nodeId"
> & { taskId?: string };
export type TaskAdapter = {
  getTask(ref: TaskRef, signal: AbortSignal): Promise<GenerationTask>;
  cancel?(ref: TaskRef): Promise<void>;
  subscribe?(
    ref: TaskRef,
    listener: (task: GenerationTask) => void,
  ): Unsubscribe;
};
export type GenerationAdapter = TaskAdapter & {
  submit(
    request: GenerationRequest,
    signal: AbortSignal,
  ): Promise<GenerationTask>;
  stream?(
    request: GenerationRequest,
    signal: AbortSignal,
  ): AsyncIterable<GenerationTask>;
};
export type TakeFlowDocument = {
  schemaVersion: 1;
  id: string;
  name: string;
  revision: number;
  nodes: Node[];
  edges: Edge[];
  viewport: Viewport;
  assets: Asset[];
  metadata: Data;
  extensions?: Data;
  jobs: TaskRef[];
};
export type ProjectAdapter = {
  listProjects(): Promise<Pick<TakeFlowDocument, "id" | "name" | "revision">[]>;
  loadProject(id: string): Promise<TakeFlowDocument>;
  saveProject(doc: TakeFlowDocument): Promise<number>;
  deleteProject(id: string, revision: number): Promise<void>;
  patchProject?(
    id: string,
    revision: number,
    changes: Partial<TakeFlowDocument>,
  ): Promise<number>;
};
export type NavigationAdapter = Partial<
  Record<
    "openProject" | "openProjectInNewTab" | "openExternal",
    (id: string) => void
  > &
    Record<
      | "closeProject"
      | "backToLibrary"
      | "openSettings"
      | "openAssets"
      | "openHelp",
      () => void
    >
>;
export type TakeFlowAdapters = {
  projects?: ProjectAdapter;
  models?: ModelAdapter;
  generation?: GenerationAdapter;
  tasks?: TaskAdapter;
  assets?: AssetAdapter;
  storage?: StorageAdapter;
  subjects?: SubjectAdapter;
  prompts?: PromptAdapter;
  navigation?: NavigationAdapter;
  permissions?: { can: (action: "edit" | "generate" | "delete") => boolean };
  auth?: { getAccessToken(): Promise<string> };
  billing?: { confirm(request: GenerationRequest): Promise<boolean> };
  agent?: { ask(prompt: string, signal: AbortSignal): Promise<string> };
  clipboard?: { write(text: string): Promise<void> };
  notifications?: { error(code: string): void };
  i18n?: { t(label: string): string };
};
export type HostConfig = {
  strictHost?: boolean;
  userId?: string;
  workspaceId?: string;
  adapters?: TakeFlowAdapters;
  timeoutMs?: number;
  features?: Partial<
    Record<
      | "library"
      | "editor"
      | "readOnly"
      | "settings"
      | "assetLibrary"
      | "subjectLibrary"
      | "promptLibrary"
      | "branding"
      | "importExport"
      | "minimap"
      | "agent",
      boolean
    >
  >;
};
